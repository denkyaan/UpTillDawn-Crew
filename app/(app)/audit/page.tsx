import {redirect} from 'next/navigation'
import {getCurrentUser} from '@/lib/actions/auth'
import {createClient} from '@/lib/supabase/crew-server'
import {requestUiLocale} from '@/lib/server-locale'
import {requestQueryOnce,withRequestDeadline} from '@/lib/request-deadline'

const auditCopy={
 nl:{heading:'Wijzigingslog',explanation:'Wie wijzigde wat, wanneer en op welk object.',unavailable:'Het wijzigingslog kon tijdelijk niet worden geladen.',names:'Sommige namen van gebruikers zijn tijdelijk niet beschikbaar.',retry:'Opnieuw proberen',empty:'Nog geen auditregels beschikbaar.',time:'Tijd',user:'Gebruiker',action:'Actie',object:'Object',details:'Details',system:'Systeem'},
 fr:{heading:'Journal des modifications',explanation:'Qui a modifié quoi, quand et sur quel objet.',unavailable:'Le journal des modifications est temporairement indisponible.',names:'Certains noms d’utilisateurs sont temporairement indisponibles.',retry:'Réessayer',empty:'Aucune entrée dans le journal.',time:'Heure',user:'Utilisateur',action:'Action',object:'Objet',details:'Détails',system:'Système'},
 en:{heading:'Change log',explanation:'Who changed what, when, and on which object.',unavailable:'The change log is temporarily unavailable.',names:'Some user names are temporarily unavailable.',retry:'Try again',empty:'No audit entries yet.',time:'Time',user:'User',action:'Action',object:'Object',details:'Details',system:'System'},
 de:{heading:'Änderungsprotokoll',explanation:'Wer hat wann was an welchem Objekt geändert?',unavailable:'Das Änderungsprotokoll ist vorübergehend nicht verfügbar.',names:'Einige Benutzernamen sind vorübergehend nicht verfügbar.',retry:'Erneut versuchen',empty:'Noch keine Protokolleinträge vorhanden.',time:'Zeit',user:'Benutzer',action:'Aktion',object:'Objekt',details:'Details',system:'System'},
} as const


export const dynamic='force-dynamic'

export default async function AuditPage(){
 const current=await getCurrentUser()
 if(!current?.isAdmin)redirect('/')
 const [s,locale]=await Promise.all([createClient(),requestUiLocale()])
 const copy=auditCopy[locale]
 const result=await withRequestDeadline(4200,signal=>requestQueryOnce(s
  .from('upt_audit_logs')
  .select('id,actor_id,action,entity_type,entity_id,metadata,created_at')
  .order('created_at',{ascending:false}).order('id',{ascending:false})
  .limit(250),signal)).catch(()=>null)
 const rows=result&&!result.error&&Array.isArray(result.data)?result.data:null
 const actorIds=[...new Set((rows??[]).map(row=>row.actor_id).filter((id):id is string=>Boolean(id)))]
 const names=new Map<string,string>()
 const namesIncomplete=actorIds.length>0&&await withRequestDeadline(3300,async signal=>{
    let incomplete=false
    for(let offset=0;offset<actorIds.length;offset+=50){
     signal.throwIfAborted()
     const ids=actorIds.slice(offset,offset+50)
     const {data,error}=await requestQueryOnce(s.rpc('upt_visible_operational_profiles',undefined,{get:true})
      .select('id,full_name').in('id',ids),signal)
     signal.throwIfAborted()
     if(error||!Array.isArray(data)){incomplete=true;continue}
     for(const row of data)if(row&&ids.includes(row.id)&&typeof row.full_name==='string'&&row.full_name)names.set(row.id,row.full_name)
    }
    return incomplete
   }).catch(()=>true)
 const retry=<a href="/audit" className="inline-block rounded-lg border px-3 py-2">{copy.retry}</a>

 return <main className="mx-auto max-w-7xl space-y-5 p-4 pb-28 md:p-8">
  <header>
   <p className="text-xs font-black uppercase tracking-[.2em] text-violet-400">AUDIT TRAIL</p>
   <h1 className="text-3xl font-black">{copy.heading}</h1>
   <p className="text-sm text-muted-foreground">{copy.explanation}</p>
  </header>
  {rows===null
   ? <div data-audit-read-recovery role="alert" className="space-y-2 rounded-xl border border-amber-500/40 p-4"><p>{copy.unavailable}</p>{retry}</div>
   : !rows.length
    ? <p data-audit-empty className="rounded-xl border p-4 text-muted-foreground">{copy.empty}</p>
    : <>
     {namesIncomplete&&<div data-audit-names-recovery role="status" className="space-y-2 rounded-xl border p-4"><p>{copy.names}</p>{retry}</div>}
     <div className="overflow-x-auto rounded-2xl border">
      <table className="w-full min-w-[900px] text-left text-sm">
       <thead><tr className="border-b text-xs uppercase text-muted-foreground"><th className="p-3">{copy.time}</th><th className="p-3">{copy.user}</th><th className="p-3">{copy.action}</th><th className="p-3">{copy.object}</th><th className="p-3">{copy.details}</th></tr></thead>
       <tbody>{rows.map(row=><tr key={row.id} className="border-b align-top last:border-0">
        <td className="p-3 whitespace-nowrap">{new Date(row.created_at).toLocaleString('nl-BE')}</td>
        <td className="p-3">{row.actor_id?names.get(row.actor_id)||row.actor_id:copy.system}</td>
        <td className="p-3 font-semibold">{row.action}</td>
        <td className="p-3">{row.entity_type}<div className="text-xs text-muted-foreground">{row.entity_id||''}</div></td>
        <td className="max-w-xl p-3"><pre className="whitespace-pre-wrap break-words text-xs">{JSON.stringify(row.metadata??{},null,2)}</pre></td>
       </tr>)}</tbody>
      </table>
     </div></>}
 </main>
}
