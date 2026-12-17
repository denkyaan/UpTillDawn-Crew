import { createClient } from '@/lib/supabase/crew-server'
import { requestUiLocale } from '@/lib/server-locale'
import { withRequestDeadline } from '@/lib/request-deadline'
import { translateRuntimeUi } from '@/lib/ui-translation-runtime'
import { archiveEventDocument, createEventDocument, createInventoryTextEntry } from '@/lib/actions/uptilldawn'
import { shouldCacheDocumentOffline, type EventDocumentKind } from '@/lib/document-access'
import { readDocumentSigningReceipt } from '@/lib/document-signing-receipt'
import type { Tables } from '@/types/crew-database'

export type EventDocumentWorkplaceOption={
  id:string
  label:string
}

function kindLabel(kind:string){
  if(kind==='briefing')return 'BRIEFING'
  if(kind==='safety')return 'VEILIGHEID'
  if(kind==='map')return 'PLAN / KAART'
  if(kind==='procedure')return 'PROCEDURE'
  if(kind==='permit')return 'VERGUNNING'
  if(kind==='technical')return 'TECHNISCH'
  return 'CREW'
}
function audienceLabel(audience:string){
  if(audience==='admin')return 'ADMIN'
  if(audience==='responsible')return 'RESPONSIBLE + ADMIN'
  return 'CREW'
}
function formatBytes(bytes:number){
  if(bytes<1024)return bytes+' B'
  if(bytes<1024*1024)return Math.round(bytes/1024)+' KB'
  return (bytes/(1024*1024)).toFixed(1)+' MB'
}

type DocumentPanelProps={
 eventId:string
 canManage:boolean
 allowEventWide:boolean
 workplaceOptions:EventDocumentWorkplaceOption[]
 workplaceId?:string
 showTextEntry?:boolean
}
type LoadedDocuments={
 documents:Tables<'event_documents'>[]
 signedUrls:Map<string,string>
 signingTimedOut?:ReadonlySet<string>
 locale:Awaited<ReturnType<typeof requestUiLocale>>
 error:boolean
}

/** One signed, request-local document prefetch for inventory's visible posts.
 * Limit query URL size and page through rows; keep the existing RLS and
 * Storage authorization. No service role, no global cache or public URLs. */
export async function loadInventoryDocuments(workplaces:readonly {id:string;event_id:string}[]){
 const [s,locale]=await Promise.all([createClient(),requestUiLocale()])
 const loaded=new Map<string,LoadedDocuments>()
 for(const workplace of workplaces)loaded.set(workplace.id,{documents:[],signedUrls:new Map(),locale,error:false})
 const byId=new Map(workplaces.map(row=>[row.id,row.event_id]))
 const incomplete=new Set(workplaces.map(row=>row.id))
 const confirmed:LoadedDocuments['documents']=[]
 // The whole paged read has one deadline, regardless of how many posts
 // are visible. A partial batch never looks like a complete empty list.
 if(workplaces.length)await withRequestDeadline(6000,async signal=>{
  for(let start=0;start<workplaces.length&&!signal.aborted;start+=50){
   const ids=workplaces.slice(start,start+50).map(row=>row.id)
   const batch:LoadedDocuments['documents']=[]
   for(let offset=0;!signal.aborted;offset+=250){
    const result=await s.from('event_documents').select('*').in('workplace_id',ids).eq('is_active',true)
     .order('offline_critical',{ascending:false}).order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+249).abortSignal(signal)
    if(signal.aborted||result.error||!Array.isArray(result.data))break
    batch.push(...result.data)
    if(result.data.length===250)continue
    for(const id of ids)incomplete.delete(id)
    for(const document of batch){
     if(!document.workplace_id||byId.get(document.workplace_id)!==document.event_id||!ids.includes(document.workplace_id))continue
     loaded.get(document.workplace_id)?.documents.push(document)
     confirmed.push(document)
    }
    break
   }
  }
 }).catch(()=>{})
 for(const id of incomplete)loaded.get(id)!.error=true
 const {signedUrls,signingTimedOut}=await signEventDocuments(s,confirmed)
 for(const document of confirmed){
  const panel=loaded.get(document.workplace_id!)!
  const url=signedUrls.get(document.id)
  if(url)panel.signedUrls.set(document.id,url)
 }
 for(const panel of loaded.values()){
  panel.signingTimedOut=new Set(panel.documents.filter(row=>signingTimedOut.has(row.id)).map(row=>row.id))
 }
 return loaded
}

const documentReadCopy={
 nl:{heading:'Documenten',list:'Documenten konden niet worden geladen.',links:'Sommige bestandslinks konden niet worden geladen.',link:'Bestandslink tijdelijk niet beschikbaar',retry:'Opnieuw proberen'},
 en:{heading:'Documents',list:'Documents could not load.',links:'Some file links could not load.',link:'File link temporarily unavailable',retry:'Try again'},
 fr:{heading:'Documents',list:'Impossible de charger les documents.',links:'Impossible de charger certains liens.',link:'Lien temporairement indisponible',retry:'Réessayer'},
 de:{heading:'Dokumente',list:'Dokumente konnten nicht geladen werden.',links:'Einige Dateilinks konnten nicht geladen werden.',link:'Dateilink vorübergehend nicht verfügbar',retry:'Erneut versuchen'},
} as const

async function signEventDocuments(s:Awaited<ReturnType<typeof createClient>>,documents:LoadedDocuments['documents']){
 const signedUrls=new Map<string,string>()
 const signingTimedOut=new Set(documents.map(row=>row.id))
 if(documents.length)try{
  await withRequestDeadline(4200,async signal=>{
   for(let offset=0;offset<documents.length&&!signal.aborted;offset+=8){
    await Promise.all(documents.slice(offset,offset+8).map(async document=>{
     try{
      const reply=await s.storage.from('work-media').createSignedUrl(document.storage_path,600)
      if(signal.aborted)return
      const {url,retry}=readDocumentSigningReceipt(reply)
      if(url)signedUrls.set(document.id,url)
      if(!retry)signingTimedOut.delete(document.id)
     }catch{/* No signed value was confirmed. Retain the restricted file state. */}
    }))
   }
  })
 }catch{/* Retain confirmed links; ignore late responses from the timed-out batch. */}
 return {signedUrls,signingTimedOut}
}

export async function EventDocumentsPanel({
  eventId,
  canManage,
  allowEventWide,
  workplaceOptions,
  workplaceId,
  showTextEntry = false,
}:DocumentPanelProps){
  const locale=await requestUiLocale()
  const s=await createClient()
  let query=s
    .from('event_documents')
    .select('*')
    .eq('event_id',eventId)
    .eq('is_active',true)
  if(workplaceId)query=query.eq('workplace_id',workplaceId)
  const {data,error}=await withRequestDeadline(6000,signal=>query
   .order('offline_critical',{ascending:false}).order('created_at',{ascending:false}).abortSignal(signal))
   .catch(()=>({data:null,error:true}))
  const unavailable=!!error||!Array.isArray(data)
  const documents=unavailable?[]:data.filter(row=>row.event_id===eventId&&(!workplaceId||row.workplace_id===workplaceId))
  const links=await signEventDocuments(s,documents)
  return <EventDocumentsView eventId={eventId} canManage={canManage} allowEventWide={allowEventWide} workplaceOptions={workplaceOptions} showTextEntry={showTextEntry} loaded={{documents,...links,locale,error:unavailable}}/>
}

export function EventDocumentsView({eventId,canManage,allowEventWide,workplaceOptions,showTextEntry=false,loaded}:DocumentPanelProps&{loaded:LoadedDocuments}){
  const {documents,signedUrls,signingTimedOut,locale,error}=loaded
  const recovery=documentReadCopy[locale]
  if(error)return <section className="rounded-2xl border p-4" data-no-translate data-event-document-read-failure>
    <h2 className="text-xl font-black">{recovery.heading}</h2>
    <p role="alert" className="mt-2 text-sm text-muted-foreground">{recovery.list}</p>
    <a href="" className="text-sm font-semibold underline">{recovery.retry}</a>
  </section>
  const workplaceById=new Map(workplaceOptions.map(item=>[item.id,item.label]))

  return <section className="space-y-4 rounded-2xl border p-4">
    <div>
      <h2 className="text-xl font-black">Documenten</h2>
      <p className="text-sm text-muted-foreground">Veiligheid, plannen, procedures, vergunningen en technische bestanden volgens rol en werkplek.</p>
    </div>

    {canManage&&showTextEntry&&<details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">Tekst toevoegen</summary>
      <form action={createInventoryTextEntry} className="mt-3 grid gap-2">
        <input type="hidden" name="event_id" value={eventId}/>
        <select name="workplace_id" required className="rounded-lg border bg-background p-3">
          <option value="">Werkplek…</option>
          {workplaceOptions.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
        <input name="title" required maxLength={200} placeholder="Titel" className="rounded-lg border bg-background p-3"/>
        <textarea name="content" required maxLength={12000} rows={8} placeholder="Tekst, instructies, inventarisinfo…" className="rounded-lg border bg-background p-3"/>
        <button className="rounded-lg bg-violet-600 p-3 font-bold text-white">TEKST TOEVOEGEN</button>
      </form>
    </details>}

    {canManage&&<details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">Document toevoegen</summary>
      <form action={createEventDocument} className="mt-3 grid gap-2 md:grid-cols-2">
        <input type="hidden" name="event_id" value={eventId}/>
        <select name="workplace_id" required={!allowEventWide} className="rounded-lg border bg-background p-3">
          {allowEventWide&&<option value="">Hele evenement</option>}
          {!allowEventWide&&<option value="">Werkplek…</option>}
          {workplaceOptions.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
        <select name="kind" defaultValue="safety" className="rounded-lg border bg-background p-3">
          <option value="briefing">Briefing</option>
          <option value="safety">Veiligheid</option>
          <option value="map">Plan / kaart</option>
          <option value="procedure">Procedure</option>
          <option value="permit">Vergunning</option>
          <option value="technical">Technisch</option>
          <option value="crew">Crew</option>
        </select>
        <select name="audience" defaultValue="employee" className="rounded-lg border bg-background p-3">
          <option value="employee">Alle toegewezen crew</option>
          <option value="responsible">Responsible + Admin</option>
          <option value="admin">Alleen Admin</option>
        </select>
        <input name="title" required maxLength={200} placeholder="Documentnaam" className="rounded-lg border bg-background p-3"/>
        <textarea name="description" maxLength={2000} placeholder="Omschrijving (optioneel)" className="rounded-lg border bg-background p-3 md:col-span-2"/>
        <input name="document" type="file" required accept=".pdf,.docx,.pptx,.xlsx,.txt,.csv,.jpg,.jpeg,.png,.webp,application/pdf,text/plain,text/csv,image/jpeg,image/png,image/webp" className="rounded-lg border bg-background p-3 md:col-span-2"/>
        <label className="flex items-start gap-2 rounded-lg border p-3 text-sm md:col-span-2">
          <input name="offline_critical" type="checkbox"/>
          <span><b>Offline belangrijk</b><br/><span className="text-muted-foreground">Dit bestand wordt op het toestel lokaal bewaard zodra de gebruiker het online mag openen.</span></span>
        </label>
        <button className="rounded-lg bg-violet-600 p-3 font-bold text-white md:col-span-2">DOCUMENT TOEVOEGEN</button>
      </form>
    </details>}

    {signingTimedOut?.size?<div className="text-sm text-muted-foreground" data-no-translate data-event-document-link-failure>
      <p role="status">{recovery.links}</p>
      <a href="" className="font-semibold underline">{recovery.retry}</a>
    </div>:null}
    {!documents.length
      ? <p className="rounded-xl border p-4 text-sm text-muted-foreground">Geen toegankelijke documenten voor dit evenement.</p>
      : <div className="grid gap-3">{documents.map(document=>{
          const url=signedUrls.get(document.id)
          const model={audiences:[document.audience==='employee'?'employee':document.audience==='responsible'?'responsible':'admin'] as const,eventId:document.event_id,workplaceId:document.workplace_id,offlineCritical:document.offline_critical}
          const offlineCritical=shouldCacheDocumentOffline(model)
          return <article key={document.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold">{document.title}</h3>
                  <span className="rounded-full border px-2 py-1 text-xs font-black">{kindLabel(document.kind as EventDocumentKind)}</span>
                  {offlineCritical&&<span className="rounded-full border border-amber-500/50 px-2 py-1 text-xs font-black text-amber-600">OFFLINE BELANGRIJK</span>}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {document.workplace_id?(workplaceById.get(document.workplace_id)||'Werkplek'):'Hele evenement'} · {audienceLabel(document.audience)}
                </p>
                {document.description&&<p className="mt-2 whitespace-pre-wrap text-sm">{document.description}</p>}
                <p className="mt-2 text-xs text-muted-foreground">{document.file_name} · {formatBytes(Number(document.file_size_bytes))}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {url?<a href={url} target="_blank" rel="noreferrer" className="rounded-lg border px-3 py-2 text-sm font-bold">OPENEN</a>:<span role="status" className="rounded-lg border border-amber-500/30 px-3 py-2 text-sm">{signingTimedOut?.has(document.id)?recovery.link:translateRuntimeUi("Bijlage wacht op veiligheidscontrole",locale)}</span>}
                {canManage&&<form action={archiveEventDocument}>
                  <input type="hidden" name="document_id" value={document.id}/>
                  <button className="rounded-lg border border-red-500/40 px-3 py-2 text-sm font-bold text-red-600">VERWIJDEREN</button>
                </form>}
              </div>
            </div>
          </article>
        })}</div>}
  </section>
}
