import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {canImportBriefing,readBriefingAccess} from '../lib/briefing-session.ts'

const get=path=>readFileSync(path,'utf8')
function files(path){
 return readdirSync(path,{withFileTypes:true}).flatMap(node=>{
  const child=join(path,node.name)
  if(node.isDirectory())return ['generated','node_modules'].includes(node.name)?[]:files(child)
  return /\.tsx?$/.test(node.name)?[child]:[]
 })
}
test('signed app code reads named operational data through scoped RPCs, never the closed profiles table',()=>{
 const offenders=['app','components','lib','modern/src'].flatMap(files).filter(path=>
  /\.from\(\s*['"]profiles['"]\s*\)\.select\(/.test(get(path)))
 assert.deepEqual(offenders,[])
 const home=get('app/(app)/page.tsx')
 assert.match(home,/current\.role==='staff'[\s\S]*upt_staff_workplace_live_status/)
 assert.match(home,/current\.role==='responsible_lead'[\s\S]*upt_manager_live_sessions_with_names/)
 assert.match(home,/s\.rpc\('upt_staff_workplace_live_status_visible',[^\n]+\.abortSignal\(signal\)\.retry\(false\)/)
 assert.match(home,/staffLivePeople===null\?<DashboardLiveStatusRecovery/)
})
test('new profile RPCs stay data-minimal, Maker-hidden and preserve the original admin row policy',()=>{
 const migration=get('supabase/migrations/20261204172000_scope_operational_profile_reads.sql')
 assert.match(migration,/actor\.id=\(select auth\.uid\(\)\)/)
 assert.match(migration,/actor\.role='admin' and actor\.approved=true and actor\.account_blocked=false/)
 assert.match(migration,/alter policy portal_role_admin_read/)
 assert.match(migration,/not upt_private\.is_app_owner\(p\.id\)/)
 assert.match(migration,/from public\.upt_manager_live_sessions\(\) s/)
 assert.doesNotMatch(migration,/grant\s+(?:select|insert|update|delete)\b/i)
 assert.doesNotMatch(migration,/national_register_number|home_address|\biban\b|\bemail\b/)
})
test('briefing imports accept only the verified matching, approved, non-blocked role',()=>{
 const actor={id:'signed',approved:true,account_blocked:false,effective_role:'responsible_lead'}
 assert.equal(canImportBriefing(actor.id,[actor]),true)
 assert.equal(canImportBriefing(actor.id,[{...actor,effective_role:'admin'}]),true)
 for(const patch of [{id:'different'},{approved:false},{account_blocked:true},{effective_role:'staff'},{effective_role:null}]){
  assert.equal(canImportBriefing(actor.id,[{...actor,...patch}]),false)
 }
 assert.equal(canImportBriefing(actor.id,null),false)
})

test('briefing access cancels an in-flight role read without retrying or granting access',async()=>{
 const controller=new AbortController()
 let reads=0,sourceSignal,started
 const pending=new Promise(resolve=>started=resolve)
 const work=readBriefingAccess('fixture-actor',()=>{
  reads++
  const unresolved=new Promise(()=>{})
  unresolved.abortSignal=signal=>{sourceSignal=signal;started();return unresolved}
  return unresolved
 },controller.signal)
 await pending
 controller.abort()
 assert.equal(await work,'unavailable')
 assert.equal(sourceSignal.aborted,true)
 assert.equal(reads,1)
 assert.equal(await readBriefingAccess('fixture-actor',()=>{reads++;throw Error('must not start')},controller.signal),'unavailable')
 assert.equal(reads,1)
})
