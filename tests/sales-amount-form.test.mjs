import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const subject=new URL('../lib/actions/sales.ts',import.meta.url).href
const bridge='globalThis.__fixtureSalesAmounts'
const hook=registerHooks({resolve(specifier,context,next){
 if(context.parentURL===subject){
  if(specifier==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export const createClient=async()=>'+bridge+'.db',shortCircuit:true}
  if(specifier==='@/lib/save-success')return {url:'data:text/javascript,export const revalidatePath=async path=>'+bridge+'.paths.push(path)',shortCircuit:true}
  if(specifier==='@/lib/sales/euro-amount')return next(new URL('../sales/euro-amount.ts',subject).href,context)
 }
 return next(specifier,context)
}})
const {configureSaleItem,setOpeningCash,refundSale}=await import(subject).finally(()=>hook.deregister())

const actor='10000000-0000-4000-8000-000000000001'
const event='10000000-0000-4000-8000-000000000002'
const work='10000000-0000-4000-8000-000000000003'
const item='10000000-0000-4000-8000-000000000004'
const form=values=>{const f=new FormData();for(const [key,value]of Object.entries(values))f.set(key,value);return f}
const opening={event_id:event,workplace_id:work}
const enabled={item_id:item,enabled:'on',sale_category:'merch'}

function fixture(t,opts={}){
 const calls=[],paths=[]
 globalThis.__fixtureSalesAmounts={paths,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:opts.sessionError??null})},
  rpc:async(name,args)=>{
   if(name==='upt_is_approved')return opts.approval??{data:true,error:null}
   if(name==='upt_is_admin')return opts.admin??{data:true,error:null}
   calls.push([name,args]);return {data:null,error:opts.writeError??null}
  },
 }}
 t.after(()=>delete globalThis.__fixtureSalesAmounts)
 return {calls,paths}
}

test('blank sale price and opening cash must not silently save zero',async t=>{
 const {calls,paths}=fixture(t)
 for(const value of [undefined,'','   ']){
  const fields=(common,key)=>form(value===undefined?common:{...common,[key]:value})
  await assert.rejects(configureSaleItem(fields(enabled,'price')),/geldig bedrag/)
  await assert.rejects(setOpeningCash(fields(opening,'opening_cash')),/geldig bedrag/)
 }
 assert.deepEqual(calls,[])
 assert.deepEqual(paths,[])
})
test('unambiguous amounts keep exact cents and explicit zero remains valid',async t=>{
 const {calls}=fixture(t)
 for(const [text,expected]of [['0',0],['0,00',0],[' 10,05 ',1005],['.5',50],['12.',1200],['100000.00',10000000]]){
  await setOpeningCash(form({...opening,opening_cash:text}))
  assert.deepEqual(calls.at(-1),['upt_sales_set_opening_cash',{p_event:event,p_workplace:work,p_opening_cash_cents:expected}])
 }
 await configureSaleItem(form({item_id:item}))
 assert.deepEqual(calls.at(-1),['upt_sales_configure_item',{p_item:item,p_enabled:false,p_category:undefined,p_price_cents:undefined}])
})
test('non-decimal money and fractions of one cent do not issue commands',async t=>{
 const {calls}=fixture(t)
 for(const value of ['0x10','1e3','1.005','-0.01','100000.01','0,0.0','€15.00',new Blob(['15'])]){
  await assert.rejects(configureSaleItem(form({...enabled,price:value})),/geldig bedrag/)
 }
 assert.deepEqual(calls,[])
})

for(const [label,opts,message] of [
 ['a failed session read',{sessionError:{message:'unavailable'}},/Aanmelden/],
 ['a failed approval check',{approval:{data:true,error:{message:'unavailable'}}},/Geen toegang/],
 ['an unconfirmed administrator result',{admin:{data:'true',error:null}},/Geen toegang/],
])test('sales actions send no write after '+label,async t=>{
 const {calls,paths}=fixture(t,opts)
 await assert.rejects(configureSaleItem(form({...enabled,price:'1.00'})),message)
 await assert.rejects(setOpeningCash(form({...opening,opening_cash:'5.00'})),message)
 await assert.rejects(refundSale(form({sale_id:item,quantity:'1'})),message)
 assert.deepEqual(calls,[])
 assert.deepEqual(paths,[])
})

test('a confirmed legacy refund passes the requested count and refreshes the affected views once',async t=>{
 const {calls,paths}=fixture(t)
 await refundSale(form({sale_id:item,quantity:'2',notes:' Correctie fixture '}))
 assert.deepEqual(calls,[['upt_sales_refund',{p_sale:item,p_quantity:2,p_notes:'Correctie fixture'}]])
 assert.deepEqual(paths,['/sales','/inventory','/admin/platform'])
})

test('a refused refund is never refreshed as saved or sent again',async t=>{
 const {calls,paths}=fixture(t,{writeError:{message:'Fixture refund refused'}})
 await assert.rejects(refundSale(form({sale_id:item,quantity:'2',notes:' Testreden '})),/Fixture refund refused/)
 assert.deepEqual(calls,[['upt_sales_refund',{p_sale:item,p_quantity:2,p_notes:'Testreden'}]])
 assert.deepEqual(paths,[])
})
