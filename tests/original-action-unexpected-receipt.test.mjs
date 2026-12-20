import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

// The real receipt readers own expected database rejections and timeouts.
// A programming/adapter exception after a write must reach the app's error
// boundary, not become a claimed save, reload, redirect, or a duplicate write.
const context='globalThis.unexpectedReceiptFixture'
const signal='new AbortController().signal'
const bad=(name,call)=>'(async(...args)=>{await '+call+';'+context+'.raise('+JSON.stringify(name)+')})'
const imports={
 '@/lib/administration/platform-operation-receipts':[
  'export class PlatformOperationFailure extends Error{}',
  'export const platformOperationReceipt='+bad('report','args[2]('+signal+')'),
  'export const platformTemplateSections=()=>[]',
  'export const knowledgeArticleEvent=async()=>null',
  'export const confirmPlatformInsert='+bad('pay-rate','args[0]("10000000-0000-4000-8000-000000000003",'+signal+')'),
  'export const confirmPlatformRow='+'async()=>{throw Error("unexpected row update")}',
 ].join(';'),
 '@/lib/qr-resource-registration':'export class QrRegistrationFailure extends Error{};export const registerOperationalQr='+bad('qr','args[2]({p_route:"/inventory"},'+signal+')'),
 '@/lib/crew/responsible-assignment-result':'export class ResponsibleAssignmentFailure extends Error{};export const confirmResponsibleAssignment='+bad('assignment','args[0]('+signal+')'),
 '@/lib/crew/checklist-completion-result':'export class ChecklistCompletionFailure extends Error{};export const confirmChecklistCompletion='+bad('checklist','args[0].write('+signal+')')+';export const uploadChecklistEvidence='+'async()=>{throw Error("unexpected evidence upload")}',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async saved=>'+context+'.effects.push(saved)',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected lookup")}',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("no real provider")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=path=>'+context+'.effects.push(path)',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,s,next){
 if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {generateEventReport,savePayRate,createQrResource}=await import('../lib/actions/platform.ts')
const {assignResponsible,completeOperationalChecklistItem}=await import('../lib/actions/uptilldawn.ts')
hook.deregister()

const actor='10000000-0000-4000-8000-000000000001',record='10000000-0000-4000-8000-000000000002'
const data={event_id:record,user_id:actor,workplace_id:record,item_id:record,hourly_rate:'20.00',effective_from:'2032-02-29'}
for(const [operation,name] of [[generateEventReport,'report'],[savePayRate,'pay-rate'],[createQrResource,'qr'],
 [assignResponsible,'assignment'],[completeOperationalChecklistItem,'checklist']]){
 test('unexpected '+name+' receipt failure is surfaced without redirect, replay, or refresh',async t=>{
  const fault=new Error('unexpected adapter failure'),calls=[],effects=[],writes=[]
  const receipt={retry(flag){assert.equal(flag,false);return this},abortSignal(received){
   assert.equal(received.aborted,false)
   return this
  },select(){return this},async maybeSingle(){return {data:null,error:null}}}
  globalThis.unexpectedReceiptFixture={effects,raise(id){calls.push(id);throw fault},db:{
   auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
   rpc(name){
    if(name==='upt_current_profile')return {data:[{approved:true,role:'staff'}],error:null}
    if(name==='upt_current_effective_role')return {data:'staff',error:null}
    if(['upt_is_approved','upt_is_admin'].includes(name))return {retry(flag){
     assert.equal(flag,false);return this
    },async abortSignal(){return {data:true,error:null}}}
    writes.push(name)
    return receipt
   },
   from(table){return {insert(){writes.push(table);return receipt}}},
  }}
  t.after(()=>delete globalThis.unexpectedReceiptFixture)
  const form=new FormData()
  for(const [key,value]of Object.entries(data))form.set(key,value)
  await assert.rejects(operation(form),error=>error===fault)
  assert.deepEqual(calls,[name])
  assert.deepEqual(writes,[{report:'upt_generate_event_report','pay-rate':'staff_pay_rates',
   qr:'upt_create_qr_resource',assignment:'upt_admin_set_responsible_assignment',
   checklist:'upt_set_operational_checklist_item'}[name]])
  assert.deepEqual(effects,[])
 })
}
