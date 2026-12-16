import test from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {build} from 'esbuild'

const party='71000000-0000-4000-8000-000000000022'
const other='71000000-0000-4000-8000-000000000023'
const admin='/admin/management/finance'
const office='/portals/administration/finance'
const mocks={
 'server-only':'',
 'next/navigation':"export function redirect(location){throw Object.assign(Error('fixture redirect'),{location})}",
 'next/cache':"export const revalidatePath=()=>{}",
 '@/lib/actions/auth':"export const getCurrentUser=async()=>({approved:true,realIsAdmin:true,role:'admin',isAdmin:true})",
 '@/lib/portal-access-server':"export async function currentPortalAssignments(){throw Error('fixture: unexpected role lookup')}",
 '@/lib/supabase/crew-server':"export const createClient=async()=>globalThis.__financeContactFixture",
}
async function actions(){
 const {outputFiles}=await build({
  stdin:{contents:"export {createCounterparty,updateCounterparty,createPaymentReminder,editPaymentReminderDraft,updatePaymentReminder} from './lib/migration/generated/app___app___portals__administration__finance__page.ts'",resolveDir:process.cwd()},
  platform:'node',bundle:true,format:'cjs',write:false,packages:'external',
  plugins:[{name:'finance-contact-stubs',setup(b){
   b.onResolve({filter:/.*/},p=>{
    if(Object.hasOwn(mocks,p.path))return {path:p.path,namespace:'finance-stub'}
    if(p.path.startsWith('@/'))return b.resolve(resolve(process.cwd(),p.path.slice(2)),{kind:p.kind,resolveDir:process.cwd()})
   })
   b.onLoad({filter:/.*/,namespace:'finance-stub'},p=>({contents:mocks[p.path]}))
  }}],
 })
 const mod={exports:{}}
 new Function('module','exports','require',outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
 return mod.exports
}
test('Both original Finance workspaces confirm exact contact receipts before redirecting as saved',async()=>{
 const handlers=await actions()
 for(const operation of ['createCounterparty','updateCounterparty'])for(const [workspace,base] of [['admin',admin],['office',office]])
 for(const mode of ['ok','unknown','wrong','rejected','transport']){
  let write,selected
  const filter=[],calls=[]
  const q={
   insert:(value)=>{calls.push('insert');write=value;return q},
   update:(value)=>{calls.push('update');write=value;return q},
   eq:(key,v)=>{filter.push([key,v]);return q},
   select:(fields)=>{selected=fields;return q},
   then:(ok,bad)=>Promise.resolve().then(()=>{
    if(mode==='transport')throw Error('fixture request interrupted')
    if(mode==='unknown')return {data:null,error:null}
    if(mode==='wrong')return {data:[{id:other}],error:null}
    if(mode==='rejected')return {data:null,error:{code:'23514'}}
    return {data:[{id:write.id??party}],error:null}
   }).then(ok,bad),
  }
  globalThis.__financeContactFixture={from(table){assert.equal(table,'admin_counterparties');return q}}
  const fd=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:workspace,counterparty_id:party,name:'Fictieve leverancier',kind:'supplier'}))fd.set(key,value)
  try{
   const expected=base+(mode==='ok'?'':mode==='rejected'?'?error=1':'?contactUnconfirmed=1')
   await assert.rejects(handlers[operation](fd),{location:expected})
   const create=operation==='createCounterparty'
   assert.deepEqual(calls,create?['insert']:['update'])
   if(create)assert.match(write.id,/^[a-f0-9-]{36}$/i)
   assert.deepEqual(filter,create?[]:[['id',party]])
   assert.equal(selected,'id')
  }finally{delete globalThis.__financeContactFixture}
 }
})


test('original reminder actions require the exact saved row and stay in the selected workspace',async()=>{
 const handlers=await actions(),email='fixture@example.invalid'
 const operations=[
  ['createPaymentReminder',{document_id:party,recipient_email:email,subject:'Synthetic reminder',body:'Fixture only'}],
  ['editPaymentReminderDraft',{reminder_id:other,expected_revision:'2',recipient_email:email,subject:'Synthetic reminder',body:'Fixture only'}],
  ['updatePaymentReminder',{reminder_id:other,expected_revision:'2',status:'cancelled'}],
 ]
 for(const [operation,fields] of operations)for(const [workspace,base] of [['admin',admin],['office',office]])
 for(const outcome of ['saved','unknown','wrong','rejected','transport']){
  const writes=[]
  const create=operation==='createPaymentReminder'
  globalThis.__financeContactFixture={
   auth:{getUser:async()=>({data:{user:{id:party}}})},
   from(table){
    let payload,selected
    const filters=[]
    const q={select:(name)=>{selected=name;return q},eq:(k,v)=>{filters.push([k,v]);return q},
     order:()=>q,limit:()=>q,in:()=>q,insert:(value)=>{payload=value;return q},
     update:(value)=>{payload=value;return q},
     maybeSingle:async()=>({data:{id:party,kind:'sales_invoice',status:'issued',due_date:'2020-01-01',gross_amount:'20.00'},error:null}),
     then:(ok,bad)=>Promise.resolve().then(()=>{
      if(!payload)return {data:[],count:0,error:null}
      assert.equal(table,'admin_payment_reminders')
      assert.equal(selected,'id')
      writes.push({payload,filters})
      if(outcome==='transport')throw Error('fixture connection lost')
      if(outcome==='unknown')return {data:null,error:null}
      if(outcome==='wrong')return {data:[{id:party}],error:null}
      if(outcome==='rejected')return {data:null,error:{code:'23514'}}
      return {data:[{id:create?payload.id:other}],error:null}
     }).then(ok,bad),
    }
    return q
   },
  }
  const fd=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:workspace,...fields}))fd.set(key,value)
  try{
   const expected=base+(outcome==='saved'?'':outcome==='rejected'?'?error=1':'?reminderUnconfirmed=1')
   await assert.rejects(handlers[operation](fd),{location:expected})
   assert.equal(writes.length,1)
   if(create)assert.equal(writes[0].payload.status,'draft')
   else assert.deepEqual(writes[0].filters,[['id',other],['status','draft'],['revision',2]])
  }finally{delete globalThis.__financeContactFixture}
 }
})
