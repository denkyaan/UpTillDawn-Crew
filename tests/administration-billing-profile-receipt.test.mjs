import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'

const url=new URL('../lib/migration/generated/components__administration__billing-profile.ts',import.meta.url).href
const peppolServer=new URL('../lib/administration/peppol-server.ts',import.meta.url).href
const mocks={
 'server-only':'',
 'next/cache':'export const revalidatePath=path=>globalThis.billingReceipt.refresh.push(path)',
 'next/navigation':"export const redirect=path=>{throw Error('REDIRECT:'+path)}",
 '@/lib/administration/page-access':'export const administrationPageAccess=async()=>globalThis.billingReceipt.access',
}
const hook=registerHooks({resolve(id,context,next){
 if((context.parentURL===url||context.parentURL===peppolServer)&&Object.hasOwn(mocks,id)){
  return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 }
 if(context.parentURL===peppolServer&&id==='./peppol')return next(id+'.ts',context)
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {save,approve}=await import(url).finally(()=>hook.deregister())
const actor='635fed14-00f9-4add-ae55-000000000211'
const revision='2030-06-01T12:34:56.123456+00:00'
const enterprise='01234567'+String(97-1234567%97).padStart(2,'0')
const fields={name:'Testvereniging',street_address:'Voorbeeld 42',postal_code:'1000',city:'Brussel',country_code:'BE',enterprise_number:enterprise,vat_number:'BE'+enterprise,peppol_endpoint:'0208:'+enterprise}
const profile={...fields,singleton:true,updated_at:revision}
function fixture(data,options={}){
 const refresh=[],writes=[],transport=[]
 const user={id:actor,role:options.staff?'staff':'admin',realIsAdmin:!options.staff,isAdmin:!options.staff,approved:true,account_blocked:false}
 const db={from(table){
  assert.equal(table,'admin_billing_profile')
  const filters=[]
  let write,requestSignal,single=false
  const q={
   select(selection){if(write)assert.equal(selection,'singleton');return q},
   eq(k,v){filters.push([k,v]);return q},
   maybeSingle(){single=true;return q},
   insert(values){write=values;return q},
   update(values){write=values;return q},
   retry(on){transport.push(on);return q},
   abortSignal(signal){requestSignal=signal;transport.push(signal);return q},
   then(ok,fail){
    if(single)return Promise.resolve(options.read?options.read(requestSignal):{data:options.missing?null:profile,error:null}).then(ok,fail)
    writes.push({write,filters});return Promise.resolve({data,error:options.error??null}).then(ok,fail)},
  }
  return q
 }}
 return {access:{ok:true,user,db},refresh,writes,transport,async run(action,extra={}){
  const form=new FormData()
  for(const [k,v] of Object.entries({...fields,version:options.missing?'':revision,...extra}))form.set(k,v)
  globalThis.billingReceipt=this
  try{return await action(form)}finally{delete globalThis.billingReceipt}
 }}
}
test('billing create, edit and approval require one confirmed organisation row before refreshing',async()=>{
 for(const [action,options] of [[save,{missing:true}],[save,{}],[approve,{}]])for(const [data,verified] of [
  [[{singleton:true}],true],[[{singleton:false}],false],[[{singleton:'true'}],false],[[{}],false],[[],false],
 ]){
  const f=fixture(data,options)
  if(verified)await f.run(action)
  else await assert.rejects(f.run(action),{cause:'platform_operation_unknown'})
  assert.equal(f.writes.length,1)
  const [{write,filters}]=f.writes
  if(options.missing){assert.equal(write.singleton,true);assert.deepEqual(filters,[])}
  else assert.deepEqual(filters,[['singleton',true],['updated_at',revision]])
  if(action===approve)assert.equal(write.approved_by,actor)
  assert.equal(f.transport.length,4)
  assert.ok(f.transport[0] instanceof AbortSignal)
  assert.equal(f.transport[1],false)
  assert.equal(f.transport[2],false)
  assert.ok(f.transport[3] instanceof AbortSignal)
  assert.equal(f.refresh.length,verified?2:0)
 }
})
test('billing approval remains Admin only, stale revisions and explicit SQL denials are not retried',async()=>{
 for(const [options,form,writes] of [[{staff:true},{},0],[{},{version:'old'},0],[{error:{code:'42501'}},{},1]]){
  const f=fixture(null,options)
  await assert.rejects(f.run(approve,form),{message:'REDIRECT:/portals/administration/modules/settings?billing=error'})
  assert.equal(f.writes.length,writes)
  assert.deepEqual(f.refresh,[])
 }
})

test('billing create and edit stay in the originating workspace after explicit SQL rejection',async()=>{
 for(const [workspace,path] of [['admin','/admin/management/finance/billing'],['office','/portals/administration/modules/settings']]){
  for(const missing of [true,false]){
   const f=fixture(null,{missing,error:{code:'42501'}})
   await assert.rejects(f.run(save,{admin_finance_workspace:workspace}),{message:'REDIRECT:'+path+'?billing=error'})
   assert.equal(f.writes.length,1)
   const [{write,filters}]=f.writes
   assert.equal(write.name,fields.name)
   assert.equal(write.singleton,missing?true:undefined)
   assert.deepEqual(filters,missing?[]:[['singleton',true],['updated_at',revision]])
   assert.deepEqual(f.refresh,[])
  }
 }
})

test('billing save and approval do not mutate a profile if its revision is unavailable or malformed',async t=>{
 for(const action of [save,approve]){
  const malformed=fixture(null,{read:()=>({data:{singleton:true},error:null})})
  await assert.rejects(malformed.run(action),{cause:'platform_operation_unknown'})
  assert.deepEqual(malformed.writes,[])
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const interrupted=fixture(null,{read:signal=>{started.resolve(signal);return release.promise}})
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const actionResult=interrupted.run(action)
   const check=assert.rejects(actionResult,{cause:'platform_operation_unknown'})
   const transport=await started.promise
   t.mock.timers.tick(6000)
   await check
   assert.equal(transport.aborted,true)
   release.resolve({data:profile,error:null})
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(interrupted.writes,[])
   assert.deepEqual(interrupted.refresh,[])
  }finally{release.resolve();t.mock.timers.reset()}
 }
})

test('Original billing preserves the Admin form after stale submissions and refuses incomplete seller details before approval',async()=>{
 for(const [action,extra,read] of [
  [save,{version:'obsolete'},()=>({data:profile,error:null})],
  [save,{name:'Organisation '+ 'A'.repeat(301)},()=>assert.fail('invalid input should not read the profile')],
  [save,{street_address:'Street 1\nBuilding 2'},()=>assert.fail('invalid input should not read the profile')],
  [approve,{},()=>({data:{...profile,city:''},error:null})],
  [approve,{version:''},()=>({data:null,error:null})],
 ]){
  const f=fixture(null,{read})
  await assert.rejects(f.run(action,{admin_finance_workspace:'admin',...extra}),{
   message:'REDIRECT:/admin/management/finance/billing?billing=error',
  })
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.refresh,[])
 }
})

test('Original billing only refreshes both views after one confirmed normalized edit of the selected revision',async()=>{
 const f=fixture([{singleton:true}])
 await f.run(save,{admin_finance_workspace:'admin',name:'  Testvereniging  ',country_code:' be ',
  enterprise_number:enterprise.slice(0,4)+'.'+enterprise.slice(4),vat_number:' be '+enterprise,
  iban:' be12 3456 7890 1234 '})
 assert.equal(f.writes.length,1)
 const [{write,filters}]=f.writes
 assert.deepEqual(filters,[['singleton',true],['updated_at',revision]])
 assert.deepEqual([write.name,write.country_code,write.enterprise_number,write.vat_number,write.iban],[
  fields.name,'BE',enterprise,'BE'+enterprise,'BE12345678901234',
 ])
 assert.deepEqual(f.refresh,['/portals/administration/modules/settings','/admin/management/finance/billing'])
})

test('Original billing approval never carries an earlier decision over to the organisation’s next revision',async()=>{
 const freshRevision='2030-06-01T12:34:56.123457+00:00'
 const freshProfile={...profile,updated_at:freshRevision,name:'Updated fixture organisation'}
 const office='/portals/administration/modules/settings',admin='/admin/management/finance/billing'
 for(const [form,options,receipt,expect,attempts] of [
  [{}, {read:()=>({data:freshProfile,error:null})},null,'redirect',0],
  [{}, {},[], 'unknown',1],
  [{version:freshRevision},{read:()=>({data:freshProfile,error:null})},[{singleton:true}],'saved',1],
  [{version:freshRevision},{read:()=>({data:freshProfile,error:null}),error:{code:'23505'}},[{singleton:true}],'redirect',1],
  [{version:freshRevision},{read:()=>({data:freshProfile,error:null}),error:{code:'temporary outage'}},[{singleton:true}],'unknown',1],
  [{version:freshRevision},{read:()=>({data:{...freshProfile,peppol_endpoint:null},error:null})},[], 'redirect',0],
 ]){
  const desk=fixture(receipt,options)
  const pending=desk.run(approve,{admin_finance_workspace:'admin',...form})
  if(expect==='saved')await pending
  else if(expect==='redirect')await assert.rejects(pending,{message:'REDIRECT:'+admin+'?billing=error'})
  else await assert.rejects(pending,{cause:'platform_operation_unknown'})
  assert.equal(desk.writes.length,attempts)
  assert.deepEqual(desk.refresh,expect==='saved'?[office,admin]:[])
  if(attempts){
   assert.deepEqual(desk.writes[0].filters,[['singleton',true],['updated_at',form.version??revision]])
   assert.equal(desk.writes[0].write.approved_by,actor)
   assert.ok(Number.isFinite(Date.parse(desk.writes[0].write.approved_at)))
  }
 }
 for(const action of [save,approve]){
  for(const [access,workspace,destination] of [
   [{ok:false},'office',office+'?billing=error'],
   [{ok:false},'admin','/unauthorized'],
  ]){
   const desk=fixture(null)
   desk.access=access
   await assert.rejects(desk.run(action,{admin_finance_workspace:workspace}),{message:'REDIRECT:'+destination})
   assert.deepEqual(desk.writes,[])
   assert.deepEqual(desk.transport,[])
   assert.deepEqual(desk.refresh,[])
  }
 }
})
