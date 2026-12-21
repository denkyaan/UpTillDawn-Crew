import {confirmedPushUnreadCount} from "@/lib/push-security"
import {NotificationDismissButton} from "@/components/notification-dismiss-button"
import {NotificationWriteForm} from "@/components/notification-write-form"
import {withRequestDeadline} from "@/lib/request-deadline"
import {listPage} from "@/lib/list-query"
import {confirmedNotificationInboxPage,confirmedNotificationInboxSample} from "@/lib/notification-inbox-read"
import Link from 'next/link'
import { createClient } from '@/lib/supabase/crew-server'
import { markNotificationRead, markAllNotificationsRead } from '@/lib/actions/uptilldawn'
import {PendingSubmitButton} from '@/components/ui/pending-submit-button'
import { nlStatus } from '@/lib/ui-nl'
import { NotificationBadgeSync } from '@/components/notification-badge-sync'
import { NotificationOpenLink } from '@/components/admin/notification-open-link'
import { requestUiLocale } from '@/lib/server-locale'
import { translateRuntimeUi } from '@/lib/ui-translation-runtime'
import { administrationNotificationHref } from '@/lib/administration/navigation'
import { promotionNotificationHref, safeNotificationPath } from '@/lib/portal-access'

export const dynamic = 'force-dynamic'
const unconfirmedInboxRead={data:null,error:{code:'notification_inbox_read_unconfirmed'}}
function boundedInboxRead<T>(build:(signal:AbortSignal)=>PromiseLike<T>){
  return withRequestDeadline(3400,build).catch(()=>unconfirmedInboxRead)
}

function safeNotificationLink(value:string|null):string|null {
  if (!value) return null
  const safe=safeNotificationPath(value)
  return safe==='/notifications' && value!=='/notifications' ? null : safe
}

export default async function Page({searchParams}:{searchParams?:Promise<{page?:string;scope?:string;view?:string}>}={}) {
  const params=await (searchParams??Promise.resolve({page:undefined,scope:undefined,view:undefined}))
  const selectedView=params.view==='all'?'all':'unread'
 const page=listPage(params.page,99999)
  const pageSize=50
  const offset=(page-1)*pageSize
  const [verified,locale] = await Promise.all([
    withRequestDeadline(3400,async signal=>{
      const s=await createClient()
      signal.throwIfAborted()
      return {s,session:await s.auth.getUser()}
    }).catch(()=>null),
    requestUiLocale(),
  ])
  const labels={
    nl:{retry:'Opnieuw proberen',summaryError:'De status van je volledige inbox kon niet worden gecontroleerd.',unread:'Ongelezen',all:'Alle meldingen',empty:'Geen ongelezen meldingen.',emptyPage:'Geen meldingen op deze pagina.',clearAll:'Alles als gelezen (alle pagina’s)',clearing:'Verwerken…'},
    fr:{retry:'Réessayer',summaryError:'Impossible de vérifier l’état complet de votre boîte de réception.',unread:'Non lues',all:'Toutes les notifications',empty:'Aucune notification non lue.',emptyPage:'Aucune notification sur cette page.',clearAll:'Tout marquer comme lu (toutes les pages)',clearing:'Traitement…'},
    en:{retry:'Try again',summaryError:'Could not check the status of your entire inbox.',unread:'Unread',all:'All notifications',empty:'No unread notifications.',emptyPage:'No notifications on this page.',clearAll:'Mark all as read (all pages)',clearing:'Processing…'},
    de:{retry:'Erneut versuchen',summaryError:'Der Status deines gesamten Posteingangs konnte nicht geprüft werden.',unread:'Ungelesen',all:'Alle Mitteilungen',empty:'Keine ungelesenen Mitteilungen.',emptyPage:'Keine Mitteilungen auf dieser Seite.',clearAll:'Alle als gelesen markieren (alle Seiten)',clearing:'Wird verarbeitet…'},
  }[locale]
  const session=verified?.session
  const user=session?.data?.user
  const authenticationRequired=session?.error?.status===401||session?.error?.status===403||
    session?.error?.name==='AuthSessionMissingError'
  if(authenticationRequired||(session?.error===null&&user===null))return null
  if(!verified||session?.error!==null||!user||typeof user.id!=='string'||!user.id.trim()){
    return <main className="space-y-4 p-4 md:p-8">
      <h1 className="text-3xl font-black">{translateRuntimeUi("Meldingen",locale)}</h1>
      <div className="space-y-2 rounded-xl border p-4" data-no-translate>
        <p role="alert">{translateRuntimeUi("Meldingen konden niet worden geladen.",locale)}</p>
        <a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{labels.retry}</a>
      </div>
    </main>
  }
  const {s}=verified

  const notificationQuery=s.from('crew_notifications')
    .select('id,title,body,kind,link,read_at,created_at')
    .eq('user_id',user.id)
    .neq('kind', 'error_report')
    .order('created_at',{ascending:false})
    .order('id',{ascending:false})
  const [{data,error:readError},{data:badgeCount,error:badgeError}] = await Promise.all([
    boundedInboxRead(signal=>(selectedView==='unread'?notificationQuery.is('read_at',null):notificationQuery).range(offset,offset+pageSize).retry(false).abortSignal(signal)),
    boundedInboxRead(signal=>s.rpc('upt_notification_badge_count').retry(false).abortSignal(signal)),
  ])

  const inboxPage=readError===null?confirmedNotificationInboxPage(data,pageSize,selectedView):null
  const error=inboxPage===null
  const hasNext=inboxPage?.hasNext===true
  const visibleRows=inboxPage?.rows??null
  // Preserve the device badge until a successful signed count is confirmed.
  const reportedUnreadCount=badgeError===null?confirmedPushUnreadCount(badgeCount):null
  // An empty Unread page does not mean the inbox is empty. Keep the
  // remove-all action reachable immediately after the user marks everything
  // read, and when they open an out-of-range page. RLS hides dismissed rows.
  const hasVisibleRows=Boolean(visibleRows?.length)
  const unreadRows=visibleRows?.filter(row=>!row.read_at)??[]
  const visibleUnread=unreadRows.length>0
  // The SQL badge omits older check-ins, check-outs and break warnings.
  // Compare only rows that unconditionally count so clock differences and a
  // legitimate stale attendance notification cannot look like inconsistent data.
  const minimumBadgeCount=unreadRows.filter(row=>!['check_ins','check_outs','break_warning'].includes(row.kind)).length
  const unreadCount=reportedUnreadCount!==null&&reportedUnreadCount>=minimumBadgeCount?reportedUnreadCount:null
  const inboxSampleResult=!error&&(!hasVisibleRows||(unreadCount===null&&!visibleUnread))
    ? await boundedInboxRead(signal=>s.from('crew_notifications').select('read_at').eq('user_id',user.id)
      .neq('kind','error_report').order('read_at',{ascending:true,nullsFirst:true}).retry(false).abortSignal(signal).limit(1).maybeSingle())
    : null
  const inboxSample=inboxSampleResult?.error===null?confirmedNotificationInboxSample(inboxSampleResult.data):null
  // The page and fallback sample use separate snapshots. If the first
  // page was empty and a later sample finds a matching row, retry rather
  // than announcing zero. A later page may legitimately be empty.
  const contradictsEmptyPage=page===1&&!hasVisibleRows&&inboxSample?.hasRow===true&&
    (selectedView==='all'||inboxSample.readAt===null)
  const inboxStatusError=contradictsEmptyPage||unreadCount===null||(inboxSampleResult!==null&&inboxSample===null)
  const inboxHasRows=hasVisibleRows||inboxSample?.hasRow===true
  const canMarkAllRead=(unreadCount??0)>0||visibleUnread||(inboxSample?.hasRow===true&&inboxSample.readAt===null)
  const scope=params.scope==='administration'?'administration':params.scope==='promotion'?'promotion':null
  const prefix=scope==='administration'?'/portals/administration/modules/notifications':scope==='promotion'?'/portals/promotion/notifications':'/notifications'
  const scopedSuffix=scope?'&scope='+scope:''
  const pageHref=(target:number)=>prefix+'?page='+target+'&view='+selectedView+scopedSuffix
  const viewHref=(view:'unread'|'all')=>prefix+'?view='+view+scopedSuffix
  if(badgeError)console.error('[Notifications] badge count',badgeError.code)

  return <main className="space-y-4 p-4 md:p-8">
    {unreadCount!==null&&<NotificationBadgeSync count={unreadCount}/>}
    <h1 className="text-3xl font-black">{translateRuntimeUi("Meldingen",locale)}</h1>
    <nav aria-label={translateRuntimeUi("Meldingen",locale)} className="flex flex-wrap gap-2">
      <Link prefetch={false} href={viewHref('unread')} aria-current={selectedView==='unread'?'page':undefined} className={`rounded-xl border px-4 py-2 text-sm font-semibold ${selectedView==='unread'?'border-violet-500 bg-violet-500/10':'hover:bg-muted/30'}`}>{labels.unread}{unreadCount!==null?` (${unreadCount})`:''}</Link>
      <Link prefetch={false} href={viewHref('all')} aria-current={selectedView==='all'?'page':undefined} className={`rounded-xl border px-4 py-2 text-sm font-semibold ${selectedView==='all'?'border-violet-500 bg-violet-500/10':'hover:bg-muted/30'}`}>{labels.all}</Link>
    </nav>
    {(error||inboxStatusError)&&<div className="space-y-2 rounded-xl border p-4" data-no-translate>
      <p role="alert">{error?translateRuntimeUi("Meldingen konden niet worden geladen.",locale):labels.summaryError}</p>
      <a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{labels.retry}</a>
    </div>}
    {!error&&<div className="flex flex-wrap justify-end gap-2">
    {canMarkAllRead&&<NotificationWriteForm action={markAllNotificationsRead} locale={locale}>
      <PendingSubmitButton pendingLabel={labels.clearing} className="rounded-lg border px-4 py-2 text-sm font-semibold">{labels.clearAll}</PendingSubmitButton>
    </NotificationWriteForm>}
    {inboxHasRows&&<NotificationDismissButton action={markAllNotificationsRead} locale={locale}/>}
    </div>}
    {error||contradictsEmptyPage ? null : !visibleRows?.length ? <p>{page>1?labels.emptyPage:selectedView==='unread'?labels.empty:translateRuntimeUi("Geen meldingen.",locale)}</p> : visibleRows.map(n => {
      const safeLink=scope==='administration'?administrationNotificationHref(n.link):
        scope==='promotion'?promotionNotificationHref(n.link):safeNotificationLink(n.link)
      return <article key={n.id} className={`rounded-xl border p-4 ${n.read_at ? '' : 'border-violet-500'}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-bold">{translateRuntimeUi(n.title,locale)}</h2>
            {n.body && <p className="mt-1 text-sm">{translateRuntimeUi(n.body,locale)}</p>}
            <p className="mt-2 text-xs text-muted-foreground">{new Date(n.created_at).toLocaleString(locale==='nl'?'nl-BE':locale==='fr'?'fr-BE':locale==='de'?'de-BE':'en-BE')} · {translateRuntimeUi(nlStatus(n.kind),locale)}</p>
          </div>
          {!n.read_at && <span className="rounded-full bg-violet-500/20 px-2 py-1 text-xs font-bold text-violet-300">{translateRuntimeUi("NIEUW",locale)}</span>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {safeLink && <NotificationOpenLink href={safeLink} title={translateRuntimeUi("Opent direct in de juiste context",locale)} className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-bold">{translateRuntimeUi("OPENEN",locale)}</NotificationOpenLink>}
          <NotificationDismissButton action={markAllNotificationsRead} locale={locale} id={n.id}/>
          {!n.read_at && <NotificationWriteForm action={markNotificationRead} locale={locale}>
            <input type="hidden" name="notification_id" value={n.id}/>
            <PendingSubmitButton pendingLabel={labels.clearing} className="rounded-lg border px-3 py-2 text-sm">{translateRuntimeUi("Markeer gelezen",locale)}</PendingSubmitButton>
          </NotificationWriteForm>}
        </div>
      </article>
    })}
    {(page>1||hasNext)&&<nav aria-label={translateRuntimeUi("Meldingspagina’s",locale)} className="flex items-center justify-between gap-3"><span>{translateRuntimeUi('Pagina',locale)} {page}</span><div className="flex gap-2">{page>1&&<Link prefetch={false} href={pageHref(page-1)} className="rounded-lg border px-3 py-2">{translateRuntimeUi('Vorige',locale)}</Link>}{hasNext&&<Link prefetch={false} href={pageHref(page+1)} className="rounded-lg border px-3 py-2">{translateRuntimeUi('Volgende',locale)}</Link>}</div></nav>}
  </main>
}
