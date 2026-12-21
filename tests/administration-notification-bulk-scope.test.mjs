import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync('app/(app)/portals/administration/modules/[slug]/page.tsx','utf8')
const inbox=readFileSync('app/(app)/notifications/page.tsx','utf8')
test('the Administration module delegates bulk actions to the scoped personal inbox',()=>{
 assert.match(source,/if\(slug==="notifications"\)return AdministrationNotifications/)
 assert.doesNotMatch(source,/const notificationRows=slug==="notifications"/)
 assert.match(inbox,/s\.rpc\('upt_notification_badge_count'\)/)
 assert.match(inbox,/canMarkAllRead&&<NotificationWriteForm action=\{markAllNotificationsRead\}/)
 assert.match(inbox,/inboxHasRows&&<NotificationDismissButton action=\{markAllNotificationsRead\}/)
})
test('bulk read label explicitly states that it includes other pages in all four locales',()=>{
 for(const label of ['alle pagina’s','toutes les pages','all pages','alle Seiten'])assert.ok(inbox.includes(label))
})

test('single and bulk read refresh administration and shared notification inboxes',()=>{
 for(const name of ['markAdministrationNotificationRead','markAllAdministrationNotificationsRead']){
  const start=source.indexOf('async function '+name+'(')
  const end=source.indexOf('\n}',start)
  assert.ok(start>=0&&end>start)
  const action=source.slice(start,end)
  assert.ok(action.includes("revalidatePath('/portals/administration/modules/notifications')"))
  assert.ok(action.includes("revalidatePath('/notifications')"))
  assert.doesNotMatch(action,/from\('crew_notifications'\)\.update/)
 }
 const single=source.slice(source.indexOf('async function markAdministrationNotificationRead'),source.indexOf('async function markAllAdministrationNotificationsRead'))
 const bulk=source.slice(source.indexOf('async function markAllAdministrationNotificationsRead'),source.indexOf('const ui='))
 assert.match(single,/rpc\('upt_mark_notification_read'/)
 assert.match(bulk,/await markAllNotificationsRead\(formData\)/)
 assert.match(source,/import \{markAllNotificationsRead\}/)
})

test('notification pagination does not expose next-page navigation on database errors',()=>{
 assert.match(inbox,/const inboxPage=readError===null\?confirmedNotificationInboxPage\(data,pageSize,selectedView\):null/)
 assert.match(inbox,/const hasNext=inboxPage\?\.hasNext===true/)
 assert.match(inbox,/role="alert"/)
})

test('administration inbox pages are chronological with stable UUID tie-breaking',()=>{
 assert.match(inbox,/\.eq\('user_id',user.id\)[\s\S]*?\.neq\('kind', 'error_report'\)[\s\S]*?\.order\('created_at',\{ascending:false\}\)[\s\S]*?\.order\('id',\{ascending:false\}\)/)
 assert.match(inbox,/\.range\(offset,offset\+pageSize\)/)
})
