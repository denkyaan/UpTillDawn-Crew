import {RetryPlatformAssetPage} from '@/components/admin/retry-platform-asset-page'
import {PayrollDownload} from '@/components/administration/payroll-download'
import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import Link from 'next/link'
import {redirect} from 'next/navigation'
import TimeRecordsPage from '@/app/(app)/admin/time-records/page'
import TimesheetsPage from '@/app/(app)/timesheets/page'
import {administrationAccess} from '@/lib/administration/access'
import {canOpenAdminWorkflow,type WorkflowWorkspace} from '@/lib/administration/admin-workflow-scope'
import {parsePayrollReadiness} from '@/lib/administration/payroll-readiness'
import {
 ADMINISTRATION_TIMESHEET_PAGE_SIZE,
 ADMINISTRATION_TIMESHEET_STATUSES,
 administrationTimesheetHref,
 administrationTimesheetPath,
 parseAdministrationTimesheetFilters,
 type AdministrationTimesheetStatus,
} from '@/lib/administration/timesheet-filters'
import {confirmTimesheetList,confirmTimesheetTotal} from '@/lib/administration/timesheet-list-observation'
import {requestUiLocale} from '@/lib/server-locale'
import {translateRuntimeUi} from '@/lib/ui-translation-runtime'
import {nlStatus} from '@/lib/ui-nl'

export const dynamic='force-dynamic'

type Search={event?:string;user?:string;status?:string;page?:string;mode?:string;session_page?:string;audit_page?:string}

export default async function AdministrationTimesheets({searchParams,workspace="administration"}:{searchParams:Promise<Search>;workspace?:WorkflowWorkspace}){
 const access=await administrationAccess()
 if(!access.ok){
  if(access.status===503)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  redirect(workspace==='admin'?(access.status===401?'/login/admin':'/unauthorized'):(access.status===401?'/login/administration':'/portals'))
 }
 if(workspace==="admin"&&!canOpenAdminWorkflow(access.user))redirect("/unauthorized")
 const params=await searchParams
 const {eventFilter,userFilter,statusFilter,page}=parseAdministrationTimesheetFilters(params)
 const canReview=Boolean(access.user.realIsAdmin||access.user.isOwner)
 const locale=await requestUiLocale()
 const canCorrect=canReview&&access.user.isAdmin&&!access.user.account_blocked
 const correctionLabel=translateRuntimeUi('Tijdcorrecties',locale)
 const t=({
  nl:{title:'Werkstaten',empty:'Geen werkstaten beschikbaar.',summary:'Werkstaatstatussen op deze pagina',error:'Werkstaten konden niet worden geladen.',all:'Alle',filter:'Status filteren',total:'Totaal',page:'Pagina',previous:'Vorige',next:'Volgende',event:'Evenement',staff:'Medewerker',clearEvent:'Eventfilter wissen',clearStaff:'Medewerkerfilter wissen',clearAll:'Alle filters wissen',review:'Werkstaat beoordelen',back:'Terug naar werkstatenoverzicht',submitted:'Ingediend op',reviewed:'Beoordeeld op'},
  fr:{title:'Feuilles de temps',empty:'Aucune feuille disponible.',summary:'Statuts sur cette page',error:'Impossible de charger les feuilles de temps.',all:'Tous',filter:'Filtrer par statut',total:'Total',page:'Page',previous:'Précédent',next:'Suivant',event:'Événement',staff:'Membre du personnel',clearEvent:'Effacer le filtre événement',clearStaff:'Effacer le filtre personnel',clearAll:'Effacer tous les filtres',review:'Examiner la feuille de temps',back:'Retour à la liste des feuilles de temps',submitted:'Soumis le',reviewed:'Examiné le'},
  en:{title:'Timesheets',empty:'No timesheets available.',summary:'Statuses on this page',error:'Unable to load timesheets.',all:'All',filter:'Filter by status',total:'Total',page:'Page',previous:'Previous',next:'Next',event:'Event',staff:'Staff member',clearEvent:'Clear event filter',clearStaff:'Clear staff filter',clearAll:'Clear all filters',review:'Review timesheet',back:'Back to timesheet overview',submitted:'Submitted on',reviewed:'Reviewed on'},
  de:{title:'Stundenzettel',empty:'Keine Stundenzettel verfügbar.',summary:'Status auf dieser Seite',error:'Stundenzettel konnten nicht geladen werden.',all:'Alle',filter:'Nach Status filtern',total:'Gesamt',page:'Seite',previous:'Zurück',next:'Weiter',event:'Event',staff:'Mitarbeiter',clearEvent:'Eventfilter löschen',clearStaff:'Mitarbeiterfilter löschen',clearAll:'Alle Filter löschen',review:'Stundenzettel prüfen',back:'Zurück zur Stundenzettelübersicht',submitted:'Eingereicht am',reviewed:'Geprüft am'}
 } as const)[locale]
 const payroll=({
  nl:{scope:'De CSV bevat alleen uren uit goedgekeurde of vergrendelde werkstaten van het hele evenement. De export voert geen betaling uit.',download:'Goedgekeurde uren exporteren (CSV)',sessions:'Werkregistraties in CSV',submitted:'Te beoordelen',rejected:'Opnieuw in te dienen',no_approved:'Keur eerst minstens één werkstaat goed.',no_sessions:'Er zijn goedgekeurde werkstaten, maar geen bijbehorende werkregistraties.',correction_required:'Controleer de goedgekeurde start- en stoptijden en pauzes vóór export.',too_large:'Dit evenement overschrijdt de limiet van 10.000 werkregistraties. Er wordt geen gedeeltelijke CSV gemaakt.',unavailable:'De exportstatus kon niet worden gecontroleerd. Vernieuw de pagina om opnieuw te proberen.'},
  fr:{scope:'Le CSV contient uniquement les heures des feuilles approuvées ou verrouillées de tout l’événement. Aucun paiement n’est effectué.',download:'Exporter les heures approuvées (CSV)',sessions:'Enregistrements de travail dans le CSV',submitted:'À examiner',rejected:'À soumettre de nouveau',no_approved:'Approuvez d’abord au moins une feuille de temps.',no_sessions:'Des feuilles de temps sont approuvées, mais aucun enregistrement de travail ne leur correspond.',correction_required:'Vérifiez les heures de début et de fin ainsi que les pauses approuvées avant l’export.',too_large:'Cet événement dépasse la limite de 10 000 enregistrements. Aucun CSV partiel n’est généré.',unavailable:'Impossible de vérifier la disponibilité de l’export. Actualisez la page pour réessayer.'},
  en:{scope:'The CSV includes only hours from approved or locked timesheets for the entire event. It does not issue payment.',download:'Export approved hours (CSV)',sessions:'Work records in CSV',submitted:'Awaiting review',rejected:'Need resubmission',no_approved:'Approve at least one timesheet first.',no_sessions:'Timesheets are approved, but no matching work records were found.',correction_required:'Check approved start and end times and breaks before exporting.',too_large:'This event exceeds the 10,000-record limit. No partial CSV is generated.',unavailable:'Unable to check export availability. Refresh the page to retry.'},
  de:{scope:'Die CSV enthält nur Stunden aus genehmigten oder gesperrten Stundenzetteln des gesamten Events. Es wird keine Zahlung ausgeführt.',download:'Genehmigte Stunden exportieren (CSV)',sessions:'Arbeitsaufzeichnungen in der CSV',submitted:'Zu prüfen',rejected:'Erneut einzureichen',no_approved:'Genehmige zuerst mindestens einen Stundenzettel.',no_sessions:'Es gibt genehmigte Stundenzettel, aber keine passenden Arbeitsaufzeichnungen.',correction_required:'Prüfe genehmigte Start- und Endzeiten sowie Pausen vor dem Export.',too_large:'Dieses Event überschreitet das Limit von 10.000 Aufzeichnungen. Es wird keine Teil-CSV erstellt.',unavailable:'Exportverfügbarkeit konnte nicht geprüft werden. Lade die Seite erneut.'},
 } as const)[locale]
 const href=(status:AdministrationTimesheetStatus|null,targetPage:number,eventId=eventFilter,userId=userFilter)=>
  administrationTimesheetHref(status,targetPage,eventId,userId,workspace)
 const modeHref=(mode:"review"|"corrections",eventId:string|null)=>administrationTimesheetHref(null,1,eventId,null,workspace,mode)

 // An Admin can enter the existing submit/review/lock workflow without leaving
 // the Administration portal; ordinary Administration users remain read-only.
 if(canCorrect&&params.mode==='corrections'){
  return <div className="space-y-3">
   <div className="mx-auto max-w-6xl px-5 pt-5">
    <Link href={href(null,1,eventFilter,null)} className="inline-flex rounded-lg border px-4 py-2 text-sm font-semibold">{t.back}</Link>
   </div>
   {await TimeRecordsPage({searchParams,returnHref:modeHref("corrections",eventFilter)})}
  </div>
 }
 if(canReview&&params.mode==='review'){
  return <div className="space-y-3">
   <div className="mx-auto max-w-5xl px-5 pt-5">
    <Link href={href(null,1,eventFilter,null)} className="inline-flex rounded-lg border px-4 py-2 text-sm font-semibold">{t.back}</Link>
   </div>
   {await TimesheetsPage({searchParams,navigationBasePath:administrationTimesheetPath(workspace),reviewMode:true})}
  </div>
 }

 let query=access.db.from('timesheets')
  .select('id,event_id,user_id,status,submitted_at,reviewed_at,reviewed_by,rejection_reason',{count:'exact'})
  .order('updated_at',{ascending:false}).order('id',{ascending:false})
 if(eventFilter)query=query.eq('event_id',eventFilter)
 if(userFilter)query=query.eq('user_id',userFilter)
 if(statusFilter)query=query.eq('status',statusFilter)
 const {data,error,count}=await query.range((page-1)*ADMINISTRATION_TIMESHEET_PAGE_SIZE,page*ADMINISTRATION_TIMESHEET_PAGE_SIZE-1)
 const rows=confirmTimesheetList(data,error)
 const total=rows?confirmTimesheetTotal(count,page,ADMINISTRATION_TIMESHEET_PAGE_SIZE,rows.length):null
 const partial=({
  nl:'Niet alle werkstaatgegevens konden worden gecontroleerd.',
  fr:'Certaines données des feuilles de temps n’ont pas pu être vérifiées.',
  en:'Some timesheet details could not be verified.',
  de:'Einige Stundenzetteldaten konnten nicht überprüft werden.',
 } as const)[locale]
 const retry=translateRuntimeUi('Opnieuw proberen',locale)
 // Handle deleted/filtered records and empty sets without leaving users on an invalid page.
 if(total!==null&&page>1&&(page-1)*ADMINISTRATION_TIMESHEET_PAGE_SIZE>=total)
  redirect(href(statusFilter,Math.max(1,Math.ceil(total/ADMINISTRATION_TIMESHEET_PAGE_SIZE))))

 const [labelResult,payrollResult]=await Promise.all([
  rows?.length
   ?access.db.rpc('upt_administration_timesheet_labels',{p_timesheet_ids:rows.map(row=>row.id)})
   :Promise.resolve(null),
  eventFilter
   ?access.db.rpc('upt_administration_payroll_export_readiness',{p_event:eventFilter})
   :Promise.resolve(null),
 ])
 const labels=labelResult?confirmTimesheetList(labelResult.data,labelResult.error):[]
 const labelsError=labels===null
 const eventNames=new Map((labels??[]).map(row=>[row.event_id,row.event_name]))
 const profileNames=new Map((labels??[]).map(row=>[row.user_id,row.crew_name]))
 const statusCounts=(rows??[]).reduce<Record<string,number>>((acc,row)=>{acc[row.status]=(acc[row.status]??0)+1;return acc},{})
 const readiness=payrollResult&&!payrollResult.error?parsePayrollReadiness(payrollResult.data):null
 const hasPayrollReviewAction=canReview&&readiness!==null&&readiness.state!=='too_large'&&(readiness.state!=='ready'||readiness.submitted>0)
 const dateLocale=({nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'} as const)[locale]
 const formatDate=(value:string)=>new Date(value).toLocaleString(dateLocale,{timeZone:'Europe/Brussels'})
 const formatCount=(value:number)=>value.toLocaleString(dateLocale)

 return <main className="mx-auto max-w-5xl space-y-4 p-5 pb-28">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h1 className="text-2xl font-bold">{t.title}</h1>
   {canCorrect&&<Link prefetch={false} href={modeHref("corrections",null)} className="rounded-lg border px-3 py-2 text-sm font-semibold">{correctionLabel}</Link>}
  </div>
  <nav aria-label={t.filter} className="flex flex-wrap gap-2">
   {[null,...ADMINISTRATION_TIMESHEET_STATUSES].map(status=><Link key={status??'all'} href={href(status,1)} aria-current={status===statusFilter?'page':undefined} className={status===statusFilter?'rounded-lg bg-violet-600 px-3 py-2 text-sm font-semibold text-white':'rounded-lg border px-3 py-2 text-sm'}>{status?translateRuntimeUi(nlStatus(status),locale):t.all}</Link>)}
  </nav>
  {(eventFilter||userFilter)&&<nav aria-label={t.clearAll} className="flex flex-wrap items-center gap-2">
   {eventFilter&&<Link href={href(statusFilter,1,null,userFilter)} className="rounded-lg border px-3 py-2 text-sm">{t.clearEvent}: {eventNames.get(eventFilter)||eventFilter}</Link>}
   {userFilter&&<Link href={href(statusFilter,1,eventFilter,null)} className="rounded-lg border px-3 py-2 text-sm">{t.clearStaff}: {profileNames.get(userFilter)||userFilter}</Link>}
   <Link href={href(null,1,null,null)} className="rounded-lg border px-3 py-2 text-sm">{t.clearAll}</Link>
  </nav>}
  {eventFilter&&<section aria-labelledby="payroll-export-heading" data-payroll-status={readiness?.state??'unavailable'} className="space-y-2 rounded-xl border p-3">
   <h2 id="payroll-export-heading" className="font-semibold">{translateRuntimeUi('Loonexport voor dit evenement',locale)}</h2>
   <p className="text-sm text-muted-foreground">{payroll.scope}</p>
   {!readiness?<p role="alert" className="text-sm">{payroll.unavailable}</p>:<>
    {readiness.state==='ready'
     ?<div className="flex flex-wrap items-center gap-2">
      <PayrollDownload key={eventFilter} event={eventFilter} locale={locale} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white">{payroll.download}</PayrollDownload>
      <span className="text-sm text-muted-foreground">{payroll.sessions}: {formatCount(readiness.sessions)}</span>
     </div>
     :<p className="text-sm">{payroll[readiness.state]}</p>}
    {(readiness.submitted>0||readiness.rejected>0)&&<div className="flex flex-wrap gap-2">
     {readiness.submitted>0&&<Link href={href('submitted',1,eventFilter,null)} className="rounded-lg border px-3 py-2 text-sm">{payroll.submitted}: {formatCount(readiness.submitted)}</Link>}
     {readiness.rejected>0&&<Link href={href('rejected',1,eventFilter,null)} className="rounded-lg border px-3 py-2 text-sm">{payroll.rejected}: {formatCount(readiness.rejected)}</Link>}
    </div>}
    {hasPayrollReviewAction&&<Link href={modeHref("review",eventFilter)} className="inline-block rounded-lg border px-3 py-2 text-sm font-semibold">{t.review}</Link>}
   </>}
  </section>}
  {rows&&<><p className="text-sm text-muted-foreground">{total!==null&&<>{t.total}: {total} · </>}{t.page}: {page}</p>
   <div className="flex flex-wrap gap-2" aria-label={t.summary}>{Object.entries(statusCounts).map(([status,value])=><span key={status} className="rounded-lg border px-3 py-2 text-sm">{translateRuntimeUi(nlStatus(status),locale)}: {value}</span>)}</div></>}
  {(!rows||labelsError||total===null)&&<div className="space-y-2">
   <p role="alert">{rows?partial:t.error}</p>
   <RetryPlatformAssetPage label={retry}/>
  </div>}
  {rows&&(rows.length===0?(total!==null?<p>{t.empty}</p>:null):rows.map(row=><article key={row.id} className="space-y-2 rounded-xl border p-4">
   <h2 className="font-semibold"><Link href={href(statusFilter,1,eventFilter,row.user_id)} className="underline underline-offset-2">{profileNames.get(row.user_id)||row.user_id}</Link></h2>
   <Link href={href(statusFilter,1,row.event_id,userFilter)} className="text-sm underline underline-offset-2">{t.event}: {eventNames.get(row.event_id)||row.event_id}</Link>
   <p>{translateRuntimeUi(nlStatus(row.status),locale)}</p>
   {row.submitted_at&&<p className="text-xs text-muted-foreground">{t.submitted}: {formatDate(row.submitted_at)}</p>}
   {row.reviewed_at&&<p className="text-xs text-muted-foreground">{t.reviewed}: {formatDate(row.reviewed_at)}</p>}
   {row.rejection_reason&&<p className="text-sm">{row.rejection_reason}</p>}
   {canReview&&!hasPayrollReviewAction&&<Link href={modeHref("review",row.event_id)} className="inline-block rounded-lg border px-3 py-2 text-sm font-semibold">{t.review}</Link>}
  </article>))}
  {total!==null&&total>ADMINISTRATION_TIMESHEET_PAGE_SIZE&&<nav className="flex items-center justify-between gap-3" aria-label={t.page}>
   {page>1?<Link href={href(statusFilter,page-1)} className="rounded-lg border px-4 py-2">{t.previous}</Link>:<span/>}
   {page*ADMINISTRATION_TIMESHEET_PAGE_SIZE<total?<Link href={href(statusFilter,page+1)} className="rounded-lg border px-4 py-2">{t.next}</Link>:<span/>}
  </nav>}
 </main>
}
