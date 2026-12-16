import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/actions/platform.ts',import.meta.url).href
const fixture=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL!==source)return next(id,ctx)
 if(id==='next/navigation')return fixture('export const redirect=path=>globalThis.__platformFixture.redirect(path)')
 if(id==='@/lib/supabase/crew-server')return fixture('export const createClient=async()=>globalThis.__platformFixture.client')
 if(id==='@/lib/save-success')return fixture('export const revalidatePath=path=>globalThis.__platformFixture.paths.push(path)')
 if(id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const actions=await import(source).finally(()=>hook.deregister())
const id='41af91a0-4b35-4639-a31c-d2bfc7a22238'
const created='c4ad93ef-f6ce-4aeb-802a-21a1fbfa9f0b'
const start='2026-12-01T22:00:00+01:00',end='2026-12-02T05:30:00+01:00'
const base={template_id:id,name:'Test event',start_at:start,end_at:end,venue:'Hall',address:'Example street'}
const operations=[
 ['snapshotPlatformConfiguration','upt_snapshot_platform_configuration',{note:'  version  '},{p_note:'version'}],
 ['captureEventTemplate','upt_capture_event_template',{event_id:id,name:'Template'}, {p_event:id,p_name:'Template',p_sections:[]}],
 ['applyEventTemplate','upt_apply_event_template',base,{p_template:id,p_name:base.name,p_start:start,p_end:end,p_venue:base.venue,p_address:base.address}],
]
function input(fields){
 const form=new FormData()
 for(const [a,b] of Object.entries(fields)){if(Array.isArray(b)){for(const value of b)form.append(a,value)}else form.set(a,b)}
 return form
}
function setup({data=created,error=null,approved=true,admin=true,transport}={}){
 const calls=[],paths=[],redirects=[]
 const client={
  auth:{getUser:async()=>({data:{user:{id}},error:null})},
  rpc:(name,args)=>{
   calls.push([name,args])
   if(name==='upt_is_approved')return Promise.resolve({data:approved,error:null})
   if(name==='upt_is_admin')return Promise.resolve({data:admin,error:null})
   const pending=transport?transport():Promise.resolve({data,error})
   return Object.assign(pending,{retry(value){assert.equal(value,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this}})
  },
 }
 globalThis.__platformFixture={client,paths,redirect:path=>redirects.push(path)}
 return {calls,paths,redirects}
}
test.afterEach(()=>delete globalThis.__platformFixture)

for(const [action,rpc,fields,args] of operations){
 test(action+' requires a confirmed UUID before refreshing or navigating',async()=>{
  for(const options of [{data:null},{data:true},{data:{}},{data:'unknown'},{transport:()=>Promise.reject(Error('connection reset'))}]){
   const f=setup(options)
   await assert.rejects(actions[action](input(fields)),{cause:'platform_operation_unknown'})
   assert.deepEqual(f.calls.filter(call=>call[0]===rpc),[[rpc,args]])
   assert.deepEqual(f.paths,[])
   assert.deepEqual(f.redirects,[])
  }
  const rejected=setup({data:null,error:{code:'P0001',message:'fixture'}})
  await assert.rejects(actions[action](input(fields)),{cause:'platform_operation_rejected'})
  assert.deepEqual(rejected.paths,[])
  const confirmed=setup()
  await actions[action](input(fields))
  assert.deepEqual(confirmed.calls.filter(call=>call[0]===rpc),[[rpc,args]])
  assert.ok(confirmed.paths.includes('/admin/platform'))
  assert.deepEqual(confirmed.redirects,action==='applyEventTemplate'?['/events']:[])
 })
}
test('applying a template never writes invalid times and a confirmed Office save stays in Office',async()=>{
 const f=setup()
 await assert.rejects(actions.applyEventTemplate(input({...base,end_at:'2026-12-01T22:30:00+02:00'})),/Einde moet/)
 assert.equal(f.calls.some(call=>call[0]==='upt_apply_event_template'),false)
 const office=setup()
 await actions.applyEventTemplate(input({...base,platform_origin:'administration'}))
 assert.deepEqual(office.redirects,['/portals/administration/modules/events?view=management'])
})

const settings=[
 ['setFeatureRollout','upt_set_feature_rollout',{feature_key:'test_feature',enabled:'on',audience:'staff',rollout_percentage:'70'}],
 ['restorePlatformConfiguration','upt_restore_platform_configuration',{version_id:id}],
 ['saveAutomationRule','upt_save_automation_rule',{automation_key:'test_rule',channel:['push','push','in_app'],enabled:'on'}],
]
for(const [action,rpc,fields] of settings){
 test(action+' does not refresh on an unconfirmed settings write',async()=>{
  for(const options of [{data:false},{data:'unknown'},{data:{}},{transport:()=>Promise.reject(Error('connection interrupted'))}]){
   const f=setup(options)
   await assert.rejects(actions[action](input(fields)),{cause:'platform_operation_unknown'})
   assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
   assert.deepEqual(f.paths,[])
  }
  const rejected=setup({data:null,error:{code:'P0001',message:'fixture'}})
  await assert.rejects(actions[action](input(fields)),{cause:'platform_operation_rejected'})
  assert.deepEqual(rejected.paths,[])
  const confirmed=setup({data:null})
  await actions[action](input(fields))
  assert.ok(confirmed.paths.includes('/admin/platform'))
  assert.equal(confirmed.calls.filter(call=>call[0]===rpc).length,1)
  if(action==='saveAutomationRule')assert.deepEqual(confirmed.calls.find(call=>call[0]===rpc)[1].p_channels,['push','in_app'])
 })
}
