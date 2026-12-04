import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {godModeEntryRedirect} from '../src/shared/god-mode-entry.ts'

test('all seven ordinary roles stay signed in and get a settled denial on every God Mode entry route',()=>{
 for(const _role of ['head_admin','left_hand','right_hand','administration','promotion','responsible','staff']){
  for(const path of ['/god-mode','/god-mode/login','/god-mode/setup'])
   assert.equal(godModeEntryRedirect(path,{signedIn:true,owner:false}),'/unauthorized')
 }
})

test('anonymous God Mode routes go to login; signed Maker still requires a server-verified session',()=>{
 for(const path of ['/god-mode','/god-mode/login','/god-mode/setup']){
  assert.equal(godModeEntryRedirect(path,{signedIn:false,owner:false}),'/login')
  assert.equal(godModeEntryRedirect(path,{signedIn:true,owner:true}),null)
 }
 for(const path of ['/login/admin','/maker-mode','/qr','/portals','/god-moderation'])
  assert.equal(godModeEntryRedirect(path,{signedIn:true,owner:false}),null)
 const router=readFileSync(new URL('../src/screens/original-application.tsx',import.meta.url),'utf8')
 assert.match(router,/if\(auth\.loading\)return <Loading\/>[\s\S]*godModeEntryRedirect\(location\.pathname,\{signedIn:!!auth\.user,owner:auth\.isOwner\}\)[\s\S]*<Navigate to=\{godModeTarget\} replace\/>/)
 const source=readFileSync(new URL('../../app/god-mode/page.tsx',import.meta.url),'utf8')
 assert.match(source,/upt_god_session_valid/)
 const api=readFileSync(new URL('../src/api/native-original-view-data.ts',import.meta.url),'utf8')
 assert.match(api,/if\(body\.id==="god-session-rpc"\)\{\s*if\(!identity\.is_owner\)return unavailable\(403\)/)
})
