import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {jsx,jsxs,Fragment} from 'react/jsx-runtime'
import {renderToStaticMarkup} from 'react-dom/server'
import {withRequestDeadline} from '../lib/request-deadline.ts'
import {readCompleteRowPages} from '../lib/complete-row-pages.ts'
import * as matching from '../lib/administration/inventory-receipt-matching.ts'
import * as remaining from '../lib/administration/inventory-receipt-remaining.ts'

const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0')
const invoice={id:id(1),event_id:id(2),document_number:'Fixture INV-01'}
const line={id:id(3),document_id:invoice.id,description:'Fixture water',quantity:4}
const item={id:id(4),event_id:invoice.event_id,name:'Fixture water'}

function compile(file){
 const source=readFileSync(new URL('../components/administration/'+file+'.tsx',import.meta.url),'utf8')
 return ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText
}
const compiled={single:compile('inventory-receipts'),bulk:compile('inventory-bulk-receipts')}
const ok=data=>({data,error:null,count:data.length})
function render(kind,fixture={},locale='nl'){
 const calls=[]
 const modules={
  'react/jsx-runtime':{jsx,jsxs,Fragment},
  'node:crypto':{randomUUID:()=>id(9)},
  '@/lib/administration/access':{administrationAccess:async()=>({ok:true,user:{realIsAdmin:true,isOwner:false},db:{
   from(table){
    const state={table};calls.push(state)
    return {
     select(value){state.select=value;return this},eq(){return this},in(){return this},
     not(){return this},order(){return this},limit(){return this},range(from,to){state.range=[from,to];return this},
     retry(value){state.retry=value;return this},
     abortSignal(signal){
      state.signal=signal
      if(Object.hasOwn(fixture,table))return Promise.resolve(fixture[table])
      const rows={admin_financial_documents:[invoice],admin_financial_lines:[line],inventory_items:[item],admin_inventory_receipts:[]}[table]
      assert.ok(rows)
      return Promise.resolve(ok(rows))
     },
    }
   },
   rpc(){assert.fail('read-only view may not write')},
  }})},
  '@/lib/request-deadline':{withRequestDeadline},
  '@/lib/complete-row-pages':{readCompleteRowPages},
  '@/lib/administration/inventory-receipt-matching':matching,
  '@/lib/administration/inventory-receipt-remaining':remaining,
  '@/components/administration/inventory-bulk-receipt-form':{InventoryBulkReceiptForm:()=>jsx('button',{children:'Bulk fixture action'})},
  '@/components/administration/inventory-purchase-receipt-form':{InventoryPurchaseReceiptForm:()=>jsx('button',{children:'Single fixture action'})},
  '@/components/administration/inventory-receipt-focus':{InventoryReceiptFocus:()=>null},
 }
 const exports={}
 runInNewContext(compiled[kind],{exports,require:name=>modules[name]??{}})
 return {calls,result:exports.default({locale}).then(renderToStaticMarkup)}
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
