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
 ['captureEventTemplate','upt_capture_event_template',{event_id:id,name:'Template',section:'workplaces'}, {p_event:id,p_name:'Template',p_sections:['workplaces']}],
 ['applyEventTemplate','upt_apply_event_template',base,{p_template:id,p_name:base.name,p_start:start,p_end:end,p_venue:base.venue,p_address:base.address}],
]
function input(fields){
 const form=new FormData()
 for(const [a,b] of Object.entries(fields)){if(Array.isArray(b)){for(const value of b)form.append(a,value)}else form.set(a,b)}
 return form
}
function setup({data=created,error=null,approved=true,admin=true,transport,insertReceipt}={}){
 const calls=[],paths=[],redirects=[]
 const client={
  auth:{getUser:async()=>({data:{user:{id}},error:null})},
  from:table=>({insert(row){
   calls.push([table,row])
   return {select(columns){assert.equal(columns,'id');return this},retry(value){assert.equal(value,false);return this},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
    maybeSingle:async()=>insertReceipt?insertReceipt(row):{data:{id:row.id},error:null}}
  }}),
  rpc:(name,args)=>{
   calls.push([name,args])
   const pending=name==='upt_is_approved'?Promise.resolve({data:approved,error:null}):
    name==='upt_is_admin'?Promise.resolve({data:admin,error:null}):
    transport?transport():Promise.resolve({data,error})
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
  const result=await actions[action](input(fields))
  if(action==='snapshotPlatformConfiguration'||action==='captureEventTemplate')assert.deepEqual(result,{saved:true})
  assert.deepEqual(confirmed.calls.filter(call=>call[0]===rpc),[[rpc,args]])
  assert.ok(confirmed.paths.includes('/admin/platform'))
  assert.deepEqual(confirmed.redirects,action==='applyEventTemplate'?['/events']:[])
 })
}
test("capturing an empty or invalid section set never creates a template",async()=>{
 for(const section of [[],['workplaces','workplaces'],['not-a-template-section']]){
  const f=setup()
  await assert.rejects(actions.captureEventTemplate(input({event_id:id,name:'Template',section})),{cause:'platform_operation_rejected'})
  assert.equal(f.calls.some(([name])=>name==='upt_capture_event_template'),false)
  assert.deepEqual(f.paths,[])
 }
})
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

for(const [name,table,fields] of [
 ['savePayRate','staff_pay_rates',{user_id:id,effective_from:'2026-12-01',hourly_rate:'21,05'}],
 ['createKnowledgeArticle','knowledge_articles',{title:'  Safety  ',body:'  Evacuation instructions  ',event_id:id}],
]){
 test(name+' verifies exact insertion before the overview refreshes',async()=>{
  for(const [insertReceipt,cause] of [
   [()=>({data:null,error:null}),'platform_operation_unknown'],
   [()=>({data:{id:created},error:null}),'platform_operation_unknown'],
   [()=>{throw Error('transport interrupted')},'platform_operation_unknown'],
   [()=>({data:null,error:{code:'23503'}}),'platform_operation_rejected'],
  ]){
   const f=setup({insertReceipt})
   assert.deepEqual(await actions[name](input(fields)),{code:cause})
   assert.equal(f.calls.filter(c=>c[0]===table).length,1)
   assert.deepEqual(f.paths,[])
  }
  const f=setup()
  await actions[name](input(fields))
  const rows=f.calls.filter(c=>c[0]===table)
  assert.equal(rows.length,1)
  assert.equal(rows[0][1].created_by,id)
  if(name==='savePayRate')assert.equal(rows[0][1].hourly_rate_cents,2105)
  else assert.equal(rows[0][1].title,'Safety')
  assert.ok(f.paths.includes('/admin/platform'))
 })
}
test('missing or fractional cent hourly rate cannot create a payroll row',async()=>{
 for(const fields of [{},{hourly_rate:''},{hourly_rate:'  '},{hourly_rate:'1,005'}]){
  const f=setup()
  await assert.rejects(actions.savePayRate(input({user_id:id,effective_from:'2026-12-01',...fields})))
  assert.equal(f.calls.some(c=>c[0]==='staff_pay_rates'),false)
 }
})

test('asset metadata submits once and refreshes only on a confirmed void response',async()=>{
 const fields={item_id:id,unit_cost:'315,15',reorder_threshold:'2'}
 for(const [options,expect] of [
  [{data:null},{saved:true}],[{data:{}},{code:'platform_operation_unknown'}],
  [{data:null,error:{code:'P0001'}},{code:'platform_operation_rejected'}],
  [{transport:()=>Promise.reject(Error('offline'))},{code:'platform_operation_unknown'}],
 ]){
  const f=setup(options)
  assert.deepEqual(await actions.updateAssetMetadata(input(fields)),expect)
  const r=f.calls.filter(c=>c[0]==='upt_update_inventory_asset_form')
  assert.equal(r.length,1)
  assert.equal(r[0][1].p_unit_cost_cents,31515)
  assert.equal(f.paths.length>0,expect.saved===true)
 }
 const invalid=setup()
 assert.deepEqual(await actions.updateAssetMetadata(input({...fields,unit_cost:'2,005'})),{code:'platform_operation_rejected'})
 assert.ok(!invalid.calls.some(c=>c[0]==='upt_update_inventory_asset_form'))
})

test('feature rollout requires an explicitly entered percentage; zero remains valid',async()=>{
 const base={feature_key:'test_feature',enabled:'on',audience:'staff'}
 for(const fields of [base,{...base,rollout_percentage:''},{...base,rollout_percentage:'   '},
  {...base,rollout_percentage:'100.5'},{...base,rollout_percentage:'101'},
  {...base,rollout_percentage:'1e2'},{...base,rollout_percentage:'0x10'},{...base,rollout_percentage:['10','20']}]){
  const f=setup({data:null})
  await assert.rejects(actions.setFeatureRollout(input(fields)))
  assert.equal(f.calls.some(c=>c[0]==='upt_set_feature_rollout'),false)
  assert.deepEqual(f.paths,[])
 }
 const f=setup({data:null})
 assert.deepEqual(await actions.setFeatureRollout(input({...base,rollout_percentage:'0'})),{saved:true})
 assert.equal(f.calls.find(c=>c[0]==='upt_set_feature_rollout')[1].p_rollout_percentage,0)
})

test('asset metadata rejects ambiguous fields before a write and keeps confirmed decimal amounts',async()=>{
 const base={item_id:id,asset_code:'QA',maintenance_due_at:'2026-10-25T02:30',maintenance_occurrence:'later'}
 for(const invalid of [
  {asset_code:new File(['name'],'asset.txt')},{asset_notes:['First','Second']},
  {maintenance_occurrence:['later','earlier']},{reorder_threshold:'0x10'},
  {reorder_threshold:'1.0'},{reorder_threshold:'1e2'},{unit_cost:['3,50','5']},
 ]){
  const f=setup({data:null})
  assert.deepEqual(await actions.updateAssetMetadata(input({...base,...invalid})),{code:'platform_operation_rejected'})
  assert.equal(f.calls.some(([name])=>name==='upt_update_inventory_asset_form'),false)
  assert.deepEqual(f.paths,[])
 }
 const f=setup({data:null})
 const outcome=await actions.updateAssetMetadata(input({...base,reorder_threshold:'0',unit_cost:'3,50',asset_notes:' On site  '}))
 assert.deepEqual(outcome,{saved:true})
 assert.deepEqual(f.calls.filter(([name])=>name==='upt_update_inventory_asset_form'),[[
  'upt_update_inventory_asset_form',{p_item:id,p_asset_code:'QA',p_barcode:undefined,p_serial_number:undefined,
   p_location_label:undefined,p_maintenance_due_at:'2026-10-25T01:30:00.000Z',
   p_reorder_threshold:0,p_unit_cost_cents:350,p_notes:'On site'},
 ]])
})

test('original automation respects SQL nullable timings and rejects ambiguous controls before submitting',async()=>{
 const base={automation_key:'event_readiness',delay_minutes:'0',reminder_minutes:'  ',escalation_minutes:'',cooldown_minutes:'43200',max_retries:'20'}
 for(const invalid of [
  {automation_key:''},{automation_key:'x y'},
  {enabled:'off'},{enabled:['on','on']},{delay_minutes:'1e4'},{delay_minutes:'0x10'},
  {delay_minutes:'1.0'},{reminder_minutes:'0'},{escalation_minutes:'43201'},
  {max_retries:'21'},{channel:['email','sms']},{channel:new File(['email'],'channel.txt')},
 ]){
  const f=setup({data:null})
  await assert.rejects(actions.saveAutomationRule(input({...base,...invalid})),{cause:'platform_operation_rejected'})
  assert.equal(f.calls.some(([name])=>name==='upt_save_automation_rule'),false)
  assert.deepEqual(f.paths,[])
 }
 const f=setup({data:null})
 await actions.saveAutomationRule(input(base))
 assert.deepEqual(f.calls.filter(([name])=>name==='upt_save_automation_rule'),[['upt_save_automation_rule',{
  p_key:'event_readiness',p_enabled:false,p_delay_minutes:0,p_reminder_minutes:null,p_escalation_minutes:null,
  p_cooldown_minutes:43200,p_max_retries:20,p_channels:['in_app'],
 }]])
})
