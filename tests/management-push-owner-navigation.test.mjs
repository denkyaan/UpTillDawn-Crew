import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
test('push settings belong to management instead of the notification feed',async()=>{
 const settings=await readFile(new URL('../app/(app)/settings/page.tsx',import.meta.url),'utf8')
 const notifications=await readFile(new URL('../app/(app)/notifications/page.tsx',import.meta.url),'utf8')
 assert.match(settings,/<PushNotificationSettings locale=\{locale\}\/>/)
 assert.doesNotMatch(notifications,/PushNotificationSettings/)
})
test('God Mode management navigation is visible only for owner RPC',async()=>{
 const settings=await readFile(new URL('../app/(app)/settings/page.tsx',import.meta.url),'utf8')
 const reads=await readFile(new URL('../lib/own-profile-settings-read.ts',import.meta.url),'utf8')
 assert.match(settings,/await readOwnProfileSettings\(s,user\.id,isAdminProfile,isAdmin\)/)
 assert.match(reads,/showOwnerCard\?bounded\(signal=>db\.rpc\('upt_current_is_owner'\)/)
 assert.match(reads,/isOwner:owner\?\.error===null&&owner\.data===true/)
 assert.match(settings,/isOwner===true&&<AdminCard href="\/god-mode\/login"/)
})
