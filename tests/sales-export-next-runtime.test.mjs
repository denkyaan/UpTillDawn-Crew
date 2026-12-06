import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import ExcelJS from 'exceljs'

const event='11111111-1111-4111-8111-111111111111'
const time='2026-12-05T12:00:00Z'
const request=new Request('https://crew.uptilldawn.workers.dev/api/uptilldawn/sales-export?event='+event)
const rows=Array.from({length:1001},(_,i)=>({id:String(i),event_id:event,created_at:time,product_name:'Token '+i,workplace_id:'post',sale_category:'token',transaction_type:i===1000?'refund':'sale',quantity:1,unit_price_cents:200,total_cents:200,payment_method:'cash',notes:null,seller_id:null}))

test('Next XLSX includes same-time rows beyond the API cap, including a refund, or declines to export',async()=>{
 const {outputFiles}=await build({
  entryPoints:[process.env.UPT_TEST_SALES_ROUTE??'app/api/uptilldawn/sales-export/route.ts'],platform:'node',bundle:true,format:'cjs',write:false,
  external:['exceljs','next/server','zod'],
  plugins:[{name:'fixture-db',setup(b){
   b.onResolve({filter:/^@\/lib\/supabase\/crew-server$/},()=>({namespace:'fixture-db',path:'db'}))
   b.onLoad({filter:/.*/,namespace:'fixture-db'},()=>({contents:'export const createClient=async()=>globalThis.__salesExportDb'}))
   b.onResolve({filter:/^@\//},args=>b.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
  }}],
 })
 const mod={exports:{}}
 new Function('module','exports','require',outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
 const {GET}=mod.exports
 const calls=[]
 let outage=false,approved=true
 globalThis.__salesExportDb={
  auth:{getUser:async()=>({data:{user:{id:event}}})},
  rpc:async(name)=>({error:null,data:name==='upt_admin_personnel_details_v2'?[]:approved}),
  from(table){
   calls.push(table)
   const values=table==='sales_transactions'?rows:table==='events'?[{id:event,name:'Event',start_at:time,end_at:time}]:table==='sales_registers'?[{event_id:event,workplace_id:'post',opening_cash_cents:500}]:[]
   const ordering=[]
   const query={
    eq(key,value){assert.equal(value,event);assert.equal(key,table==='events'?'id':'event_id');return query},
    order(key){ordering.push(key);return query},
    single:async()=>({data:values[0],error:null}),
    range:async(from,to)=>{
     assert.deepEqual(ordering,table==='sales_transactions'?['created_at','id']:table==='sales_registers'?['workplace_id']:['id'])
     return outage&&table==='sales_transactions'&&from===1000
      ?{data:null,error:{code:'timeout'},count:null}
      :{data:values.slice(from,to+1),count:values.length,error:null}
    },
    then(resolve){resolve({data:values.slice(0,1000),error:null})},
   }
   return {select:()=>query}
  },
 }
 try{
  const result=await GET(request)
  assert.equal(result.status,200)
  const workbook=new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(await result.arrayBuffer()))
  assert.equal(workbook.getWorksheet('Transacties').rowCount,1002)
  assert.equal(workbook.getWorksheet('Transacties').getCell('D1002').value,'Token 1000')
  assert.equal(workbook.getWorksheet('Samenvatting').getCell('B5').value,1998)
  assert.equal(workbook.getWorksheet('Samenvatting').getCell('D12').value,2003)
  outage=true
  const unavailable=await GET(request)
  assert.equal(unavailable.status,503)
  assert.equal(unavailable.headers.get('cache-control'),'private, no-store')
  assert.equal(unavailable.headers.get('content-disposition'),null)
  approved=false
  calls.length=0
  assert.equal((await GET(request)).status,403)
  assert.deepEqual(calls,[])
 }finally{delete globalThis.__salesExportDb}
})
