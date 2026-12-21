import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
const read=path=>readFileSync(new URL("../../"+path,import.meta.url),"utf8")

test("mounted notification routes preserve scoped reads and audited inbox actions",()=>{
 const page=read("app/(app)/notifications/page.tsx")
 const promotion=read("app/(app)/portals/promotion/notifications/page.tsx")
 const office=read("app/(app)/portals/administration/modules/notifications/page.tsx")
 const actions=read("lib/actions/uptilldawn.ts")
 const native=read("modern/src/api/native-platform-actions.ts")
 for(const source of [promotion,office])assert.match(source,/NotificationsPage.*?notifications\/page/)
 assert.match(page,/\.eq\('user_id',user\.id\)[\s\S]*?\.neq\('kind',\s*'error_report'\)/)
 assert.match(page,/const pageSize=50/)
 assert.match(page,/\.range\(offset,offset\+pageSize\)/)
 assert.match(page,/\.limit\(1\)\.maybeSingle\(\)/)
 assert.match(page,/badgeError===null\?confirmedPushUnreadCount\(badgeCount\):null/)
 assert.match(page,/readError===null\?confirmedNotificationInboxPage\(data,pageSize,selectedView\):null/)
 assert.match(page,/safeNotificationLink\(n\.link\)/)
 assert.match(page,/action=\{markNotificationRead\}/)
 assert.match(page,/action=\{markAllNotificationsRead\}/)
 assert.match(actions,/const id=uuid\.parse\(fd\.get\('notification_id'\)\)[\s\S]*?confirmCrewAction\('upt_mark_notification_read',[\s\S]*?rpc\('upt_mark_notification_read',\{p_notification:id\}\)\.retry\(false\)\.abortSignal\(signal\)/)
 assert.match(actions,/const intent=notificationInboxIntent\(fd\)[\s\S]*?rpc\('upt_manage_own_notification_inbox',intent\)[\s\S]*?confirmedNotificationInboxCount\(data,intent\)/)
 assert.match(native,/rpc:"upt_mark_notification_read"/)
})
