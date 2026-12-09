import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {build} from 'esbuild'

const current='11111111-1111-4111-8111-111111111111'
const newer='22222222-2222-4222-8222-222222222222'
const sale=(id,event_id,values={})=>({id,event_id,workplace_id:'till',created_at:'2026-12-05T12:00:00Z',
 sale_category:'token',quantity:1,unit_price_cents:200,total_cents:200,payment_method:'cash',transaction_type:'sale',...values})

const plugin={name:'signed-local-fixture',setup(b){
 b.onResolve({filter:/^(@opennextjs\/cloudflare|@\/lib\/actions\/auth|@\/lib\/supabase\/crew-server)$/},({path})=>({namespace:'signed-local-fixture',path}))
 b.onLoad({filter:/.*/,namespace:'signed-local-fixture'},()=>({contents:`
  export const getCurrentUser=async()=>({id:'local-admin'})
  export const createClient=async()=>globalThis.__operationsFixture.db
  export const getCloudflareContext=()=>({env:{AI:globalThis.__operationsFixture.ai}})`}))
 b.onResolve({filter:/^@\//},args=>b.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
}}
async function exported(entry,key){
 const {outputFiles}=await build({entryPoints:[entry],platform:'node',bundle:true,format:'cjs',write:false,external:['zod'],plugins:[plugin]})
 const mod={exports:{}}
 new Function('module','exports','require',outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
 return mod.exports[key]
}
test('both Admin AI handlers validate and scope the legacy financial sample before it reaches the model',async t=>{
 const next=await exported('app/api/admin-assistant/route.ts','POST')
 const native=await exported('modern/src/api/native-final-ai-assistants.ts','nativeOperationalAdminAssistant')
 for(const runtime of ['Next','Main'])await t.test(runtime,async()=>{
  const selected=[sale('sale',current,{total_cents:'200'}),sale('refund',current,{transaction_type:'refund'}),
   sale('merch',current,{sale_category:'merch',unit_price_cents:350,total_cents:350,payment_method:'card'}),
   sale('zero',current,{unit_price_cents:0,total_cents:0})]
  const other=Array.from({length:500},(_,i)=>sale('other-'+i,newer))
  const otherRegisters=Array.from({length:100},(_,i)=>({event_id:newer,workplace_id:'other-'+i,opening_cash_cents:500}))
  let posted
  let sales=selected, saleError=false, registerError=false, ignoreSalesScope=false, rows=[{event_id:current,workplace_id:'till',opening_cash_cents:0}]
  const calls=[]
  const ai={run:async(_model,input)=>{posted=JSON.parse(input.messages[1].content);return {response:'local fixture only'}}}
  const db={
   rpc:async(name)=>({error:null,data:name==='upt_is_admin'?true:[]}),
   from(table){
    let event,limit=Infinity,fields
    const orders=[]
    const qb={select(value){fields=value;return qb},eq(key,value){if(key==='event_id')event=value;return qb},neq(){return qb},is(){return qb},order(key){orders.push(key);return qb},
     limit(n){limit=n;return qb},
     then(done){
      const selling=table==='sales_transactions',register=table==='sales_registers'
      const error=(selling&&saleError)||(register&&registerError)
      const fixture=selling?[...other,...sales]:register?[...otherRegisters,...rows]:[]
      calls.push({table,event,limit,orders,fields})
      return done({data:fixture.filter(r=>!event||r.event_id===event||(selling&&ignoreSalesScope)).slice(0,limit),error:error?{code:'unavailable'}:null})
     }}
    return qb
   },
  }
  globalThis.__operationsFixture={db,ai}
  const read=async(locale='nl',scoped=true)=>{
   posted=undefined
   calls.length=0
   const req=new Request('https://crew.example.test/api/admin-assistant',{method:'POST',
    headers:{origin:'https://crew.example.test','content-type':'application/json'},
    body:JSON.stringify({eventId:scoped?current:undefined,message:'Cash and tokens?',locale})})
   const result=runtime==='Next'?await next(req):await native(db,req,ai)
   assert.equal(result.status,200)
   assert.equal(result.headers.get('cache-control'),'no-store')
   assert.equal(posted.locale,locale)
   return posted.context
  }
  try{
   for(const locale of ['nl','fr','en','de']){
    const context=await read(locale)
    assert.deepEqual(context.sales,[{eventId:current,net:350,cash:0,card:350,merch:350,tokens:0}])
    assert.deepEqual(context.cashRegisters,rows)
    assert.deepEqual(context.unavailableSources,[])
    assert.match(context.salesClassification,/legacy/i)
    const saleCall=calls.find(x=>x.table==='sales_transactions'), registerCall=calls.find(x=>x.table==='sales_registers')
    assert.equal(saleCall.event,current)
    assert.equal(saleCall.limit,500)
    assert.deepEqual(saleCall.orders,['created_at','id'])
    assert.ok(!saleCall.fields.includes('product_name'))
    assert.equal(registerCall.event,current)
    assert.deepEqual(registerCall.orders,['event_id','workplace_id'])
    assert.equal(registerCall.limit,100)
   }
   const all=await read('nl',false)
   assert.equal(all.activeEventId,null)
   assert.deepEqual(all.sales,[{eventId:newer,net:100000,cash:100000,card:0,merch:0,tokens:100000}])
   assert.equal(all.cashRegisters.length,100)
   assert.deepEqual(all.unavailableSources,[])
   sales=[selected[0]]
   assert.equal((await read()).sales[0]?.tokens,200)
   for(const patch of [{total_cents:null},{total_cents:201},{sale_category:'tokens'},{payment_method:'unknown'}, {quantity:0}]){
    sales=[{...selected[0],...patch}]
    const context=await read()
    assert.equal(context.sales,null)
    assert.deepEqual(context.unavailableSources,['sales'])
    assert.deepEqual(context.cashRegisters,rows)
   }
   sales=[selected[0],selected[0]]
   assert.equal((await read()).sales,null,'duplicate source rows are not counted twice')
   sales=selected
   ignoreSalesScope=true
   assert.equal((await read()).sales,null,'an unexpected event is not used as a sample')
   ignoreSalesScope=false
   registerError=true
   const registersOut=await read()
   assert.equal(registersOut.cashRegisters,null)
   assert.deepEqual(registersOut.unavailableSources,['registers'])
   assert.deepEqual(registersOut.sales,[{eventId:current,net:350,cash:0,card:350,merch:350,tokens:0}])
   registerError=false
   saleError=true
   assert.equal((await read()).sales,null)
   saleError=false
   rows=[{...rows[0],opening_cash_cents:null}]
   assert.equal((await read()).cashRegisters,null)
   rows=[]
   sales=[]
   const empty=await read()
   assert.deepEqual(empty.sales,[])
   assert.deepEqual(empty.cashRegisters,[])
   assert.deepEqual(empty.unavailableSources,[])
  }finally{delete globalThis.__operationsFixture}
 })
})
