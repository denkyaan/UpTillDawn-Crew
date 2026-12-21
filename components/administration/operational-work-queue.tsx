import {confirmPlatformInsert,confirmPlatformRow} from "@/lib/administration/platform-operation-receipts"
import type {SupabaseClient} from '@supabase/supabase-js'
import Link from 'next/link'
import {redirect} from 'next/navigation'
import {revalidatePath} from 'next/cache'
import {administrationAccess} from '@/lib/administration/access'
import {administrationDeadline} from '@/lib/administration/deadline'
import {withRequestDeadline} from '@/lib/request-deadline'
import {workQueueAvailability} from '@/lib/administration/operational-work-queue-availability'
import {EventChoiceReadFailure} from '@/components/administration/event-choice-read-failure'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={
 nl:{filter:'Status filteren',all:'Alle statussen',previous:'Vorige',next:'Volgende',page:'Pagina',reviewer:'De Hoofdadmin mag eigen dossiers goedkeuren.',title:'Dossiers en deadlines',name:'Titel',details:'Toelichting',deadline:'Deadline (Belgische datum)',event:'Evenement',none:'Zonder evenement',save:'Wijzigingen opslaan',edit:'Dossier bewerken',create:'Dossier aanmaken',submit:'Voorleggen aan Admin',approve:'Goedkeuren',reject:'Afwijzen',complete:'Afhandelen',reason:'Reden bij afwijzing',empty:'Nog geen dossiers',error:'Dossiers konden niet worden geladen.',open:'Open',submitted:'Ter goedkeuring',approved:'Goedgekeurd',rejected:'Afgewezen',completed:'Afgehandeld',cancelled:'Geannuleerd',intro:'Leg afspraken en verplichtingen vast. Een Admin beslist over goedkeuring; na goedkeuring kan Administratie het dossier afhandelen.'},
 fr:{filter:'Filtrer le statut',all:'Tous les statuts',previous:'Précédent',next:'Suivant',page:'Page',reviewer:'L’admin principal peut approuver ses propres dossiers.',title:'Dossiers et échéances',name:'Titre',details:'Détails',deadline:'Échéance (date belge)',event:'Événement',none:'Sans événement',save:'Enregistrer les modifications',edit:'Modifier le dossier',create:'Créer un dossier',submit:'Soumettre à l’Admin',approve:'Approuver',reject:'Refuser',complete:'Terminer',reason:'Motif du refus',empty:'Aucun dossier',error:'Impossible de charger les dossiers.',open:'Ouvert',submitted:'À approuver',approved:'Approuvé',rejected:'Refusé',completed:'Terminé',cancelled:'Annulé',intro:'Enregistrez les accords et obligations. Un Admin approuve le dossier; l’Administration peut ensuite le terminer.'},
 en:{filter:'Filter status',all:'All statuses',previous:'Previous',next:'Next',page:'Page',reviewer:'Head Admin may approve their own cases.',title:'Cases and deadlines',name:'Title',details:'Details',deadline:'Deadline (Belgian date)',event:'Event',none:'No event',save:'Save changes',edit:'Edit case',create:'Create case',submit:'Submit to Admin',approve:'Approve',reject:'Reject',complete:'Complete',reason:'Rejection reason',empty:'No cases yet',error:'Unable to load cases.',open:'Open',submitted:'Awaiting approval',approved:'Approved',rejected:'Rejected',completed:'Completed',cancelled:'Cancelled',intro:'Record agreements and obligations. An Admin approves the case; Administration can then complete it.'},
 de:{filter:'Status filtern',all:'Alle Status',previous:'Zurück',next:'Weiter',page:'Seite',reviewer:'Der Hauptadmin darf eigene Vorgänge freigeben.',title:'Vorgänge und Fristen',name:'Titel',details:'Details',deadline:'Frist (belgisches Datum)',event:'Veranstaltung',none:'Ohne Veranstaltung',save:'Änderungen speichern',edit:'Vorgang bearbeiten',create:'Vorgang erstellen',submit:'Admin vorlegen',approve:'Genehmigen',reject:'Ablehnen',complete:'Abschließen',reason:'Ablehnungsgrund',empty:'Noch keine Vorgänge',error:'Vorgänge konnten nicht geladen werden.',open:'Offen',submitted:'Zur Freigabe',approved:'Genehmigt',rejected:'Abgelehnt',completed:'Abgeschlossen',cancelled:'Storniert',intro:'Vereinbarungen und Pflichten erfassen. Ein Admin genehmigt den Vorgang; anschließend kann die Verwaltung ihn abschließen.'},
} as const
const missingCaseCopy={
 nl:['Dit dossier is niet beschikbaar binnen je huidige toegang.','Terug naar dossiers'],
 en:['This case is unavailable with your current access.','Back to cases'],
 fr:['Ce dossier est indisponible avec votre accès actuel.','Retour aux dossiers'],
 de:['Dieser Vorgang ist mit deinem aktuellen Zugriff nicht verfügbar.','Zurück zu den Vorgängen'],
} as const
type Kind='logistics'|'permits'|'tasks'
async function saveCase(form:FormData){
 'use server'
 const access=await administrationAccess()
 if(!access.ok&&access.status===503)throw Error('Administration access temporarily unavailable')
 if(!access.ok)redirect('/portals')
 const kind=String(form.get('kind')) as Kind
 if(!['logistics','permits','tasks'].includes(kind))throw Error('Invalid case type')
 const db=access.db as unknown as SupabaseClient
 const action=String(form.get('action')??'create'),id=String(form.get('id')??'')
 if(action==='create'){
  const title=String(form.get('title')??'').trim(),details=String(form.get('details')??'').trim(),event=String(form.get('event')??'')
  if(title.length<3||title.length>180||details.length>4000||event&&!/^[0-9a-f-]{36}$/i.test(event))throw Error('Invalid case')
  const due=administrationDeadline(String(form.get('deadline')??''))
  await confirmPlatformInsert((newId,signal)=>db.from('admin_operational_obligations')
   .insert({id:newId,kind,title,details,event_id:event||null,due_at:due,created_by:access.user.id})
   .select('id').retry(false).abortSignal(signal).maybeSingle())
 }else if(action==='edit'){
  const title=String(form.get('title')??'').trim(),details=String(form.get('details')??'').trim(),status=String(form.get('status')??'')
  if(!/^[0-9a-f-]{36}$/i.test(id)||!['open','rejected'].includes(status)||title.length<3||title.length>180||details.length>4000)throw Error('Invalid case edit')
  const due=administrationDeadline(String(form.get('deadline')??''))
  await confirmPlatformRow(id.toLowerCase(),(rowId,signal)=>db.from('admin_operational_obligations')
   .update({title,details,due_at:due}).eq('id',rowId).eq('kind',kind).eq('status',status)
   .eq('updated_at',String(form.get('updated_at')??'')).select('id').retry(false).abortSignal(signal).maybeSingle())
 }else{
  if(!/^[0-9a-f-]{36}$/i.test(id)||!['submitted','approved','rejected','completed'].includes(action))throw Error('Invalid case transition')
  if(['approved','rejected'].includes(action)&&!access.user.realIsAdmin)throw Error('Admin required')
  if(['approved','rejected'].includes(action)){
   const {data:caseRow,error:lookupError}=await db.from('admin_operational_obligations')
    .select('created_by').eq('id',id).eq('kind',kind).eq('status','submitted').maybeSingle()
   if(lookupError||!caseRow)
    throw Error('Submitted case not found')
  }
  const status=String(form.get('status')??''),note=String(form.get('note')??'').trim()
  if(note.length>2000||(action==='rejected'&&note.length<3))throw Error('Rejection reason required')
  await confirmPlatformRow(id.toLowerCase(),(rowId,signal)=>db.from('admin_operational_obligations')
   .update(action==='rejected'?{status:action,review_note:note}:{status:action}).eq('id',rowId)
   .eq('kind',kind).eq('status',status).eq('updated_at',String(form.get('updated_at')??''))
   .select('id').retry(false).abortSignal(signal).maybeSingle())
 }
 revalidatePath('/portals/administration/modules/'+kind)
 if(kind!=='tasks')revalidatePath('/admin/management/'+kind)
}
export default async function OperationalWorkQueue({kind,locale,events,page=1,statusFilter='all',caseId,adminTool=false}:{kind:Kind;locale:SupportedUiLocale;events:readonly {id:string;name:string}[]|null;page?:number;statusFilter?:string;caseId?:string;adminTool?:boolean}){
 const access=await administrationAccess()
 const t=copy[locale]
 if(!access.ok){
  const availability=workQueueAvailability[locale]
  const temporary=access.status===503
  // The Office link still has a destination, but never load data or render
  // actions until a freshly signed access check permits this work queue.
  return <section id="administration-work-queue" tabIndex={-1} aria-labelledby="administration-work-queue-title" className="scroll-mt-24 space-y-3 rounded-2xl border bg-card p-5" data-no-translate>
   <h2 id="administration-work-queue-title" className="text-lg font-semibold">{t.title}</h2>
   <p role="alert">{temporary?availability.temporary:availability.denied}</p>
   {temporary&&<a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{availability.retry}</a>}
  </section>
 }
 const knownStatuses=['open','submitted','approved','rejected','completed','cancelled'] as const
 const focus=typeof caseId==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(caseId)?caseId:null
 const status=!focus&&knownStatuses.some(value=>value===statusFilter)?statusFilter:'all'
 const currentPage=!focus&&Number.isSafeInteger(page)&&page>=1&&page<=10000?page:1
 const pageSize=50
 const offset=(currentPage-1)*pageSize
 let query=(access.db as unknown as SupabaseClient).from('admin_operational_obligations')
  .select('id,title,details,due_at,status,review_note,created_by,updated_at',{count:'exact'}).eq('kind',kind)
 if(focus)query=query.eq('id',focus)
 else if(status!=='all')query=query.eq('status',status)
 const result=await withRequestDeadline(3700,signal=>query.order('due_at',{ascending:true})
  .order('id',{ascending:true}).range(offset,offset+pageSize-1).retry(false).abortSignal(signal)).catch(()=>null)
 const total=result?.count
 const count=typeof total==='number'&&Number.isSafeInteger(total)&&total>=0&&(!focus||total<=1)?total:null
 const expectedRows=count===null?null:Math.min(pageSize,Math.max(0,count-offset))
 const data=result?.error===null&&expectedRows!==null&&Array.isArray(result.data)&&
  result.data.length===expectedRows&&result.data.every(row=>
   row&&typeof row.id==='string'&&typeof row.title==='string'&&typeof row.due_at==='string'&&Number.isFinite(Date.parse(row.due_at))&&
   knownStatuses.some(value=>value===row.status)&&(status==='all'||row.status===status)&&(!focus||row.id.toLowerCase()===focus.toLowerCase()))&&
  new Set(result.data.map(row=>row.id.toLowerCase())).size===result.data.length?result.data:null
 const error=data===null
 const pageHref=(target:number,filter=status)=>(adminTool?'/admin/management/':'/portals/administration/modules/')+kind+'?'+new URLSearchParams({page:String(target),...(filter==='all'?{}:{status:filter})}).toString()
 return <section id="administration-work-queue" tabIndex={-1} aria-labelledby="administration-work-queue-title" className="scroll-mt-24 space-y-4 rounded-2xl border bg-card p-5"><h2 id="administration-work-queue-title" className="text-lg font-semibold">{t.title}</h2><p className="text-sm text-muted-foreground">{t.intro}</p>
  {events===null?<EventChoiceReadFailure locale={locale}/>:<form action={saveCase} className="grid gap-3 sm:grid-cols-2"><input type="hidden" name="kind" value={kind}/>
   <label className="grid gap-1 text-sm">{t.name}<input required name="title" minLength={3} maxLength={180} className="rounded-lg border bg-background p-2"/></label>
   <label className="grid gap-1 text-sm">{t.deadline}<input required type="date" name="deadline" className="rounded-lg border bg-background p-2"/></label>
   <label className="grid gap-1 text-sm">{t.event}<select name="event" className="rounded-lg border bg-background p-2"><option value="">{t.none}</option>{events.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
   <label className="grid gap-1 text-sm">{t.details}<textarea name="details" maxLength={4000} className="rounded-lg border bg-background p-2"/></label>
   <button className="rounded-lg bg-violet-600 px-4 py-2 font-semibold text-white">{t.create}</button>
  </form>}
  <nav aria-label={t.filter} className="flex flex-wrap gap-2">{(['all',...knownStatuses] as const).map(value=><Link key={value} href={pageHref(1,value)} aria-current={!focus&&status===value?'page':undefined} className={'rounded-lg border px-3 py-2 text-xs '+(status===value?'border-violet-500 font-semibold':'')}>{value==='all'?t.all:t[value]}</Link>)}</nav>
  {error?<div data-no-translate className="space-y-2"><p role="alert">{t.error}</p>
   <a href="" className="underline">{workQueueAvailability[locale].retry}</a></div>:
   !data?.length?focus?<div data-no-translate className="space-y-2"><p role="status">{missingCaseCopy[locale][0]}</p>
    <Link href={pageHref(1,'all')} className="underline">{missingCaseCopy[locale][1]}</Link></div>:<p className="text-sm">{t.empty}</p>:<div className="space-y-3">{data.map(row=><article key={row.id} className="rounded-xl border p-3"><div className="flex justify-between gap-2"><strong>{row.title}</strong><span className="text-sm">{t[row.status as keyof typeof t]??row.status}</span></div><p className="mt-1 whitespace-pre-wrap text-sm">{row.details}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(row.due_at).toLocaleDateString(locale,{timeZone:'Europe/Brussels'})}</p>{row.review_note&&<p className="mt-2 text-sm">{row.review_note}</p>}
   {['open','rejected'].includes(row.status)&&<details className="mt-3"><summary className="cursor-pointer text-sm text-violet-400">{t.edit}</summary><form action={saveCase} className="mt-2 grid gap-2"><input type="hidden" name="id" value={row.id}/><input type="hidden" name="kind" value={kind}/><input type="hidden" name="status" value={row.status}/><input type="hidden" name="updated_at" value={row.updated_at}/><label className="grid gap-1 text-sm">{t.name}<input required name="title" minLength={3} maxLength={180} defaultValue={row.title} className="rounded-lg border bg-background p-2"/></label><label className="grid gap-1 text-sm">{t.deadline}<input required type="date" name="deadline" defaultValue={new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(row.due_at))} className="rounded-lg border bg-background p-2"/></label><label className="grid gap-1 text-sm">{t.details}<textarea name="details" maxLength={4000} defaultValue={row.details} className="rounded-lg border bg-background p-2"/></label><button name="action" value="edit" className="rounded-lg border px-3 py-2 text-sm">{t.save}</button></form></details>}
   <form action={saveCase} className="mt-3 flex flex-wrap gap-2"><input type="hidden" name="id" value={row.id}/><input type="hidden" name="kind" value={kind}/><input type="hidden" name="status" value={row.status}/><input type="hidden" name="updated_at" value={row.updated_at}/>
    {['open','rejected'].includes(row.status)&&<button name="action" value="submitted" className="rounded-lg border px-3 py-2 text-sm">{t.submit}</button>}
    {row.status==='submitted'&&access.user.realIsAdmin&&<><label className="grid gap-1 text-sm">{t.reason}<input name="note" maxLength={2000} className="min-w-40 rounded-lg border bg-background p-2 text-sm"/></label><button name="action" value="approved" className="rounded-lg border px-3 py-2 text-sm">{t.approve}</button><button name="action" value="rejected" className="rounded-lg border px-3 py-2 text-sm">{t.reject}</button></>}
    {row.status==='approved'&&<button name="action" value="completed" className="rounded-lg border px-3 py-2 text-sm">{t.complete}</button>}
   </form>
  </article>)}</div>}
  {!error&&count!==null&&(currentPage>1||count>currentPage*pageSize)&&<nav aria-label={t.page} className="flex items-center justify-between gap-3 rounded-lg border p-3">
   <span className="text-sm">{t.page} {currentPage}</span>
   <div className="flex gap-2">
    {currentPage>1&&<Link href={pageHref(currentPage-1)} className="rounded-lg border px-3 py-2 text-sm">{t.previous}</Link>}
    {count>currentPage*pageSize&&<Link href={pageHref(currentPage+1)} className="rounded-lg border px-3 py-2 text-sm">{t.next}</Link>}
   </div>
  </nav>}
 </section>
}
