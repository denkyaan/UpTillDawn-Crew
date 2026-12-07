import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {inventoryBatchRowRequest} from '../lib/administration/inventory-batch-outcome.ts'

const id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`
test('Next inventory action inspects the exact prior batch instead of booking again',async()=>{
 const source=await build({entryPoints:['lib/actions/admin-inventory-batch.ts'],platform:'node',bundle:true,format:'cjs',write:false,
  plugins:[{name:'fixture',setup(b){
   b.onResolve({filter:/^(next\/cache|@\/lib\/administration\/access)$/},({path})=>({namespace:'fixture',path}))
   b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const administrationAccess=async()=>globalThis.__stock.access; export const revalidatePath=()=>{globalThis.__stock.refresh++}'}))
   b.onResolve({filter:/^@\//},args=>b.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
  }}],
 })
 const mod={exports:{}}
 new Function('module','exports','require',source.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
 const [request,document,actor,line,item]=[1,2,3,4,5].map(id)
 const row={line,item,quantity:7}
 const fields=(check=false)=>{
  const fd=new FormData()
  for(const [key,value]of Object.entries({request,document,rows:JSON.stringify([row]),...check?{intent:'check'}:{confirm:'yes'}}))fd.set(key,value)
  return fd
 }
 const actorState={id:actor,realIsAdmin:true,isOwner:false}
 let dbWrites=0,receipts=[],transportLost=true
 const db={
  async rpc(name,args){
   assert.equal(name,'upt_admin_receive_inventory_batch')
   assert.deepEqual(args,{p_request:request,p_document:document,p_rows:[row]})
   dbWrites++
   receipts=[{request_id:inventoryBatchRowRequest(request,line,item),line_id:line,item_id:item,quantity:7,received_by:actor}]
   if(transportLost){transportLost=false;throw Error('response lost')}
   return {data:1,error:null}
  },
  from(table){
   const lines=table==='admin_financial_lines'
   assert.equal(table,lines?'admin_financial_lines':'admin_inventory_receipts')
   const query={select(){return query},eq(key,value){assert.deepEqual([key,value],lines?['document_id',document]:['received_by',actor]);return query},
    in(key,value){assert.deepEqual([key,value],lines?['id',[line]]:['request_id',receipts.map(r=>r.request_id)]);return query},
    then(done){return done({data:lines?[{id:line,document_id:document}]:receipts,error:null})}}
   return query
  }
 }
 globalThis.__stock={access:{ok:true,user:actorState,db},refresh:0}
 try{
  const action=mod.exports.receiveAdminInventoryBatch
  const lost=await action({},fields())
  assert.deepEqual(lost,{ok:false,count:0,code:'unknown'})
  assert.deepEqual(await action(lost,fields(true)),{ok:true,count:1,code:null})
  assert.equal(dbWrites,1)
  assert.equal(globalThis.__stock.refresh,0)
  actorState.realIsAdmin=false
  assert.deepEqual(await action(lost,fields(true)),{ok:false,count:0,code:'denied'})
  assert.equal(dbWrites,1)
 }finally{delete globalThis.__stock}
})
