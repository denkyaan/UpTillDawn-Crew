import test from "node:test"
import assert from "node:assert/strict"
import {buildXlsx} from "../src/api/worker-xlsx.ts"
// Apply the same existing correction pagination proof to the rules imported by this Worker.
import "../../tests/own-register-corrections-xlsx.test.mjs"
import {nativeSalesXlsx,nativeWorkSessionsXlsx} from "../src/api/native-original-xlsx-exports.ts"
import app from "../src/api/worker.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const eventId="11111111-1111-4111-8111-111111111111"
const now="2026-11-20T20:00:00.000Z"

// Validate the ZIP local file records without installing a ZIP/XLSX package.
// If either CRC or a worksheet name regresses, Office cannot read the export.
function parts(bytes){
 const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 let offset=0,entries=new Map()
 while(offset+30<bytes.length&&data.getUint32(offset,true)===0x04034b50){
  const crc=data.getUint32(offset+14,true),length=data.getUint32(offset+18,true)
  const nameLength=data.getUint16(offset+26,true),extra=data.getUint16(offset+28,true)
  const name=new TextDecoder().decode(bytes.subarray(offset+30,offset+30+nameLength))
  const start=offset+30+nameLength+extra
  assert.equal(data.getUint16(offset+8,true),0,"ZIP must contain stored bytes")
  const content=bytes.subarray(start,start+length)
  assert.equal(content.length,length)
  entries.set(name,{content:new TextDecoder().decode(content),crc})
  offset=start+length
 }
 assert.equal(data.getUint32(offset,true),0x02014b50,"ZIP central directory exists")
 return entries
}
function exportQuery(pending){
 return Object.assign(pending,{
  retry(value){assert.equal(value,false,'export reads must not retry automatically');return this},
  abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
 })
}
function fakeDb(overrides={}){
 const calls=[]
 const tables=overrides.tables??{}
 const result=(table)=>tables[table]??[]
 return {
  calls,
  rpc:(name,args)=>{calls.push(name);
   if(name==="upt_visible_operational_profiles"){
    const query={select:()=>query,order:()=>query,retry(value){assert.equal(value,false);return query},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return query},
     range:(from,to)=>exportQuery(Promise.resolve({data:result("profiles").slice(from,to+1),count:result("profiles").length,error:null}))}
    return query
   }
   if(name==="upt_admin_personnel_details_v2")return {select(columns){
    assert.equal(columns,"id,full_name");return {in(column,ids){
     assert.equal(column,"id");assert.deepEqual(ids,[eventId]);return exportQuery(Promise.resolve(overrides.sellerNames??{data:[{id:eventId,full_name:"Team"}],error:null}))
    }}
   }}
   return exportQuery((async()=>{if(name==="upt_audit_export"){
    if(overrides.auditError)return {error:{code:"42501"}}
    if(Object.hasOwn(overrides,"auditReceipt")){
     if(overrides.auditReceipt instanceof Error)throw overrides.auditReceipt
     return overrides.auditReceipt
    }
   }
   if(name==="upt_own_register_admin_report"){
    assert.deepEqual(args,overrides.desk?{p_event:eventId,p_workplace:overrides.desk.id}:{p_event:eventId})
    return overrides.registerRpc??{data:{status:"not_active"},error:null}
   }
   if(name==="upt_is_approved"||name==="upt_is_admin"){
    if(overrides.check?.[name] instanceof Error)throw overrides.check[name]
    return overrides.check?.[name]??{data:!overrides.denied,error:null}
   }
   return {data:null,error:null}})())},
  from:(table)=>{calls.push("from:"+table)
   const ordered=[],filters=[]
   const query={eq:(column,value)=>{filters.push([column,value]);return query},retry(value){assert.equal(value,false);return query},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return query},order:(column)=>{ordered.push(column);return query},range:(from,to)=>exportQuery(Promise.resolve(table==="sales_registers"&&ordered.join()!=="workplace_id"?{data:null,error:{code:"42703"},count:null}:overrides.page?.(table,from,to,result(table),filters)??({data:result(table).slice(from,to+1),count:result(table).length,error:null}))),
    single:async()=>({data:result(table)[0]??null,error:null}),
    maybeSingle:async()=>{assert.equal(table,"workplaces");assert.deepEqual(filters,[["event_id",eventId],["id",overrides.desk.id]]);return overrides.deskResult??{data:overrides.desk,error:null}}}
   return {select:()=>query}
  }
 }
}
test("Worker ZIP writer produces a valid two-sheet XLSX structure, numeric currency, and neutralizes formula text",()=>{
 const bytes=buildXlsx([
  {name:"Transacties",rows:[["Naam","Bedrag","Wanneer"],["=1+1",{value:12.5,style:1},new Date(now)]],
   widths:[24,16,22],boldRows:[1],freezeHeader:true,autoFilter:"A1:C1"},
  {name:"Samenvatting",rows:[["Totaal",12.5]]}
 ])
 assert.equal(bytes[0],0x50);assert.equal(bytes[1],0x4b)
 const entries=parts(bytes)
 for(const path of ["[Content_Types].xml","_rels/.rels","xl/workbook.xml",
  "xl/_rels/workbook.xml.rels","xl/styles.xml",
  "xl/worksheets/sheet1.xml","xl/worksheets/sheet2.xml"])
  assert.ok(entries.has(path),path)
 const sheet=entries.get("xl/worksheets/sheet1.xml").content
 assert.match(sheet,/<t xml:space="preserve">&apos;=1\+1<\/t>/)
 assert.doesNotMatch(sheet,/<f(?:\s|>)/)
 assert.match(sheet,/<c r="B2" s="1"><v>12.5<\/v><\/c>/)
 assert.match(sheet,/autoFilter ref="A1:C1"/)
 assert.match(sheet,/pane ySplit="1"/)
 assert.match(entries.get("xl/workbook.xml").content,/Transacties/)
})
test("Worker XLSX rejects non-finite numerical data, invalid sheet names and abusive row counts",()=>{
 assert.throws(()=>buildXlsx([{name:"Invalid/Name",rows:[["x"]]}]),/invalid_worksheet/)
 assert.throws(()=>buildXlsx([{name:"Valid",rows:[[Infinity]]}]),/invalid_workbook_number/)
 assert.throws(()=>buildXlsx([{name:"Valid",rows:Array.from({length:16001},()=>[1])}]),/workbook_too_large/)
})
test("native sales preserves the original transaction and summary sheets with refunds, cash, and safely escaped notes",async()=>{
 const db=fakeDb({tables:{
  events:[{id:eventId,name:"Event & Crew",start_at:now,end_at:now}],
  sales_transactions:[
   {id:"a",event_id:eventId,created_at:now,workplace_id:"post",product_name:"=bad",sale_category:"merch",
    transaction_type:"sale",quantity:2,unit_price_cents:500,total_cents:1000,
    payment_method:"cash",seller_id:eventId,notes:"<test>"},
   {id:"b",event_id:eventId,created_at:now,workplace_id:"post",product_name:"Cap",sale_category:"token",
    transaction_type:"refund",quantity:1,unit_price_cents:200,total_cents:200,
    payment_method:"card",notes:""}
  ],sales_registers:[{event_id:eventId,workplace_id:"post",opening_cash_cents:500}],
  workplaces:[{id:"post",name:"Bar"}]
 }})
 const res=await nativeSalesXlsx(db,new Request(origin+"/api/uptilldawn/sales-export?event="+eventId),eventId)
 assert.equal(res.status,200)
 assert.match(res.headers.get("content-type"),/spreadsheetml/)
 assert.match(res.headers.get("content-disposition"),/uptilldawn-sales-/)
 const entries=parts(new Uint8Array(await res.arrayBuffer()))
 const tx=entries.get("xl/worksheets/sheet1.xml").content
 assert.match(tx,/Datum\/tijd \(Brussel\)/)
 assert.match(tx,/Oorspronkelijk tijdstip \(UTC\)/)
 assert.match(tx,/<autoFilter ref="A1:M1"\/>/)
 const shown=Number(tx.match(/<c r="A2" s="2"><v>([\d.]+)<\/v><\/c>/)[1])
 const expected=Date.parse(now)/86400000+25569+1/24
 assert.ok(Math.abs(shown-expected)<1e-8,'the native workbook date serial represents Brussels wall time')
 assert.match(tx,/<c r="M2"[^>]*><is><t[^>]*>2026-11-20T20:00:00\.000Z<\/t>/)
 assert.match(entries.get("xl/worksheets/sheet2.xml").content,/Start \(Brussel\)/)
 const sums=entries.get("xl/worksheets/sheet2.xml").content
 assert.match(tx,/<t xml:space="preserve">&apos;=bad<\/t>/)
 assert.match(tx,/&lt;test&gt;/)
 assert.match(tx,/<v>-2<\/v>/)
 assert.match(sums,/Samenvatting|Netto omzet/)
 assert.match(sums,/<v>8<\/v>/)
 assert.match(sums,/<c r="D12" s="1"><v>15<\/v><\/c>/)
 assert.match(sums,/Bruto verkoop vóór terugbetalingen/)
 assert.match(sums,/<c r="B14" s="1"><v>10<\/v><\/c>/)
 assert.match(sums,/<c r="B15" s="1"><v>0<\/v><\/c>/)
 assert.match(sums,/<c r="B16" s="1"><v>2<\/v><\/c>/)
 assert.ok(db.calls.includes("upt_is_admin"))
})
test("native sales separates the signed cashier ledger and refuses incomplete mixed data",async()=>{
 const total=(receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits)=>
  ({receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits})
 const paper={status:"confirmed",report:{source:"own-register-receipts",scope:"event",eventId,workplaceId:null,workSessionId:null,
  ...total(4,4473,4475,10,8),outstandingHalfUnits:2,stations:{
   tokens:total(1,1000,1000,10,0),bar:total(1,0,0,0,8),merch:total(2,3473,3475,0,0),
  }}}
 const txn={id:"sale",event_id:eventId,created_at:now,workplace_id:"post",product_name:"Legacy token",sale_category:"token",
  transaction_type:"sale",quantity:1,unit_price_cents:1800,total_cents:1800,payment_method:"cash"}
 const tables={events:[{id:eventId,name:"Mixed",start_at:now,end_at:now}],
  sales_transactions:[txn,{...txn,id:"refund",transaction_type:"refund",unit_price_cents:400,total_cents:400}]}
 const input=new Request(origin+"/api/uptilldawn/sales-export?event="+eventId)
 const response=await nativeSalesXlsx(fakeDb({tables,registerRpc:{data:paper,error:null}}),input,eventId)
 assert.equal(response.status,200)
 const entries=parts(new Uint8Array(await response.arrayBuffer()))
 assert.match(entries.get("xl/workbook.xml").content,/Eigen kassa/)
 const old=entries.get("xl/worksheets/sheet2.xml").content
 assert.match(old,/<c r="B5" s="1"><v>14<\/v><\/c>/)
 assert.match(old,/<c r="C12" s="1"><v>14<\/v><\/c>/)
 assert.match(old,/Niet ingesteld/)
 assert.match(old,/Niet bevestigd/)
 assert.match(old,/niet automatisch samen/)
 const summary=entries.get("xl/worksheets/sheet3.xml").content
 assert.match(summary,/<c r="C8" s="1"><v>44.73<\/v><\/c>/)
 assert.match(summary,/<c r="D8" s="1"><v>44.75<\/v><\/c>/)
 assert.match(summary,/<c r="D6" s="1"><v>0<\/v><\/c>/)
 assert.match(summary,/<c r="G6"><v>4<\/v><\/c>/)
 assert.match(summary,/<c r="B10"><v>1<\/v><\/c>/)
 for(const registerRpc of [{data:null,error:{code:"503"}},
  {data:{...paper,report:{...paper.report,workplaceId:"wrong"}},error:null}]){
  const failed=await nativeSalesXlsx(fakeDb({tables,registerRpc}),input,eventId)
  assert.equal(failed.status,503)
  assert.equal(failed.headers.get("content-disposition"),null)
 }
})
test("sales export keeps a legacy paper-token balance visibly under review and rejects contradictory reconciliation",async()=>{
 const total=(receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits)=>
  ({receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits})
 const stations={tokens:total(1,1000,1000,10,0),bar:total(1,0,0,0,8),merch:total(0,0,0,0,0)}
 const base={source:"own-register-receipts",scope:"event",eventId,workplaceId:null,workSessionId:null,
  ...total(2,1000,1000,10,8),cashRoundingDeltaCents:0,stations}
 const input=new Request(origin+"/api/uptilldawn/sales-export?event="+eventId)
 const tables={events:[{id:eventId,name:"Paper reconciliation",start_at:now,end_at:now}]}
 const request=report=>nativeSalesXlsx(fakeDb({tables,registerRpc:{data:{status:"confirmed",report},error:null}}),input,eventId)
 const verified={state:"verified",recordedIssuedVouchers:5,legacyCollectedVouchers:0}
 const review={state:"review",recordedIssuedVouchers:5,legacyCollectedVouchers:1}
 for(const [balance,outstandingHalfUnits] of [[verified,2],[review,null]]){
  const res=await request({...base,paperBalance:balance,outstandingHalfUnits})
  assert.equal(res.status,200)
  const sheet=parts(new Uint8Array(await res.arrayBuffer())).get("xl/worksheets/sheet3.xml").content
  if(balance===verified)assert.match(sheet,/<c r="B10"><v>1<\/v><\/c>/)
  else assert.doesNotMatch(sheet,/<c r="B10"><v>1<\/v><\/c>/,"unverified paper balance must not be exported as a confirmed number")
 }
 for(const change of [
  {paperBalance:review,outstandingHalfUnits:2},{paperBalance:{...review,state:"verified"}},
  {paperBalance:{...verified,state:"review"},outstandingHalfUnits:null},
  {paperBalance:{...review,legacyCollectedVouchers:6}},
  {paperBalance:{...verified,recordedIssuedVouchers:2147483648}},
  {paperBalance:verified,cashRoundingDeltaCents:1},
  {paperBalance:verified,outstandingHalfUnits:3},
 ]){
  const res=await request({...base,outstandingHalfUnits:2,...change})
  assert.equal(res.status,503)
  assert.equal(res.headers.get("content-disposition"),null)
 }
})
test("sales export includes transactions above the PostgREST cap and keeps net revenue exact",async()=>{
 const rows=Array.from({length:1001},(_,i)=>({id:String(i),event_id:eventId,created_at:now,workplace_id:"post",product_name:"Same timestamp "+i,
  sale_category:"token",transaction_type:"sale",quantity:1,unit_price_cents:200,total_cents:200,payment_method:"cash"}))
 const input=new Request(origin+"/api/uptilldawn/sales-export?event="+eventId)
 const tables={events:[{id:eventId,name:"Large event",start_at:now,end_at:now}],sales_transactions:rows}
 const response=await nativeSalesXlsx(fakeDb({tables}),input,eventId)
 assert.equal(response.status,200)
 const entries=parts(new Uint8Array(await response.arrayBuffer()))
 assert.match(entries.get("xl/worksheets/sheet1.xml").content,/Same timestamp 1000/)
 assert.match(entries.get("xl/worksheets/sheet2.xml").content,/<v>2002<\/v>/)
 for(const malformed of [{total_cents:null},{total_cents:'200.0'},{total_cents:-200},{total_cents:201},
  {transaction_type:'unknown'},{sale_category:'unknown'},{payment_method:'unknown'},{quantity:0},{event_id:'other-event'}]){
  const failed=await nativeSalesXlsx(fakeDb({tables,page:(table,from)=>table==="sales_transactions"&&from===1000
   ?{data:[{...rows[1000],...malformed}],count:1001,error:null}:undefined}),input,eventId)
  assert.equal(failed.status,503,JSON.stringify(malformed))
  assert.equal(failed.headers.get("content-disposition"),null)
 }
 for(const badPage of [
  ()=>({data:[],count:null,error:null}),
  ()=>({data:[],count:1001,error:null}),
  ()=>({data:[],count:1002,error:null}),
  ()=>({data:[rows[10]],count:1001,error:null}),
  ()=>({data:null,count:1001,error:{code:"503"}}),
 ]){
  const failed=await nativeSalesXlsx(fakeDb({tables,page:(table,from)=>table==="sales_transactions"&&from===1000?badPage():undefined}),input,eventId)
  assert.equal(failed.status,503)
  assert.equal(failed.headers.get("cache-control"),"private, no-store")
  assert.equal(failed.headers.get("content-disposition"),null)
 }
})
test("sales rejects unauthenticated admin grants and malformed event ids before table reads",async()=>{
 const denied=fakeDb({denied:true})
 const res=await nativeSalesXlsx(denied,new Request(origin+"/api/uptilldawn/sales-export?event="+eventId),eventId)
 assert.equal(res.status,403)
 assert.ok(!denied.calls.some(x=>x.startsWith("from:")))
 const bad=fakeDb()
 assert.equal((await nativeSalesXlsx(bad,new Request(origin+"/api/uptilldawn/sales-export?event=no"),eventId)).status,400)
 assert.ok(!bad.calls.some(x=>x.startsWith("from:")))
})
test("native hours workbook preserves explanatory sheet and performs the mandatory audit",async()=>{
 const db=fakeDb()
 const res=await nativeWorkSessionsXlsx(db,eventId)
 assert.equal(res.status,200)
 assert.equal(db.calls.at(-1),"upt_audit_export")
 const entries=parts(new Uint8Array(await res.arrayBuffer()))
 assert.match(entries.get("xl/worksheets/sheet1.xml").content,/Werkplek/)
 assert.match(entries.get("xl/worksheets/sheet2.xml").content,/Overwerk is niet berekend/)
 assert.equal(db.calls.filter(x=>x.startsWith("from:")).length,12)
 assert.ok(db.calls.includes("upt_visible_operational_profiles"))
 assert.ok(!db.calls.includes("from:profiles"))
})
test("hours export never sends an un-audited workbook",async()=>{
 const db=fakeDb({auditError:true})
 const res=await nativeWorkSessionsXlsx(db,eventId)
 assert.equal(res.status,503)
 assert.equal(await res.text(),"Export kon niet worden geaudit.")
})
test("original XLSX routes are registered and require signed SSR cookie context",async()=>{
 const env={SUPABASE_URL:"https://npbjrtiolqperdgljnhi.supabase.co",SUPABASE_ANON_KEY:"sb_publishable_test"}
 const sales=await app.request(origin+"/api/uptilldawn/sales-export?event="+eventId,{method:"GET"},env)
 const hours=await app.request(origin+"/api/uptilldawn/export",{method:"GET"},env)
 assert.equal(sales.status,401)
 assert.equal(hours.status,401)
})

test('hours export keeps the shift linked to an early arrival and does not label a moved segment as cancelled work',async()=>{
 const person='44444444-4444-4444-8444-444444444444'
 const bar='55555555-5555-4555-8555-555555555555',merch='66666666-6666-4666-8666-666666666666'
 const hour=n=>'2026-11-20T'+String(n).padStart(2,'0')+':00:00Z'
 const session='77777777-7777-4777-8777-777777777777',assigned='88888888-8888-4888-8888-888888888888'
 const common={event_id:eventId,user_id:person,status:'scheduled'}
 const db=fakeDb({tables:{
  events:[{id:eventId,name:'Historic fixture',timezone:'Europe/Brussels'}],
  workplaces:[{id:bar,name:'Bar'},{id:merch,name:'Merch'}],
  work_sessions:[{id:session,...common,shift_id:assigned,started_at:hour(18),ended_at:hour(23)}],
  workplace_transitions:[{id:eventId,work_session_id:session,from_workplace_id:bar,to_workplace_id:merch,confirmed_at:hour(21)}],
  shifts:[
   {...common,id:'00000000-0000-4000-8000-000000000001',workplace_id:bar,role_name:'Other overlapping roster',scheduled_start:hour(18),scheduled_end:hour(20)},
   {...common,id:'00000000-0000-4000-8000-000000000002',workplace_id:merch,role_name:'Cancelled roster',status:'cancelled',scheduled_start:hour(20),scheduled_end:hour(23)},
   {...common,id:assigned,workplace_id:bar,role_name:'Assigned bar role',scheduled_start:hour(19),scheduled_end:hour(23)},
   {...common,id:'99999999-9999-4999-8999-999999999999',workplace_id:merch,role_name:'Verified merch role',scheduled_start:hour(20),scheduled_end:hour(23)},
  ],
 }})
 const res=await nativeWorkSessionsXlsx(db,person)
 assert.equal(res.status,200)
 assert.equal(db.calls.at(-1),'upt_audit_export')
 const sheet=parts(new Uint8Array(await res.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
 assert.match(sheet,/<c r="E2"[^>]*><is><t[^>]*>Assigned bar role<\/t>/)
 assert.match(sheet,/<c r="E3"[^>]*><is><t[^>]*>Verified merch role<\/t>/)
 assert.match(sheet,/<c r="N2"[^>]*><is><t[^>]*>N\.v\.t\.<\/t>/)
 assert.match(sheet,/<c r="N3"[^>]*><is><t[^>]*>N\.v\.t\.<\/t>/)
 assert.doesNotMatch(sheet,/Other overlapping roster|Cancelled roster/)
})

test('empty sale details stay blank without moving amounts or converting zero to missing',()=>{
 const workbook=parts(buildXlsx([{name:'Kassarapport',rows:[
  ['Naam','Niet beschikbaar','Opmerking','Bedrag','Werkplek'],
  ['Fictieve verkoop',{value:null,style:1},{value:undefined,style:3},{value:0,style:1},'Bar & merch'],
 ]}]))
 const sheet=workbook.get('xl/worksheets/sheet1.xml').content
 assert.doesNotMatch(sheet,/<c r="[BC]2"/)
 assert.match(sheet,/<c r="D2" s="1"><v>0<\/v><\/c>/)
 assert.match(sheet,/<c r="E2" t="inlineStr"><is><t xml:space="preserve">Bar &amp; merch<\/t>/)
 assert.doesNotMatch(sheet,/undefined|null/)
})

test("workhours and sales exports distinguish confirmed denial from interrupted access checks",async()=>{
 const sales=db=>nativeSalesXlsx(db,new Request(origin+"/api/uptilldawn/sales-export?event="+eventId),eventId)
 const hours=db=>nativeWorkSessionsXlsx(db,eventId)
 for(const run of [sales,hours])for(const [check,status] of [
  [{upt_is_approved:{data:false,error:null}},403],
  [{upt_is_admin:{data:false,error:null}},403],
  [{upt_is_admin:{data:null,error:{message:"Fixture interrupted"}}},503],
  [{upt_is_admin:{data:"true",error:null}},503],
  [{upt_is_approved:new TypeError("Fixture interrupted")},503]
 ]){
  const db=fakeDb({check})
  const response=await run(db)
  assert.equal(response.status,status)
  assert.equal(response.headers.get("content-disposition"),null)
  assert.deepEqual(db.calls,["upt_is_approved","upt_is_admin"])
 }
})

test('Worker hours workbook keeps partial break allocations and each workplace’s verified task state separate',async()=>{
 const person='44444444-4444-4444-8444-444444444444'
 const other='77777777-7777-4777-8777-777777777777'
 const bar='55555555-5555-4555-8555-555555555555',merch='66666666-6666-4666-8666-666666666666'
 const hour=(h,m='00')=>'2026-11-20T'+String(h).padStart(2,'0')+':'+m+':00Z'
 const first='80000000-0000-4000-8000-000000000001',second='80000000-0000-4000-8000-000000000002'
 const assigned='80000000-0000-4000-8000-000000000003'
 const common={event_id:eventId,user_id:person,status:'scheduled'}
 const db=fakeDb({tables:{
  events:[{id:eventId,name:'Isolated export fixture',timezone:null}],
  workplaces:[{id:bar,name:'Bar'},{id:merch,name:'Merch'}],
  work_sessions:[{id:first,...common,shift_id:assigned,started_at:hour(18),ended_at:hour(23)},
   {id:second,...common,user_id:other,shift_id:null,started_at:hour(18),ended_at:hour(19)}],
  break_sessions:[{id:'one',work_session_id:first,started_at:hour(19),ended_at:hour(20,'15')},
   {id:'two',work_session_id:first,started_at:hour(20),ended_at:hour(20,'30')}],
  workplace_transitions:[{id:eventId,work_session_id:first,from_workplace_id:bar,to_workplace_id:merch,confirmed_at:hour(20)}],
  shifts:[{...common,id:assigned,workplace_id:bar,role_name:'Bar shift',scheduled_start:hour(18),scheduled_end:hour(22)}],
  responsible_assignments:[{id:'one',event_id:eventId,workplace_id:bar,user_id:person}],
  briefings:[{id:'all',event_id:eventId,required:true,version:2,workplace_id:null},
   {id:'specific',event_id:eventId,required:true,version:1,workplace_id:merch}],
  briefing_acknowledgements:[{id:'one',briefing_id:'all',user_id:person,version:2},
   {id:'two',briefing_id:'specific',user_id:person,version:0}],
  tasks:[{id:'bar-task',event_id:eventId,workplace_id:bar},{id:'merch-task',event_id:eventId,workplace_id:merch}],
  task_assignments:[{id:'one',task_id:'bar-task',user_id:person,status:'COMPLETED'},
   {id:'two',task_id:'merch-task',user_id:person,status:'OPEN'}],
  check_ins:[{id:'one',event_id:eventId,user_id:person,status:'approved'}],
 }})
 const res=await nativeWorkSessionsXlsx(db,person)
 assert.equal(res.status,200)
 assert.equal(db.calls.at(-1),'upt_audit_export')
 const sheet=parts(new Uint8Array(await res.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
 for(const [cell,value] of Object.entries({I2:2,J2:1,K2:0,L2:2,I3:3,J3:0,K3:0.5,L3:2.5}))
  assert.match(sheet,new RegExp('<c r="'+cell+'"[^>]*><v>'+value+'</v>'))
 for(const [cell,value] of Object.entries({F2:person,N2:'Ja',O2:'Ja',N3:'Nee',O3:'Nee',P3:'Goedgekeurd',O4:'N.v.t.',P4:'Niet goedgekeurd'}))
  assert.match(sheet,new RegExp('<c r="'+cell+'"[^>]*><is><t[^>]*>'+value+'</t>'))
})

for(const [mode,ended] of [['empty',''],['boolean',false],['missing',undefined]])test('Worker hours refuses work and pause end values marked '+mode,async()=>{
 const row={id:'fixture',user_id:eventId,event_id:eventId,started_at:now,ended_at:ended}
 for(const tables of [
  {work_sessions:[row]},
  {work_sessions:[{...row,ended_at:null}],break_sessions:[{id:'pause',work_session_id:'fixture',started_at:now,ended_at:ended}]}
 ]){
  const db=fakeDb({tables})
  const res=await nativeWorkSessionsXlsx(db,eventId)
  assert.equal(res.status,409)
  assert.equal(res.headers.get('content-disposition'),null)
  assert.equal(db.calls.includes('upt_audit_export'),false)
 }
})

test('workplace sales export confirms the event and keeps each sales read scoped to the selected desk',async()=>{
 const desk={id:'22222222-2222-4222-8222-222222222222',event_id:eventId,name:'Fictional token desk'}
 const tables={events:[{id:eventId,name:'Fixture event',start_at:now,end_at:now}],
  sales_transactions:[{id:'one',event_id:eventId,created_at:now,workplace_id:desk.id,product_name:'Paper token',
   sale_category:'token',transaction_type:'sale',quantity:1,unit_price_cents:500,total_cents:500,payment_method:'cash'}],
  sales_registers:[{event_id:eventId,workplace_id:desk.id,opening_cash_cents:1000}]}
 const request=()=>new Request(origin+'/api/uptilldawn/sales-export?event='+eventId+'&workplace='+desk.id)
 const reads=[]
 const scoped=fakeDb({desk,tables,page(table,from,to,rows,filters){
  assert.deepEqual(filters,[['event_id',eventId],['workplace_id',desk.id]])
  reads.push(table)
  return {data:rows.slice(from,to+1),count:rows.length,error:null}
 }})
 const response=await nativeSalesXlsx(scoped,request(),eventId)
 assert.equal(response.status,200)
 assert.match(response.headers.get('content-disposition'),new RegExp('-workplace-'+desk.id+'\\.xlsx'))
 const workbook=parts(new Uint8Array(await response.arrayBuffer()))
 assert.match(workbook.get('xl/worksheets/sheet2.xml').content,/Bereik: alleen deze werkplek/)
 assert.match(workbook.get('xl/worksheets/sheet1.xml').content,/Fictional token desk/)
 assert.deepEqual(reads.sort(),['sales_registers','sales_transactions'])
 assert.equal(scoped.calls.filter(x=>x==='from:workplaces').length,1)
 for(const [deskResult,status] of [
  [{data:null,error:null},404],
  [{data:null,error:{code:'timeout'}},503],
  [{data:{...desk,event_id:'33333333-3333-4333-8333-333333333333'},error:null},503],
 ]){
  const unavailable=fakeDb({desk,tables,deskResult})
  const noDownload=await nativeSalesXlsx(unavailable,request(),eventId)
  assert.equal(noDownload.status,status)
  assert.equal(noDownload.headers.get('content-disposition'),null)
  assert.deepEqual(unavailable.calls.filter(x=>x.startsWith('from:')),['from:workplaces'])
  assert.ok(!unavailable.calls.includes('upt_own_register_admin_report'))
 }
})

test('hours XLSX uses the exact worksite, briefing revision, checklist state and check-in for each crew segment',async()=>{
 const person='44444444-4444-4444-8444-444444444444'
 const desk='55555555-5555-4555-8555-555555555555'
 const otherDesk='66666666-6666-4666-8666-666666666666'
 const hour=n=>'2026-11-20T'+String(n).padStart(2,'0')+':00:00Z'
 const session={id:'fixture-session',event_id:eventId,user_id:person,shift_id:'fixture-shift',started_at:hour(18),ended_at:hour(19)}
 const briefing={id:'briefing',event_id:eventId,workplace_id:desk,required:true,version:2}
 const task={id:'confirmed-task',event_id:eventId,workplace_id:desk}
 const dbFor=(version,complete)=>fakeDb({tables:{
  events:[{id:eventId,name:'Fictional roster',timezone:'Europe/Brussels'}],
  workplaces:[{id:desk,name:'Entrance'}],work_sessions:[session],
  shifts:[{id:session.shift_id,event_id:eventId,user_id:person,workplace_id:desk,
   status:'scheduled',role_name:'Entrance crew',scheduled_start:hour(18),scheduled_end:hour(19)}],
  responsible_assignments:[{id:'desk-lead',user_id:'fixture-lead',event_id:eventId,workplace_id:desk}],
  briefings:[briefing,{...briefing,id:'irrelevant',workplace_id:otherDesk}],
  briefing_acknowledgements:[{id:'ack',briefing_id:briefing.id,user_id:person,version}],
  tasks:[task,{...task,id:'other-task',workplace_id:otherDesk}],
  task_assignments:[{id:'checked',task_id:task.id,user_id:person,status:complete?'COMPLETED':'PENDING'},
   {id:'unrelated',task_id:'other-task',user_id:person,status:'PENDING'}],
  check_ins:[{id:'active',event_id:eventId,user_id:person,status:complete?'approved':'pending'}],
 }})
 for(const [version,complete,expected] of [[2,true,['Ja','Ja','Goedgekeurd']],[1,false,['Nee','Nee','Niet goedgekeurd']]]){
  const db=dbFor(version,complete)
  const response=await nativeWorkSessionsXlsx(db,person)
  assert.equal(response.status,200)
  assert.equal(db.calls.at(-1),'upt_audit_export')
  const sheet=parts(new Uint8Array(await response.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
  for(const [col,text] of [['D','Entrance'],['F','fixture-lead'],...['N','O','P'].map((col,i)=>[col,expected[i]])]){
   assert.match(sheet,new RegExp('<c r="'+col+'2"[^>]*><is><t[^>]*>'+text+'</t>'))
  }
 }
})

test('incomplete hours, an obsolete timezone, and unreadable audit confirmation never release a report',async()=>{
 const person='44444444-4444-4444-8444-444444444444'
 const shift={id:'fixture-session',event_id:eventId,user_id:person,workplace_id:'fixture-workplace',
  started_at:now,ended_at:'2026-11-20T21:00:00.000Z'}
 const options=[
  [{page(table){if(table==='work_sessions')return {data:[],count:1,error:null}}},503,false],
  [{tables:{events:[{id:eventId,name:'Fictional roster',timezone:'Obsolete/Timezone'}],work_sessions:[shift]}},409,false],
  [{auditReceipt:{data:null}},503,true],
  [{auditReceipt:{data:true,error:null}},503,true],
  [{auditReceipt:new Error('fixture audit unavailable')},503,true],
 ]
 for(const [option,status,audited] of options){
  const db=fakeDb(option)
  const response=await nativeWorkSessionsXlsx(db,person)
  assert.equal(response.status,status)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal(db.calls.includes('upt_audit_export'),audited)
 }
})

test('desk XLSX renders confirmed own till receipts and corrections separately from legacy sales and optional seller name',async()=>{
 const desk={id:'22222222-2222-4222-8222-222222222222',event_id:eventId,name:'Fictional token crew'}
 const correctionId='33333333-3333-4333-8333-333333333333'
 const receiptId='44444444-4444-4444-8444-444444444444'
 const row={id:'fixture-sale',event_id:eventId,created_at:now,workplace_id:desk.id,product_name:'Legacy paper token',
  sale_category:'token',transaction_type:'sale',quantity:'2',unit_price_cents:'250',total_cents:'500',
  payment_method:'cash',seller_id:eventId}
 const tables={events:[{id:eventId,name:'Fictional crew event',start_at:now,end_at:now}],
  sales_transactions:[row],sales_registers:[{event_id:eventId,workplace_id:desk.id,opening_cash_cents:0}]}
 const zero={receiptCount:0,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:0}
 const tokens={receiptCount:1,originalCashSalesCents:503,bookedCashCents:505,issuedHalfUnits:4,redeemedHalfUnits:0}
 const report={status:'confirmed',report:{source:'own-register-receipts',scope:'workplace',eventId,
  workplaceId:desk.id,workSessionId:null,...tokens,outstandingHalfUnits:null,
  stations:{tokens,bar:zero,merch:zero},cashRoundingDeltaCents:2},
  correctionSummary:{total:1,wrong_items:1,wrong_tender:0,duplicate_suspected:0,other_discrepancy:0},
  recentCorrections:[{eventId,caseId:correctionId,receiptId,workplaceId:desk.id,station:'tokens',reason:'wrong_items',requestedAt:now}],
 }
 const db=fakeDb({desk,tables,registerRpc:{data:report,error:null},sellerNames:{data:[{id:eventId,full_name:null}],error:null}})
 const response=await nativeSalesXlsx(db,new Request(origin+'/api/uptilldawn/sales-export?event='+eventId+'&workplace='+desk.id),eventId)
 assert.equal(response.status,200)
 assert.match(response.headers.get('content-disposition'),/-workplace-/)
 const workbook=parts(new Uint8Array(await response.arrayBuffer()))
 const sheets=[1,2,3,4,5].map(i=>workbook.get('xl/worksheets/sheet'+i+'.xml').content)
 const [legacy,summary,till,deskReport,corrections]=sheets
 assert.match(legacy,/<c r="G2"><v>2<\/v>/)
 assert.match(legacy,/<c r="H2" s="1"><v>2.5<\/v>/)
 assert.match(legacy,/<c r="I2" s="1"><v>5<\/v>/)
 assert.match(legacy,/<c r="K2"[^>]*><is><t[^>]*>Personeelslid<\/t>/)
 assert.match(summary,/<c r="B5" s="1"><v>5<\/v>/,'the original ledger must exclude own till receipts')
 assert.match(till,/<c r="D8" s="1"><v>5.05<\/v>/)
 assert.match(deskReport,/<c r="A5"[^>]*><is><t[^>]*>Fictional token crew<\/t>/)
 assert.match(deskReport,/<c r="E5" s="1"><v>5.03<\/v>/)
 assert.match(deskReport,/<c r="F5" s="1"><v>5.05<\/v>/)
 assert.match(deskReport,/<c r="G5" s="1"><v>0.02<\/v>/)
 assert.match(corrections,/Verkeerde producten/)
 assert.ok(corrections.includes(receiptId))
 assert.ok(!corrections.includes(correctionId))
 assert.equal(db.calls.filter(name=>name==='upt_admin_personnel_details_v2').length,1)
})

test('XLSX download is withheld for a missing event or an unsupported long sheet cell; corrected inputs are independently exportable',async()=>{
 const input=()=>new Request(origin+'/api/uptilldawn/sales-export?event='+eventId)
 const sale={id:'fixture-sale',event_id:eventId,created_at:now,workplace_id:'front desk',product_name:'Fixture item',
  sale_category:'merch',transaction_type:'sale',quantity:1,unit_price_cents:500,total_cents:500,
  payment_method:'cash',seller_id:null}
 const base={events:[{id:eventId,name:'Fictional event',start_at:now,end_at:now}],sales_transactions:[sale]}
 for(const [tables,status] of [
  [{...base,events:[]},503],
  [{...base,events:[{...base.events[0],id:'33333333-3333-4333-8333-333333333333'}]},503],
  [{...base,sales_transactions:[{...sale,notes:'Fixture text '.repeat(2700)}]},413],
  [base,200],
 ]){
  const db=fakeDb({tables})
  const response=await nativeSalesXlsx(db,input(),eventId)
  assert.equal(response.status,status)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal(Boolean(response.headers.get('content-disposition')),status===200)
  if(status===413)assert.match(await response.text(),/Export is te groot/)
  if(status===200)assert.match(parts(new Uint8Array(await response.arrayBuffer())).get('xl/worksheets/sheet1.xml').content,/Fixture item/)
 }
})

test('cancelling an export while approvals load returns no workbook or export audit after a late response',async()=>{
 for(const method of ['sales','hours']){
  const parent=new AbortController(),started=Promise.withResolvers(),release=Promise.withResolvers()
  const db=fakeDb(),original=db.rpc
  db.rpc=(name,args)=>{
   if(name!=='upt_is_approved')return original(name,args)
   const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(signal){
    started.resolve(signal)
    return release.promise
   }}
   return query
  }
  const task=method==='sales'?nativeSalesXlsx(db,new Request(origin+'/api/uptilldawn/sales-export?event='+eventId,{signal:parent.signal}),eventId):
   nativeWorkSessionsXlsx(db,eventId,parent.signal)
  try{
   const transport=await started.promise
   parent.abort()
   const response=await task
   assert.equal(response.status,503)
   assert.equal(response.headers.get('content-disposition'),null)
   assert.equal(transport.aborted,true)
  }finally{release.resolve({data:true,error:null})}
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok(!db.calls.some(name=>name.startsWith('from:')||name==='upt_audit_export'))
 }
})

test('event sales workbook preserves confirmed cash when an optional drawer breakdown needs rechecking',async()=>{
 const tokenDesk='22222222-2222-4222-8222-222222222222'
 const barDesk='33333333-3333-4333-8333-333333333333'
 const zero={receiptCount:0,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:0}
 const tokens={...zero,receiptCount:1,originalCashSalesCents:1002,bookedCashCents:1000,issuedHalfUnits:10}
 const bar={...zero,receiptCount:1,redeemedHalfUnits:9}
 const tokenRow={...tokens,workplaceId:tokenDesk,station:'tokens'}
 const barRow={...bar,workplaceId:barDesk,station:'bar'}
 const report={source:'own-register-receipts',scope:'event',eventId,workplaceId:null,workSessionId:null,
  ...tokens,receiptCount:2,redeemedHalfUnits:9,outstandingHalfUnits:1,stations:{tokens,bar,merch:zero}}
 const tables={events:[{id:eventId,name:'Fictional event with paper tickets',start_at:now,end_at:now}],
  workplaces:[{id:tokenDesk,name:'Named token desk'}]}
 const exportWith=async(own)=>{
  const db=fakeDb({tables,registerRpc:{data:own,error:null}})
  const response=await nativeSalesXlsx(db,new Request(origin+'/api/uptilldawn/sales-export?event='+eventId),eventId)
  assert.equal(response.status,200)
  const workbook=parts(new Uint8Array(await response.arrayBuffer()))
  assert.ok(!db.calls.includes('upt_own_register_admin_review_page'))
  return [3,4,5].map(i=>workbook.get('xl/worksheets/sheet'+i+'.xml').content)
 }
 const request=rows=>exportWith({status:'confirmed',report:{...report,bookedWorkplaces:rows}})
 for(const problems of [
  undefined,[tokenRow],[tokenRow,tokenRow],[tokenRow,null],
  [tokenRow,{...barRow,station:'cash'}],[tokenRow,{...barRow,workplaceId:''}],
  [tokenRow,{...barRow,receiptCount:0}],[tokenRow,{...barRow,issuedHalfUnits:-1}],
  [tokenRow,{...barRow,originalCashSalesCents:1}],
  [tokenRow,{...barRow,redeemedHalfUnits:8}],
  [tokenRow,{...barRow,notes:'Fixture is not a confirmed accounting row'}],
  Array(501).fill(tokenRow),
 ]){
  const [cash,desks]=await request(problems)
  assert.match(cash,/<c r="D8" s="1"><v>10<\/v>/)
  assert.match(cash,/<c r="B10"><v>0.5<\/v>/)
  assert.match(desks,/Uitsplitsing per werkplek niet bevestigd/)
  assert.doesNotMatch(desks,/Named token desk/)
 }
 const [cash,desks]=await request([tokenRow,barRow])
 assert.match(cash,/<c r="D8" s="1"><v>10<\/v>/)
 assert.match(desks,/Named token desk/)
 assert.match(desks,/Naam niet beschikbaar/)
 assert.match(desks,/<c r="G5" s="1"><v>-0.02<\/v>/)
 assert.match(desks,/<c r="I6"><v>4.5<\/v>/)
 const verifyEmpty={...report,...zero,outstandingHalfUnits:0,bookedWorkplaces:[],stations:{tokens:zero,bar:zero,merch:zero}}
 const [,confirmedEmpty]=await exportWith({status:'confirmed',report:verifyEmpty})
 assert.match(confirmedEmpty,/Geen geboekte bonnen/)
 const [,inactive]=await exportWith({status:'not_active'})
 assert.match(inactive,/Geen actieve eigen kassa of geboekte bonnen voor dit evenement/)
})

test('workplace sales workbook reports a correction queue without polling or substituting event-wide case details',async()=>{
 const desk={id:'22222222-2222-4222-8222-222222222222',event_id:eventId,name:'Fictional merch desk'}
 const zero={receiptCount:0,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:0}
 const merch={...zero,receiptCount:11,originalCashSalesCents:1100,bookedCashCents:1100}
 const report={source:'own-register-receipts',scope:'workplace',eventId,workplaceId:desk.id,workSessionId:null,
  ...merch,outstandingHalfUnits:null,stations:{tokens:zero,bar:zero,merch}}
 const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
 const recent=Array.from({length:10},(_,i)=>({caseId:key(20-i),receiptId:key(40-i),eventId,workplaceId:desk.id,
  station:'merch',requestedAt:now,reason:'wrong_tender'}))
 const db=fakeDb({desk,tables:{events:[{id:eventId,name:'Fictional event',start_at:now,end_at:now}]},registerRpc:{
  error:null,data:{status:'confirmed',report,correctionSummary:{total:11,wrong_items:0,wrong_tender:11,duplicate_suspected:0,other_discrepancy:0},
   recentCorrections:recent},
 }})
 const response=await nativeSalesXlsx(db,new Request(origin+'/api/uptilldawn/sales-export?event='+eventId+'&workplace='+desk.id),eventId)
 assert.equal(response.status,200)
 const workbook=parts(new Uint8Array(await response.arrayBuffer()))
 const cash=workbook.get('xl/worksheets/sheet3.xml').content
 const corrections=workbook.get('xl/worksheets/sheet5.xml').content
 assert.match(cash,/<c r="D8" s="1"><v>11<\/v>/)
 assert.doesNotMatch(cash,/Uitstaande bonnen voor dit evenement/)
 assert.match(corrections,/Meer dan 10 open meldingen/)
 assert.match(corrections,/Totaal open/)
 assert.ok(!corrections.includes(recent[0].receiptId))
 assert.ok(!db.calls.includes('upt_own_register_admin_review_page'))
})

test('hours XLSX uses event-wide obligations and ignores completed items from another event or crew member',async()=>{
 const person='44444444-4444-4444-8444-444444444444'
 const other='33333333-3333-4333-8333-333333333333'
 const desk='55555555-5555-4555-8555-555555555555'
 const session={id:'fixture-ordinary-hours',event_id:eventId,user_id:person,workplace_id:desk,
  started_at:now,ended_at:'2026-11-20T21:00:00.000Z'}
 const briefing={id:'shared-brief',event_id:eventId,workplace_id:null,required:true,version:2}
 const task={id:'shared-task',event_id:eventId,workplace_id:null}
 const assignment={id:'current-task',task_id:task.id,user_id:person,status:'COMPLETED'}
 const shared={
  work_sessions:[session],
  events:[{id:eventId,name:'Fictional event'}],
  briefings:[briefing,{...briefing,id:'optional',required:false},{...briefing,id:'other',event_id:other}],
  briefing_acknowledgements:[{id:'first',briefing_id:briefing.id,user_id:other,version:2},
   {id:'second',briefing_id:'different',user_id:person,version:2}],
  tasks:[task,{...task,id:'other-task',event_id:other}],
  task_assignments:[{...assignment,id:'elsewhere',task_id:'other-task',status:'PENDING'},
   {...assignment,id:'teammate',user_id:other,status:'COMPLETED'}],
  check_ins:[{id:'wrong-event',user_id:person,event_id:other,status:'approved'},
   {id:'wrong-person',user_id:other,event_id:eventId,status:'approved'}],
 }
 for(const [tables,expected] of [
  [shared,['Nee','N.v.t.','Niet goedgekeurd']],
  [{...shared,briefing_acknowledgements:[...shared.briefing_acknowledgements,
   {id:'correct',briefing_id:briefing.id,user_id:person,version:2}],task_assignments:[...shared.task_assignments,assignment]},['Ja','Ja','Niet goedgekeurd']],
 ]){
  const db=fakeDb({tables})
  const response=await nativeWorkSessionsXlsx(db,person)
  assert.equal(response.status,200)
  assert.equal(db.calls.at(-1),'upt_audit_export')
  const sheet=parts(new Uint8Array(await response.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
  for(const [i,column] of ['N','O','P'].entries()){
   const cell=sheet.match(new RegExp('<c r="'+column+'2"[^>]*><is><t[^>]*>([^<]+)</t>'))
   assert.equal(cell?.[1],expected[i])
  }
 }
})

test('sales XLSX with invalid event dates exposes no download, and a valid retry uses distinct confirmed times',async()=>{
 const input=()=>new Request(origin+'/api/uptilldawn/sales-export?event='+eventId)
 const event={id:eventId,name:'Fictional event',start_at:'2026-11-20T19:00:00Z',end_at:'2026-11-21T02:00:00Z'}
 for(const change of [{start_at:null},{end_at:'2026-11-20T18:59:59Z'},{end_at:'2026-11-31T12:00:00Z'}]){
  const failed=await nativeSalesXlsx(fakeDb({tables:{events:[{...event,...change}]}}),input(),eventId)
  assert.equal(failed.status,503)
  assert.equal(failed.headers.get('content-disposition'),null)
  assert.match(await failed.text(),/niet volledig/)
 }
 const response=await nativeSalesXlsx(fakeDb({tables:{events:[event]}}),input(),eventId)
 assert.equal(response.status,200)
 const sheet=parts(new Uint8Array(await response.arrayBuffer())).get('xl/worksheets/sheet2.xml').content
 assert.match(sheet,/2026-11-20T19:00:00\.000Z/)
 assert.match(sheet,/2026-11-21T02:00:00\.000Z/)
})

test('sales workbook retains both distinct instants during the repeated Brussels fall-back hour',async()=>{
 const rows=[
  ['2026-10-25T02:30:12.123456+02:00','2026-10-25T00:30:12.123456Z'],
  ['2026-10-25T02:30:12.123456+01:00','2026-10-25T01:30:12.123456Z'],
  ['2026-10-24T21:30:12.123456-04:00','2026-10-25T01:30:12.123456Z'],
  ['2026-10-25T02:30:12.123457+01:00','2026-10-25T01:30:12.123457Z'],
 ]
 const db=fakeDb({tables:{
  events:[{id:eventId,name:'Fictional fall-back event',start_at:'2026-10-24T22:00:00+02:00',end_at:'2026-10-25T06:00:00+01:00'}],
  sales_transactions:rows.map(([created_at],i)=>({id:String(i),event_id:eventId,created_at,
   workplace_id:'post',product_name:'Fixture item '+i,sale_category:'merch',transaction_type:'sale',
   quantity:1,unit_price_cents:500,total_cents:500,payment_method:'card'})),
  workplaces:[{id:'post',name:'Merch'}],
 }})
 const response=await nativeSalesXlsx(db,new Request(origin+'/api/uptilldawn/sales-export?event='+eventId),eventId)
 assert.equal(response.status,200)
 const sheet=parts(new Uint8Array(await response.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
 const expectedWallClock=(Date.parse('2026-10-25T02:30:12.123Z')/86400000)+25569
 for(const [index,[,expectedUtc]] of rows.entries()){
  const row=String(index+2)
  const wallClock=sheet.match(new RegExp('<c r="A'+row+'" s="2"><v>([\\d.]+)</v></c>'))
  assert.ok(Math.abs(Number(wallClock?.[1])-expectedWallClock)<1e-8)
  const utc=sheet.match(new RegExp('<c r="M'+row+'"[^>]*><is><t[^>]*>([^<]+)</t>'))
  assert.equal(utc?.[1],expectedUtc)
 }
})

test('sales workbook with an unreadable recorded time omits the entire download, and accepts a corrected leap date',async()=>{
 const event={id:eventId,name:'Fictional leap-day event',start_at:'2104-02-29T11:00:00Z',end_at:'2104-02-29T19:00:00Z'}
 const fixtureRow={id:'a',event_id:eventId,created_at:'2104-02-29T12:00:00+01:00',
  workplace_id:'post',product_name:'Fixture sale',sale_category:'merch',transaction_type:'sale',
  quantity:1,unit_price_cents:500,total_cents:500,payment_method:'card'}
 const request=()=>new Request(origin+'/api/uptilldawn/sales-export?event='+eventId)
 const load=created_at=>nativeSalesXlsx(fakeDb({tables:{
  events:[event],sales_transactions:[fixtureRow,{...fixtureRow,id:'b',created_at}],workplaces:[{id:'post',name:'Merch'}],
 }}),request(),eventId)
 for(const instant of [null,'2104-00-29T12:00:00Z','2104-13-29T12:00:00Z','2104-02-00T12:00:00Z',
  '2100-02-29T12:00:00Z','2104-04-31T12:00:00Z','2104-02-29T24:00:00Z','2104-02-29T25:00:00Z',
  '2104-02-29T12:00:00','2104-02-29T12:00:00+25:00']){
  const rejected=await load(instant)
  assert.equal(rejected.status,503,String(instant))
  assert.equal(rejected.headers.get('content-disposition'),null)
  assert.match(await rejected.text(),/niet volledig/)
 }
 const response=await load('2104-02-29T12:00:13.019+01:00')
 assert.equal(response.status,200)
 const sheet=parts(new Uint8Array(await response.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
 assert.match(sheet,/2104-02-29T11:00:00\.000Z/)
 assert.match(sheet,/2104-02-29T11:00:13\.019Z/)
})

test('work-hours export refuses a valid but oversized segment history without auditing a partial workbook',async()=>{
 const person='44444444-4444-4444-8444-444444444444'
 const start=Date.parse('2026-11-20T08:00:00Z')
 const iso=offset=>new Date(start+offset*60_000).toISOString()
 const sessions=Array.from({length:8_000},(_,i)=>({id:'session-'+i,event_id:eventId,user_id:person,
  started_at:iso(i*2),ended_at:iso(i*2+2),shift_id:null}))
 const changes=sessions.map((session,i)=>({id:'movement-'+i,work_session_id:session.id,to_workplace_id:'Bar',
  confirmed_at:iso(i*2+1)}))
 const database={events:[{id:eventId,name:'Fictional month roster',timezone:'Europe/Brussels'}],workplaces:[{id:'Bar',name:'Bar'}]}
 const f=fakeDb({tables:{...database,work_sessions:sessions,workplace_transitions:changes}})
 const tooMany=await nativeWorkSessionsXlsx(f,person)
 assert.equal(tooMany.status,409)
 assert.equal(tooMany.headers.get('content-disposition'),null)
 assert.match(await tooMany.text(),/Tijdregistraties vereisen correctie/)
 assert.equal(f.calls.includes('upt_audit_export'),false)
 const corrected=fakeDb({tables:{...database,work_sessions:sessions.slice(0,1),workplace_transitions:changes.slice(0,1)}})
 const report=await nativeWorkSessionsXlsx(corrected,person)
 assert.equal(report.status,200)
 assert.equal(corrected.calls.at(-1),'upt_audit_export')
 const sheet=parts(new Uint8Array(await report.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
 assert.match(sheet,/<row r="2"/)
 assert.match(sheet,/<row r="3"/)
 assert.doesNotMatch(sheet,/<row r="4"/)
 assert.match(sheet,/<c r="D3"[^>]*><is><t[^>]*>Bar<\/t>/)
})

test('incomplete workplace report dependencies never paint unavailable work and briefing rows as empty',async()=>{
 const first={id:'fixture-session',event_id:eventId,user_id:eventId,shift_id:null,
  started_at:'2026-11-20T08:00:00Z',ended_at:'2026-11-20T09:00:00Z'}
 const tables={events:[{id:eventId,name:'Fixture event',timezone:'Europe/Brussels'}],work_sessions:[first]}
 for(const [table,outcome] of [
  ['break_sessions',{data:null,count:0,error:null}],
  ['workplace_transitions',{data:[],count:null,error:null}],
  ['briefings',{data:[{id:'fixture'}],count:0,error:null}],
  ['task_assignments',{data:[],count:0,error:{code:'FETCH_ERROR'}}],
 ]){
  const f=fakeDb({tables,page:relation=>relation===table?outcome:undefined})
  const response=await nativeWorkSessionsXlsx(f,eventId)
  assert.equal(response.status,503,table)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.equal(f.calls.includes('upt_audit_export'),false)
 }
 const fresh=fakeDb({tables})
 const response=await nativeWorkSessionsXlsx(fresh,eventId)
 assert.equal(response.status,200)
 assert.equal(fresh.calls.at(-1),'upt_audit_export')
 const row=parts(new Uint8Array(await response.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
 assert.match(row,/<c r="N2"[^>]*><is><t[^>]*>N\.v\.t\.<\/t>/)
 assert.match(row,/<c r="O2"[^>]*><is><t[^>]*>N\.v\.t\.<\/t>/)
})

test('staff report never records an export audit for an oversized legacy field, then exports the corrected event',async()=>{
 const person='44444444-4444-4444-8444-444444444444'
 const workplace='55555555-5555-4555-8555-555555555555'
 const assigned='77777777-7777-4777-8777-777777777777'
 const session={id:'fixture-hours-row',event_id:eventId,user_id:person,shift_id:assigned,
  started_at:now,ended_at:'2026-11-20T21:00:00.000Z'}
 const source=name=>({
  work_sessions:[session],events:[{id:eventId,name,timezone:'Europe/Brussels'}],
  workplaces:[{id:workplace,name:'Inkom'}],
  shifts:[{id:assigned,event_id:eventId,user_id:person,workplace_id:workplace,role_name:'Inkomcontrole',
   status:'scheduled',scheduled_start:now,scheduled_end:session.ended_at}],
  check_ins:[{id:'confirmed-checkin',event_id:eventId,user_id:person,status:'approved'}],
 })
 const damaged=fakeDb({tables:source('Legacy event label '.repeat(2000))})
 const unavailable=await nativeWorkSessionsXlsx(damaged,person)
 assert.equal(unavailable.status,413)
 assert.equal(unavailable.headers.get('cache-control'),'private, no-store')
 assert.equal(unavailable.headers.get('content-disposition'),null)
 assert.match(await unavailable.text(),/Export is te groot/)
 assert.ok(!damaged.calls.includes('upt_audit_export'))
 const repaired=fakeDb({tables:source('Corrected fictional event')})
 const exportFile=await nativeWorkSessionsXlsx(repaired,person)
 assert.equal(exportFile.status,200)
 assert.equal(repaired.calls.filter(name=>name==='upt_audit_export').length,1)
 const sheet=parts(new Uint8Array(await exportFile.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
 assert.match(sheet,/Corrected fictional event/)
 assert.match(sheet,/Inkom/)
 assert.match(sheet,/<c r="P2"[^>]*><is><t[^>]*>Goedgekeurd<\/t>/)
 assert.doesNotMatch(sheet,/Legacy event label/)
})

test('hours workbook displays known crew and responsible names without treating missing names or optional tasks as confirmed',async()=>{
 const person='44444444-4444-4444-8444-444444444444'
 const desk='55555555-5555-4555-8555-555555555555'
 const otherDesk='66666666-6666-4666-8666-666666666666'
 const session={id:'fixture-hours-roster',event_id:eventId,user_id:person,shift_id:'firm-shift',workplace_id:desk,
  started_at:now,ended_at:'2026-11-20T21:00:00.000Z'}
 const shared={
  work_sessions:[session],
  shifts:[{id:session.shift_id,event_id:eventId,user_id:person,workplace_id:desk,status:'scheduled',
   role_name:'Entrance crew',scheduled_start:session.started_at,scheduled_end:session.ended_at}],
  events:[{id:eventId,name:'Fictional doors'}],
  workplaces:[{id:desk,name:'Entrance'}],
  responsible_assignments:[
   {id:'lead-a',event_id:eventId,workplace_id:desk,user_id:'known-lead'},
   {id:'lead-b',event_id:eventId,workplace_id:desk,user_id:'unknown-lead'},
   {id:'lead-c',event_id:eventId,workplace_id:otherDesk,user_id:'unrelated-lead'},
  ],
  briefings:[{id:'optional-note',event_id:eventId,workplace_id:desk,required:false,version:1}],
  tasks:['first-task','second-task'].map(id=>({id,event_id:eventId,workplace_id:desk})),
 }
 for(const [profiles,following,crewName,leads,tasks] of [
  [[{id:person,full_name:'Crew & Events'},{id:'known-lead',full_name:'First Lead'}],'PENDING',
   'Crew &amp; Events','First Lead, unknown-lead','Nee'],
  [[{id:person,full_name:'Crew & Events'},{id:'known-lead',full_name:'First Lead'}],'COMPLETED',
   'Crew &amp; Events','First Lead, unknown-lead','Ja'],
  [[],null,'','known-lead, unknown-lead','N.v.t.'],
 ]){
  const task_assignments=following===null?[]:[
   {id:'task-a',task_id:'first-task',user_id:person,status:'COMPLETED'},
   {id:'task-b',task_id:'second-task',user_id:person,status:following},
  ]
  const db=fakeDb({tables:{...shared,profiles,task_assignments}})
  const response=await nativeWorkSessionsXlsx(db,person)
  assert.equal(response.status,200)
  assert.equal(db.calls.filter(name=>name==='upt_audit_export').length,1)
  assert.equal(db.calls.at(-1),'upt_audit_export')
  const sheet=parts(new Uint8Array(await response.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
  for(const [column,expected] of [['C',crewName],['D','Entrance'],['F',leads],['N','N.v.t.'],['O',tasks]]){
   const cell=sheet.match(new RegExp('<c r="'+column+'2"[^>]*><is><t[^>]*>([^<]*)</t>'))
   assert.equal(cell?.[1]??'',expected,column)
  }
  assert.doesNotMatch(sheet,/unrelated-lead/)
 }
})

test('sales XLSX distinguishes a missing float from zero and preserves a refund at the Brussels clock change',async()=>{
 const autumnFirst='2026-10-25T02:30:00.123456+02:00'
 const autumnSecond='2026-10-25T02:30:00.123456+01:00'
 const receipt=(id,workplace_id,created_at,transaction_type,total_cents,payment_method='cash')=>({
  id,event_id:eventId,workplace_id,created_at,transaction_type,total_cents,unit_price_cents:total_cents,
  quantity:1,product_name:'Fixture item',sale_category:'merch',payment_method
 })
 const db=fakeDb({tables:{
  events:[{id:eventId,name:'Autumn night',start_at:autumnFirst,end_at:autumnSecond}],
  workplaces:[{id:'floor',name:'Floor merch'},{id:'lobby',name:'Lobby merch'},{id:'upstairs',name:'Upstairs merch'}],
  sales_registers:[{event_id:eventId,workplace_id:'lobby',opening_cash_cents:0}],
  sales_transactions:[receipt('a','floor',autumnFirst,'sale',800),receipt('b','floor',autumnSecond,'refund',200),
   receipt('c','lobby',autumnSecond,'sale',350),receipt('d','upstairs',autumnSecond,'sale',750,'card')]
 }})
 const response=await nativeSalesXlsx(db,new Request(origin+'/api/uptilldawn/sales-export?event='+eventId),eventId)
 assert.equal(response.status,200)
 const workbook=parts(new Uint8Array(await response.arrayBuffer()))
 const rows=workbook.get('xl/worksheets/sheet1.xml').content
 const summary=workbook.get('xl/worksheets/sheet2.xml').content
 assert.match(rows,/r="M2"[^>]*><is><t[^>]*>2026-10-25T00:30:00\.123456Z/)
 assert.match(rows,/r="M3"[^>]*><is><t[^>]*>2026-10-25T01:30:00\.123456Z/)
 const wallSerial=row=>rows.match(new RegExp('r="A'+row+'" s="2"><v>([\\d.]+)</v>'))?.[1]
 assert.ok(wallSerial(2))
 assert.equal(wallSerial(2),wallSerial(3),'the repeated local time must not obscure the separate canonical UTC values')
 assert.match(summary,/<c r="B5" s="1"><v>17<\/v>/)
 assert.match(summary,/<c r="B12"[^>]*><is><t[^>]*>Niet ingesteld/)
 assert.match(summary,/<c r="C12" s="1"><v>6<\/v>/)
 assert.match(summary,/<c r="D12"[^>]*><is><t[^>]*>Niet bevestigd/)
 assert.match(summary,/<c r="B13" s="1"><v>0<\/v>/)
 assert.match(summary,/<c r="D13" s="1"><v>3.5<\/v>/)
 assert.doesNotMatch(summary,/Upstairs merch/,'a card-only transaction must not create an expected cash balance')
})

for(const [label,start,end] of [
 ['reversed microseconds across equivalent timezone offsets','2026-11-20T21:00:00.010002+01:00','2026-11-20T20:00:00.010001Z'],
 ['impossible event end date','2026-11-20T20:00:00Z','2026-11-31T20:00:00Z'],
 ['missing event start',null,now],
]){
 test('sales XLSX refuses '+label+' before building or enriching a workbook',async()=>{
  const db=fakeDb({tables:{events:[{id:eventId,name:'Incomplete event',start_at:start,end_at:end}]}})
  const response=await nativeSalesXlsx(db,new Request(origin+'/api/uptilldawn/sales-export?event='+eventId),eventId)
  assert.equal(response.status,503)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.ok(!db.calls.includes('upt_admin_personnel_details_v2'))
 })
}

for(const [label,register,transaction] of [
 ['opening balance returned for the wrong workplace','wrong',null],
 ['receipt returned for the wrong workplace',null,'wrong'],
 ['invalid persisted refund total',null,'amount'],
]){
 test('desk XLSX refuses '+label+' instead of silently publishing incomplete cash totals',async()=>{
  const desk={id:'22222222-2222-4222-8222-222222222222',event_id:eventId,name:'Fixture desk'}
  const db=fakeDb({desk,tables:{
   events:[{id:eventId,name:'Fixture event',start_at:now,end_at:now}],
   sales_transactions:[{id:'refund',event_id:eventId,workplace_id:transaction==='wrong'?'nearby':desk.id,
    created_at:now,product_name:'Fixture item',transaction_type:'refund',sale_category:'merch',payment_method:'cash',
    quantity:2,unit_price_cents:250,total_cents:transaction==='amount'?400:500,seller_id:eventId}],
   sales_registers:[{event_id:eventId,workplace_id:register==='wrong'?'nearby':desk.id,opening_cash_cents:0}],
  }})
  const response=await nativeSalesXlsx(db,new Request(origin+'/api/uptilldawn/sales-export?event='+eventId+'&workplace='+desk.id),eventId)
  assert.equal(response.status,503)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.ok(!db.calls.includes('upt_admin_personnel_details_v2'))
 })
}

for(const [label,sellerNames,expected] of [
 ['seller no longer in the directory',{data:[],error:null},'Personeelslid'],
 ['seller account without a display name',{data:[{id:eventId,full_name:'   '}],error:null},'Personeelslid'],
 ['seller directory spacing',{data:[{id:eventId,full_name:'   Fixture seller  '}],error:null},'Fixture seller'],
 ['temporarily unavailable seller directory',{data:null,error:{code:'timeout'}},null],
 ['seller directory repeated the same identity',{data:[{id:eventId,full_name:'Fixture A'},{id:eventId,full_name:'Fixture B'}],error:null},null],
 ['seller directory returned a non-text name',{data:[{id:eventId,full_name:42}],error:null},null],
]){
 test('sales XLSX handles '+label+' without misattributing a transaction',async()=>{
  const db=fakeDb({sellerNames,tables:{
   events:[{id:eventId,name:'Fixture event',start_at:now,end_at:now}],
   sales_transactions:[{id:'one',event_id:eventId,created_at:now,workplace_id:'counter',product_name:'Fixture item',
    sale_category:'merch',transaction_type:'sale',quantity:1,unit_price_cents:500,total_cents:500,payment_method:'card',seller_id:eventId}]
  }})
  const response=await nativeSalesXlsx(db,new Request(origin+'/api/uptilldawn/sales-export?event='+eventId),eventId)
  assert.equal(response.status,expected===null?503:200)
  assert.equal(db.calls.filter(call=>call==='upt_admin_personnel_details_v2').length,1)
  if(expected===null){
   assert.equal(response.headers.get('content-disposition'),null)
   return
  }
  const sheet=parts(new Uint8Array(await response.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
  assert.ok(sheet.includes('<c r="K2" t="inlineStr"><is><t xml:space="preserve">'+expected+'</t>'))
  assert.match(sheet,/<c r="I2" s="1"><v>5<\/v>/)
 })
}

for(const accepted of [true,false]){
 test('hours export '+(accepted?'uses the accepted transfer roster over an overlapping decline':'does not infer a role from a declined transfer roster'),async()=>{
  const person='44444444-4444-4444-8444-444444444444'
  const original='55555555-5555-4555-8555-555555555555',destination='66666666-6666-4666-8666-666666666666'
  const time=hour=>'2026-11-20T'+hour+':00:00Z'
  const scope={event_id:eventId,user_id:person,status:'scheduled'}
  const work={id:'worked',...scope,shift_id:'direct',started_at:time(18),ended_at:time(22)}
  const candidate={...scope,workplace_id:destination,scheduled_start:time(19),scheduled_end:time(22)}
  const db=fakeDb({tables:{
   events:[{id:eventId,name:'Fixture event',timezone:'Europe/Brussels'}],
   workplaces:[{id:original,name:'Entrance'},{id:destination,name:'Merch'}],
   work_sessions:[work],
   workplace_transitions:[{id:'confirmed-move',work_session_id:work.id,to_workplace_id:destination,confirmed_at:time(20)}],
   shifts:[
    {...scope,id:'direct',workplace_id:original,scheduled_start:time(18),scheduled_end:time(22),role_name:'Entrance crew',response_status:'accepted'},
    {...candidate,id:'unavailable',role_name:'Old declined role',response_status:'declined'},
    ...(accepted?[{...candidate,id:'scheduled',role_name:'Verified merch crew',response_status:'accepted'}]:[]),
   ]
  }})
  const response=await nativeWorkSessionsXlsx(db,person)
  assert.equal(response.status,200)
  assert.equal(db.calls.filter(call=>call==='upt_audit_export').length,1)
  const sheet=parts(new Uint8Array(await response.arrayBuffer())).get('xl/worksheets/sheet1.xml').content
  assert.match(sheet,/<c r="E2"[^>]*><is><t[^>]*>Entrance crew<\/t>/)
  assert.match(sheet,/<c r="D3"[^>]*><is><t[^>]*>Merch<\/t>/)
  assert.match(sheet,/<c r="L3"[^>]*><v>2<\/v>/,'the transferred hours still count even without a verified shift label')
  assert.doesNotMatch(sheet,/Old declined role/)
  if(accepted)assert.match(sheet,/<c r="E3"[^>]*><is><t[^>]*>Verified merch crew<\/t>/)
  else for(const column of ["E","G","H"])
   assert.ok(sheet.includes('<c r="'+column+'3" t="inlineStr"><is><t xml:space="preserve"></t>'))
 })
}
