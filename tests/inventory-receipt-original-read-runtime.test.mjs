import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0')
const invoice={id:id(1),event_id:id(2),document_number:'Fixture INV-01'}
const line={id:id(3),document_id:invoice.id,description:'Fixture water',quantity:4}
const item={id:id(4),event_id:invoice.event_id,name:'Fixture water'}

const slot=Symbol.for('upt.stock.receipt.read.fixture')
const state='globalThis[Symbol.for("upt.stock.receipt.read.fixture")]'
const fixtures={
 'node:crypto':'export const randomUUID=()=>"' + id(9) + '"',
 'next/navigation':'export const redirect=target=>{throw Error("redirect:"+target)}',
 'next/cache':'export const revalidatePath=path=>'+state+'.invalidations.push(path)',
 '@/lib/administration/access':'export const administrationAccess=async()=>'+state,
 '@/components/administration/inventory-bulk-receipt-form':`import {jsx} from ${JSON.stringify(import.meta.resolve('react/jsx-runtime'))};
  export const InventoryBulkReceiptForm=({proposals})=>jsx('button',{'data-bulk-quantities':proposals.map(row=>row.quantity).join(','),children:'Bulk fixture action'})`,
 '@/components/administration/inventory-purchase-receipt-form':`import {jsx} from ${JSON.stringify(import.meta.resolve('react/jsx-runtime'))};
  export const InventoryPurchaseReceiptForm=({max,receiveAction})=>{${state}.actions.add(receiveAction);return jsx('button',{'data-max':max,children:'Single fixture action'})}`,
 '@/components/administration/inventory-receipt-focus':'export const InventoryReceiptFocus=()=>null',
}
const files=['inventory-receipts','inventory-bulk-receipts'].map(name=>new URL('../components/administration/'+name+'.tsx',import.meta.url))
const hooks=registerHooks({
 resolve(id,context,next){
  if(!files.some(file=>file.href===context.parentURL))return next(id,context)
  if(Object.hasOwn(fixtures,id))return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
  return next(id,context)
 },
 load(url,context,next){
  const file=files.find(file=>file.href===url)
  if(!file)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const [{default:Single},{default:Bulk}]=await Promise.all(files.map(file=>import(file.href))).finally(()=>hooks.deregister())

const ok=data=>({data,error:null,count:data.length})
function render(kind,fixture={},locale='nl'){
 const calls=[],actions=new Set(),invalidations=[]
 const access={ok:true,actions,invalidations,user:{realIsAdmin:fixture.admin!==false,isOwner:false},db:{
   from(table){
    const state={table};calls.push(state)
    return {
     select(value){state.select=value;return this},eq(){return this},in(column,values){state.match=[column,values];return this},
     not(){return this},order(column){state.order=column;return this},limit(){return this},range(from,to){state.range=[from,to];return this},
     retry(value){state.retry=value;return this},
     abortSignal(signal){
      state.signal=signal
      if(Object.hasOwn(fixture,table))return Promise.resolve(typeof fixture[table]==='function'?fixture[table](state):fixture[table])
      const rows={admin_financial_documents:[invoice],admin_financial_lines:[line],inventory_items:[item],admin_inventory_receipts:[]}[table]
      assert.ok(rows)
      return Promise.resolve(ok(rows))
     },
    }
   },
   rpc:fixture.rpc??(()=>assert.fail('read-only view may not write')),
 }}
 globalThis[slot]=access
 const view=kind==='single'?Single:Bulk
 return {calls,invalidations,result:view({locale}).then(renderToStaticMarkup).finally(()=>delete globalThis[slot]),
  async receive(form,settings=access){
   assert.equal(actions.size,1)
   globalThis[slot]=settings
   try{return await [...actions][0](form)}finally{delete globalThis[slot]}
  },
 }
}

test('receipt views let signed users read complete data without SDK retries in any language',async()=>{
 for(const locale of ['nl','fr','en','de'])for(const kind of ['single','bulk']){
  const view=render(kind,{},locale),html=await view.result
  assert.match(html,/Fixture INV-01/)
  assert.match(html,kind==='single'?/Single fixture action/:/Bulk fixture action/)
  assert.doesNotMatch(html,/role="alert"/)
  assert.deepEqual(view.calls.map(row=>row.table),['admin_financial_documents','admin_financial_lines','inventory_items','admin_inventory_receipts'])
  assert.ok(view.calls.every(row=>row.retry===false&&row.signal instanceof AbortSignal))
 }
})

test('incomplete or foreign bulk purchase lines stop before receipt history and retain a local retry',async()=>{
 for(const [fixture,expected] of [
  [{admin_financial_lines:{...ok([line]),count:2}},'admin_financial_lines'],
  [{admin_financial_lines:ok([{...line,document_id:id(99)}])},'admin_financial_lines'],
  [{inventory_items:ok([{...item,event_id:id(98)}])},'inventory_items'],
 ]){
  const view=render('bulk',fixture),html=await view.result
  assert.match(html,/role="alert"/)
  assert.match(html,/href=""/)
  assert.doesNotMatch(html,/Bulk fixture action/)
  assert.equal(view.calls.some(row=>row.table===expected),true)
  assert.equal(view.calls.some(row=>row.table==='admin_inventory_receipts'),false)
 }
})

const linePage=Array.from({length:500},(_,index)=>({...line,id:id(index+100),description:'Line page '+index}))
const lastLine={...line,id:id(900),description:'Last invoice line',quantity:7}
const readPaged=tail=>({range:[from]})=>from===0?{...ok(linePage),count:501}:tail

test('manual receipt view reads later invoice lines before offering complete receipt options',async()=>{
 const view=render('single',{admin_financial_lines:readPaged({...ok([lastLine]),count:501}),
  admin_inventory_receipts:({range:[from]})=>{assert.equal(from,0);return ok([])}})
 const html=await view.result
 assert.match(html,/Last invoice line · 7/)
 assert.match(html,/data-max="7">Single fixture action/)
 assert.equal([...html.matchAll(/Single fixture action/g)].length,501)
 const queries=view.calls.filter(call=>call.table==='admin_financial_lines')
 assert.deepEqual(queries.map(call=>call.range),[[0,499],[500,999]])
 assert.equal(queries[0].signal,queries[1].signal)
 assert.deepEqual(view.calls.filter(call=>call.table==='admin_inventory_receipts').map(call=>call.range),Array(6).fill([0,499]))
})

for(const [name,tail] of [
 ['failed', {data:null,error:{message:'unavailable'},count:null}],
 ['truncated',{...ok([]),count:501}],
 ['changed count',{...ok([lastLine]),count:502}],
 ['repeated',{...ok([linePage[0]]),count:501}],
 ['foreign document',{...ok([{...lastLine,document_id:id(99)}]),count:501}],
 ['missing description',{...ok([{...lastLine,description:null}]),count:501}],
]){
 test('manual receipt offers same-page retry after '+name+' invoice tail',async()=>{
  const view=render('single',{admin_financial_lines:readPaged(tail)},'en')
  const html=await view.result
  assert.match(html,/Unable to load purchase records/)
  assert.match(html,/href=""/)
  assert.doesNotMatch(html,/Fixture INV-01|Single fixture action/)
  assert.equal(view.calls.some(row=>row.table==='admin_inventory_receipts'),false)
 })
}

for(const [name,quantity,received,expected] of [
 ['needs more',4,1,/data-max="3">Single fixture action/],
 ['fully received',4,4,/Fully received/],
 ['fractional remainder',1.25,1,/No whole unit remains to receive/],
 ['over-receipt',4,5,/Unable to verify receipts/],
 ['unavailable',4,null,/Unable to verify receipts/],
]){
 test('manual receiving renders '+name+' history safely',async()=>{
  const view=render('single',{admin_financial_lines:ok([{...line,quantity}]),
   admin_inventory_receipts:received===null?{data:null,error:{message:'unavailable'},count:null}:ok([{request_id:id(19),line_id:line.id,quantity:received}])},'en')
  const html=await view.result
  assert.match(html,expected)
  assert.equal(/Single fixture action/.test(html),name==='needs more')
  assert.match(html,/Fixture INV-01/)
 })
}

test('manual receipt distinguishes acknowledged empty inventory, no purchases and read-only access',async()=>{
 const noPurchases=render('single',{admin_financial_documents:ok([])},'en')
 assert.match(await noPurchases.result,/No approved purchases linked to an event/)
 assert.deepEqual(noPurchases.calls.map(row=>row.table),['admin_financial_documents'])

 const noEquipment=render('single',{inventory_items:ok([])},'en')
 const noEquipmentHtml=await noEquipment.result
 assert.match(noEquipmentHtml,/Create equipment for this event first/)
 assert.doesNotMatch(noEquipmentHtml,/Single fixture action/)

 const readOnly=render('single',{admin:false},'en')
 const readOnlyHtml=await readOnly.result
 assert.match(readOnlyHtml,/Fixture INV-01/)
 assert.match(readOnlyHtml,/Fixture water · 4/)
 assert.doesNotMatch(readOnlyHtml,/Single fixture action/)
 assert.equal(readOnly.calls.some(row=>row.table==='admin_inventory_receipts'),false)
})

test('the Original manual form refreshes two inventory views only for a confirmed stock receipt',async()=>{
 const stockCalls=[]
 let stock={data:true,error:null}
 const view=render('single',{rpc(name,args){
  assert.equal(name,'upt_receive_invoice_inventory')
  stockCalls.push(args)
  return {retry(retry){
   assert.equal(retry,false)
   return {abortSignal:async signal=>{assert.equal(signal.aborted,false);return stock}}
  }}
 }})
 assert.match(await view.result,/Single fixture action/)
 const form=new FormData()
 for(const [name,value] of Object.entries({request:id(9),line:line.id,item:item.id,quantity:'2'}))form.set(name,value)
 await assert.rejects(view.receive(form,{ok:false,status:503}),/temporarily unavailable/)
 await assert.rejects(view.receive(form,{ok:false,status:403}),/redirect:\/portals/)
 form.set('quantity','2e0')
 await assert.rejects(view.receive(form),/Invalid receipt/)
 assert.deepEqual(stockCalls,[])
 form.set('quantity','2')
 stock={data:null,error:null}
 await assert.rejects(view.receive(form),{cause:'platform_operation_unknown'})
 assert.deepEqual(view.invalidations,[])
 stock={data:false,error:null}
 await view.receive(form)
 assert.deepEqual(view.invalidations,['/portals/administration/modules/inventory','/admin/management/inventory'])
 assert.deepEqual(stockCalls,Array(2).fill({p_request:id(9),p_line:line.id,p_item:item.id,p_quantity:2}))
})

test('bulk purchases include later invoice lines and every confirmed receipt page before suggesting remaining units',async()=>{
 const target={...line,id:lastLine.id,quantity:503}
 const olderReceipts=Array.from({length:500},(_,index)=>({request_id:id(2000+index),line_id:target.id,quantity:1}))
 const remainder={request_id:id(2600),line_id:target.id,quantity:2}
 const history=({match:[key,ids],range:[from]})=>{
  assert.equal(key,'line_id')
  assert.ok(ids.length<=100)
  if(!ids.includes(target.id))return ok([])
  return from===0?{...ok(olderReceipts),count:501}:{...ok([remainder]),count:501}
 }
 for(const locale of ['nl','fr','en','de']){
  const view=render('bulk',{admin_financial_lines:readPaged({...ok([target]),count:501}),
   admin_inventory_receipts:history},locale)
  const html=await view.result
  assert.match(html,/Fixture INV-01/)
  assert.match(html,/data-bulk-quantities="1">Bulk fixture action/)
  assert.doesNotMatch(html,/role="alert"/)
  const lines=view.calls.filter(call=>call.table==='admin_financial_lines')
  assert.deepEqual(lines.map(call=>[call.order,call.range]),[['id',[0,499]],['id',[500,999]]])
  const receiptCalls=view.calls.filter(call=>call.table==='admin_inventory_receipts')
  assert.equal(receiptCalls.length,7)
  assert.deepEqual(receiptCalls.at(-1).range,[500,999])
  assert.ok(receiptCalls.every(call=>call.order==='request_id'&&call.signal===lines[0].signal&&call.retry===false))
 }
 const full=render('bulk',{admin_financial_lines:readPaged({...ok([target]),count:501}),
  admin_inventory_receipts:call=>call.range[0]===500?{...ok([{...remainder,quantity:3}]),count:501}:history(call)},'en')
 assert.doesNotMatch(await full.result,/Bulk fixture action/)
 const incomplete=render('bulk',{admin_financial_lines:readPaged({...ok([target]),count:501}),
  admin_inventory_receipts:call=>call.range[0]===500?{...ok([]),count:501}:history(call)},'en')
 const warning=await incomplete.result
 assert.match(warning,/role="alert"/)
 assert.match(warning,/href=""/)
 assert.doesNotMatch(warning,/Bulk fixture action/)
})

test('bulk purchase suggestions never imply older invoices were checked when reaching the display limit',async()=>{
 const recent=Array.from({length:100},(_,index)=>({...invoice,id:id(3000+index),document_number:'Recent '+index}))
 const messages={
  nl:/Oudere facturen zijn niet meegenomen/,
  fr:/Les factures plus anciennes ne sont pas incluses/,
  en:/Older invoices are not included/,
  de:/Ältere Rechnungen sind nicht enthalten/,
 }
 for(const [locale,notice] of Object.entries(messages)){
  const view=render('bulk',{admin_financial_documents:{...ok(recent),count:101},
   admin_financial_lines:ok([])},locale)
  const html=await view.result
  assert.match(html,notice)
  assert.doesNotMatch(html,/role="alert"|Bulk fixture action/)
  assert.equal(view.calls.some(row=>row.table==='admin_inventory_receipts'),false)
 }
})

test('purchase receipt screens withhold actions after incomplete or duplicated invoice reads',async()=>{
 for(const kind of ['bulk','single'])for(const docs of [
  {...ok([invoice]),count:null},
  {...ok([invoice]),count:2},
  ok([invoice,{...invoice}]),
 ]){
  const view=render(kind,{admin_financial_documents:docs},'en')
  const html=await view.result
  assert.match(html,kind==='bulk'?/Receipt history or inventory data is incomplete/:/Unable to load purchase records/)
  assert.doesNotMatch(html,/Bulk fixture action|Single fixture action/)
  assert.deepEqual(view.calls.map(row=>row.table),['admin_financial_documents'])
 }
})
