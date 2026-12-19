import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {notificationInboxIntent,requestNotificationInboxUpdate,NotificationInboxWriteUnconfirmed} from '../lib/notification-inbox-intent.ts'

const actions=readFileSync('lib/actions/uptilldawn.ts','utf8')
const notification=readFileSync('app/(app)/notifications/page.tsx','utf8')
const administration=readFileSync('app/(app)/portals/administration/modules/[slug]/page.tsx','utf8')
const migration=readFileSync('supabase/migrations/20261204103500_notification_inbox_bulk_actions.sql','utf8')
const confirm=readFileSync('components/notification-dismiss-button.tsx','utf8')

test('bulk-read uses one database statement on the signed caller and fixed snapshot',()=>{
 const body=actions.slice(actions.indexOf('export async function markAllNotificationsRead('),actions.indexOf('export async function archiveEvent('))
 assert.match(body,/const intent=notificationInboxIntent\(fd\)[\s\S]*?rpc\('upt_manage_own_notification_inbox',intent\)[\s\S]*?confirmedNotificationInboxCount\(data,intent\)/)
 assert.doesNotMatch(body,/\.update\(|service_role|adminClient|for *\(/)
 assert.match(migration,/v_user uuid:=auth\.uid\(\)/)
 assert.match(migration,/n\.user_id=v_user and n\.dismissed_at is null and n\.created_at<=v_now/)
 assert.match(migration,/v_now timestamptz:=statement_timestamp\(\)/)
 assert.match(migration,/as restrictive for select to authenticated using \(dismissed_at is null\)/)
 assert.doesNotMatch(migration,/\bDELETE FROM\b/i)
})
test('all inboxes keep refresh and require a second click before dismissing',()=>{
 for(const href of ['/notifications','/portals/administration/modules/notifications','/portals/promotion/notifications'])assert.ok(actions.includes("revalidatePath('"+href+"')"))
 assert.match(notification,/NotificationWriteForm action=\{markAllNotificationsRead\} locale=\{locale\}/)
 assert.match(notification,/NotificationDismissButton.*id=\{n\.id\}/)
 assert.match(notification,/PendingSubmitButton/)
 for(const text of ['alle pagina’s','toutes les pages','all pages','alle Seiten'])assert.ok(notification.includes(text),text)
 assert.match(administration,/await markAllNotificationsRead\(formData\)/)
 assert.match(confirm,/if\(!armed\)return <button type="button"/)
 assert.match(confirm,/setArmed\(false\)/)
})
test('invalid actions, duplicate keys and missing confirmation are rejected',()=>{
 const request=new FormData()
 assert.deepEqual(notificationInboxIntent(request),{p_action:"read_all"})
 request.set("notification_action","dismiss_all")
 assert.throws(()=>notificationInboxIntent(request))
 request.set("confirm","yes")
 assert.deepEqual(notificationInboxIntent(request),{p_action:"dismiss_all"})
 request.append("confirm","yes")
 assert.throws(()=>notificationInboxIntent(request))
})

test('confirmed notification actions still require a matching complete intent',()=>{
 for(const bad of [
  {notification_action:'cancel'},
  {notification_action:'dismiss_all',notification_id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be5'},
  {notification_action:'dismiss_one'},
  {notification_action:'dismiss_one',notification_id:'invalid'},
 ]){
  const form=new FormData()
  form.set('confirm','yes')
  for(const [name,value] of Object.entries(bad))form.set(name,value)
  assert.throws(()=>notificationInboxIntent(form),/Invalid notification action/)
 }
})

test('a bulk inbox change with a plausible count but unconfirmed status is not acknowledged or replayed',async()=>{
 for(const error of [undefined,false,0,'']){
  let calls=0
  await assert.rejects(requestNotificationInboxUpdate(()=>{
   calls++
   return Promise.resolve(error===undefined?{data:1}:{data:1,error})
  }),NotificationInboxWriteUnconfirmed)
  assert.equal(calls,1)
 }
 assert.deepEqual(await requestNotificationInboxUpdate(()=>Promise.resolve({data:0,error:null})),{data:0,error:null})
})
