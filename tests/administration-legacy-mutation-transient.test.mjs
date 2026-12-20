import {inventoryPurchaseFields} from '../lib/administration/inventory-purchase-input.ts'
import {administrationDraftFields} from '../lib/administration/event-draft-input.ts'
import {registerHooks} from 'node:module'
import {confirmInventoryPurchase} from '../lib/administration/inventory-purchase-receipt.ts'
import {confirmPlatformInsert,confirmPlatformRow} from '../lib/administration/platform-operation-receipts.ts'
import {confirmedDraftReturn} from '../lib/administration/event-draft-receipt.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {administrationDraftLocation} from '../lib/administration/event-draft-location.ts'
import {administrationDraftReturnPath} from '../lib/administration/event-draft-return.ts'

const uuid='00000000-0000-4000-8000-000000000001'
const profile={id:uuid,approved:true,account_blocked:false,isOwner:false,realIsAdmin:false}
const grant={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
const modulePath='app/(app)/portals/administration/modules/[slug]/page.tsx'
const receiptPath='components/administration/inventory-receipts.tsx'
const queuePath='components/administration/operational-work-queue.tsx'
function extract(path,name,{status=503,admin=false,inventoryReceipt={data:true,error:null}}={}){
 const effects=[]
 const user={...profile,realIsAdmin:admin}
 const db={
  rpc:(id,input)=>{
   if(id==='upt_my_portal_assignments'){
    return status===503?{error:{code:'PGRST000'}}:{data:status===403?[]:[grant],error:null}
   }
   effects.push(['rpc',id,JSON.parse(JSON.stringify(input))]);
   if(id==='upt_receive_invoice_inventory')return {retry(value){
    assert.equal(value,false)
    return {abortSignal:async signal=>{assert.equal(signal.aborted,false);return inventoryReceipt}}
   }}
   return {data:['upt_administration_save_event_draft','upt_administration_save_located_event_draft'].includes(id)?uuid:null,error:null}
  },
  from:table=>({insert:row=>{
   effects.push(['insert',table,row.kind])
   const q={select:()=>q,retry:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:{id:row.id},error:null})}
   return q
  }}),
 }
 const exports={}
 const bindings={
  '@/lib/actions/auth':{getCurrentUser:async()=>user},
  '@/lib/supabase/crew-server':{createClient:async()=>db},
  '@/lib/portal-access':{canOpenPortal:(_portal,rows)=>rows.some(row=>row===grant)},
  '@/lib/administration/inventory-purchase-receipt':{confirmInventoryPurchase},
  '@/lib/administration/inventory-purchase-input':{inventoryPurchaseFields},
  '@/lib/administration/access':{administrationAccess:async()=>status===200?{ok:true,db,user}:{ok:false,status}},
  '@/lib/administration/event-draft-location':{administrationDraftLocation},
  '@/lib/administration/event-draft-input':{administrationDraftFields},
  '@/lib/administration/event-draft-return':{administrationDraftReturnPath},
  '@/lib/administration/event-draft-receipt':{confirmedDraftReturn},
  '@/lib/administration/platform-operation-receipts':{confirmPlatformInsert,confirmPlatformRow},
  '@/lib/administration/deadline':{administrationDeadline:()=>null},
  '@/lib/actions/uptilldawn':{markAllNotificationsRead:async()=>effects.push(['bulk'])},
  'next/cache':{revalidatePath:path=>effects.push(['revalidate',path])},
  'next/navigation':{redirect:path=>{throw Error('REDIRECT:'+path)}},
 }
 const source=readFileSync(path,'utf8')+'\nexport { '+name+' }\n'
 const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText
 runInNewContext(js,{exports,require:id=>bindings[id]??{},FormData})
 return {run:exports[name],effects}
}
const form=fields=>{
 const result=new FormData()
 for(const [key,value] of Object.entries(fields))result.set(key,value)
 return result
}
const cases=[
 [modulePath,'saveAdministrationEventDraft',{name:'Private draft',start_at:'2026-12-05T10:00:00Z',end_at:'2026-12-05T11:00:00Z'}],
 [modulePath,'markAdministrationNotificationRead',{notification_id:uuid}],
 [modulePath,'markAllAdministrationNotificationsRead',{}],
 [receiptPath,'receive',{line:uuid,item:uuid,request:uuid,quantity:'2'}],
 [queuePath,'saveCase',{kind:'logistics',title:'Private case'}],
]
for(const [path,name,input] of cases){
 test(name+' distinguishes transient authorization from denial, without writes or navigation on transient failure',async()=>{
  for(const [status,message] of [[503,'Administration access temporarily unavailable'],[403,'REDIRECT:/portals']]){
   const {run,effects}=extract(path,name,{status})
   await assert.rejects(run(form(input)),{message})
   assert.deepEqual(effects,[])
  }
 })
}
test('inventory receipt still requires a real Admin and keeps the original bounded signed RPC',async()=>{
 const denied=extract(receiptPath,'receive',{status:200})
 await assert.rejects(denied.run(form(cases[3][2])),{message:'REDIRECT:/portals'})
 assert.deepEqual(denied.effects,[])
 const allowed=extract(receiptPath,'receive',{status:200,admin:true})
 await assert.rejects(allowed.run(form({...cases[3][2],quantity:'100001'})),{message:'Invalid receipt'})
 assert.deepEqual(allowed.effects,[])
 await allowed.run(form(cases[3][2]))
 assert.deepEqual(allowed.effects,[['rpc','upt_receive_invoice_inventory',{p_request:uuid,p_line:uuid,p_item:uuid,p_quantity:2}],['revalidate','/portals/administration/modules/inventory'],['revalidate','/admin/management/inventory']])
})
test('authorized event draft and operations case still write only via existing scoped paths',async()=>{
 const draft=extract(modulePath,'saveAdministrationEventDraft',{status:200})
 await assert.rejects(draft.run(form(cases[0][2])),{message:'REDIRECT:/portals/administration/modules/events?draft='+uuid})
 assert.equal(draft.effects.filter(x=>x[0]==='rpc').length,1)
 assert.equal(draft.effects[0][1],'upt_administration_save_event_draft')
 const queue=extract(queuePath,'saveCase',{status:200})
 await assert.rejects(queue.run(form({kind:'logistics',id:uuid,action:'approved'})),{message:'Admin required'})
 assert.deepEqual(queue.effects,[])
 await queue.run(form(cases[4][2]))
 assert.deepEqual(queue.effects,[['insert','admin_operational_obligations','logistics'],['revalidate','/portals/administration/modules/logistics'],['revalidate','/admin/management/logistics']])
})
test('authorized Office notification buttons keep single-record and bulk effects distinct',async()=>{
 const one=extract(modulePath,'markAdministrationNotificationRead',{status:200})
 await one.run(form({notification_id:'bad'}))
 assert.deepEqual(one.effects,[])
 await one.run(form({notification_id:uuid}))
 assert.deepEqual(one.effects,[
  ['rpc','upt_mark_notification_read',{p_notification:uuid}],
  ['revalidate','/portals/administration/modules/notifications'],['revalidate','/notifications'],
 ])
 const all=extract(modulePath,'markAllAdministrationNotificationsRead',{status:200})
 await all.run(form({}))
 assert.deepEqual(all.effects,[
  ['bulk'],['revalidate','/portals/administration/modules/notifications'],['revalidate','/notifications'],
 ])
})


test('Next Administration sends the exact verified location while keeping the draft inside Office',async()=>{
 const {run,effects}=extract(modulePath,'saveAdministrationEventDraft',{status:200})
 const input={...cases[0][2],event_id:uuid,venue:'Hall',address:'Test Street 10',latitude:'0',longitude:'4.5'}
 await assert.rejects(run(form({...input,longitude:''})),{message:'Invalid event draft location'})
 assert.deepEqual(effects,[])
 await assert.rejects(run(form(input)),{message:'REDIRECT:/portals/administration/modules/events?draft='+uuid})
 assert.deepEqual(effects[0],['rpc','upt_administration_save_located_event_draft',{
  p_event_id:uuid,p_name:'Private draft',p_start_at:'2026-12-05T10:00:00.000Z',p_end_at:'2026-12-05T11:00:00.000Z',
  p_venue:'Hall',p_address:'Test Street 10',p_latitude:0,p_longitude:4.5,
 }])
})

test('inventory receipt does not refresh on an unconfirmed database response',async()=>{
 for(const data of [null,'true',[true],{}]){
  const {run,effects}=extract(receiptPath,'receive',{status:200,admin:true,inventoryReceipt:{data,error:null}})
  await assert.rejects(run(form(cases[3][2])),{cause:"platform_operation_unknown"})
  assert.deepEqual(effects,[['rpc','upt_receive_invoice_inventory',{p_request:uuid,p_line:uuid,p_item:uuid,p_quantity:2}]])
 }
})

const generatedInventory=new URL('../lib/migration/generated/components__administration__inventory-receipts.ts',import.meta.url).href
const inventoryModules={
 'server-only':'',
 'next/cache':'export function revalidatePath(path){globalThis.inventoryGeneratedEffects.push(path)}',
 'next/navigation':"export function redirect(path){throw Error('REDIRECT:'+path)}",
 '@/lib/administration/access':'export async function administrationAccess(){return globalThis.inventoryGeneratedAccess}',
}
const inventoryHook=registerHooks({resolve(id,context,next){
 if(context.parentURL===generatedInventory&&Object.hasOwn(inventoryModules,id))
  return {url:'data:text/javascript,'+encodeURIComponent(inventoryModules[id]),shortCircuit:true}
 if(context.parentURL===generatedInventory&&['@/lib/administration/inventory-purchase-receipt','@/lib/administration/inventory-purchase-input'].includes(id))
  return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const generatedReceive=(await import(generatedInventory).finally(()=>inventoryHook.deregister())).receive
test('generated Administration route only refreshes a confirmed, signed purchase intake',async()=>{
 const effects=[]
 globalThis.inventoryGeneratedEffects=effects
 try{
  for(const [access,message] of [[{ok:false,status:503},'Administration access temporarily unavailable'],
    [{ok:false,status:403},'REDIRECT:/portals'],[{ok:true,user:profile},'REDIRECT:/portals']]){
   globalThis.inventoryGeneratedAccess=access
   await assert.rejects(generatedReceive(form(cases[3][2])),{message})
  }
  let outcome={data:null,error:null}
  const db={rpc(name,input){
   effects.push(name)
   assert.deepEqual(input,{p_request:uuid,p_line:uuid,p_item:uuid,p_quantity:2})
   return {retry(retry){assert.equal(retry,false);return {abortSignal:async()=>outcome}}}
  }}
  globalThis.inventoryGeneratedAccess={ok:true,db,user:{...profile,realIsAdmin:true}}
  await assert.rejects(generatedReceive(form({...cases[3][2],quantity:'2.5'})),{message:'Invalid receipt'})
  assert.deepEqual(effects,[])
  await assert.rejects(generatedReceive(form(cases[3][2])),{cause:'platform_operation_unknown'})
  assert.deepEqual(effects,['upt_receive_invoice_inventory'])
  for(const data of [true,false]){
   effects.length=0
   outcome={data,error:null}
   await generatedReceive(form(cases[3][2]))
   assert.deepEqual(effects,['upt_receive_invoice_inventory','/portals/administration/modules/inventory','/admin/management/inventory'])
  }
 }finally{
  delete globalThis.inventoryGeneratedAccess
  delete globalThis.inventoryGeneratedEffects
 }
})

test('original inventory intake validates one exact whole quantity and only posts a corrected draft',async()=>{
 const {run,effects}=extract(receiptPath,'receive',{status:200,admin:true})
 const valid={request:uuid,item:uuid,line:uuid,quantity:'2'}
 for(const quantity of ['1e2','0x10','2.0','0','100001','']){
  await assert.rejects(run(form({...valid,quantity})),/Invalid receipt/)
 }
 const duplicate=form(valid)
 duplicate.append('item',uuid)
 await assert.rejects(run(duplicate),/Invalid inventory form value/)
 assert.deepEqual(effects,[])
 await run(form(valid))
 assert.deepEqual(effects.filter(effect=>effect[0]==='rpc'),[
  ['rpc','upt_receive_invoice_inventory',{p_request:uuid,p_line:uuid,p_item:uuid,p_quantity:2}],
 ])
})
