import test from "node:test"
import assert from "node:assert/strict"
import {BriefingZipFixture} from "../../tests/helpers/briefing-zip-fixture.mjs"
import {readFileSync} from "node:fs"
import {normalizeSpreadsheetElementNames} from '../../lib/spreadsheet-element-names.ts'
import {buildXlsx} from "../src/api/worker-xlsx.ts"
import {guestlistDeclaredWorksheetRows,nativeGuestlistImport,nativeGuestlistXlsx} from "../src/api/native-original-guestlist.ts"
import {forwardMainAuth} from "../src/api/main-auth.ts"
import {report} from "../scripts/legacy-route-audit.mjs"
import app from "../src/api/worker.ts"
const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const event="11111111-1111-4111-8111-111111111111"
const form=(file)=>{const f=new FormData();f.set("event_id",event);f.set("file",file);return f}
function request(path,body,headers={}){return new Request(origin+path,{method:"POST",body,
 headers:{Origin:origin,"Sec-Fetch-Site":"same-origin",...headers}})}
function db(approved=true,admin=true){
 const calls=[]
 return {calls,rpc:async(name,args)=>{
  calls.push({name,args})
  if(name==="upt_is_approved")return {data:approved,error:null}
  if(name==="upt_is_admin")return {data:admin,error:null}
  if(name==="upt_guestlist_import")return {data:{inserted:args.p_entries.length,duplicates:0,supplemented:0},error:null}
  throw Error("unexpected SQL "+name)
 }}
}
test("source guestlist route is truly native and retains all 65 source API routes",()=>{
 assert.equal(report.originalSourceRoutes,65)
 assert.ok(!report.pending.some(x=>x.includes("guestlist/import")))
 assert.equal(report.allOriginalPairsAccountedFor,true)
 assert.equal(report.fullCutoverAllowed,false)
})
test("original CSV/TXT import preserves Dutch headers, artist/drinks and SQL event boundary",async()=>{
 const file=new File(["artiest;plaatsen;drank;backstage\nDJ Test;2;Water;Quiet room\n"],
  "guests.csv",{type:"text/csv"})
 const f=db()
 const result=await nativeGuestlistImport(f,"11111111-1111-4111-8111-111111111111",request("/api/guestlist/import",form(file)))
 assert.equal(result.status,200)
 assert.deepEqual(await result.json(),{inserted:1,duplicates:0,supplemented:0})
 assert.equal(f.calls.find(x=>x.name==="upt_is_admin").args.uid,"11111111-1111-4111-8111-111111111111")
 assert.equal(f.calls.at(-1).args.p_event,event)
 assert.deepEqual(f.calls.at(-1).args.p_entries,[{name:"DJ Test",type:"artist",
  spots:"2",notes:"",drinks:"Water",hospitality_notes:"Quiet room"}])
})
test("XLSX from original free Worker writer imports locally and without Node ExcelJS",async()=>{
 const bytes=buildXlsx([{name:"Guestlist",rows:[
  ["Naam","Type","Spots","Drinks","Notes"],
  ["Guest One","guest",1,"Water","VIP"],
  ["Artist Two","artist",2,"Tea","Stage"]
 ]}])
 const file=new File([bytes],"guests.xlsx",{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})
 const parsed=await nativeGuestlistXlsx(file)
 assert.equal(parsed.length,2)
 assert.deepEqual(parsed.map(x=>[x.name,x.type,x.spots]),[
  ["Guest One","guest","1"],["Artist Two","artist","2"]])
 const f=db()
 const result=await nativeGuestlistImport(f,"11111111-1111-4111-8111-111111111111",request("/api/guestlist/import",form(file)))
 assert.equal(result.status,200)
 assert.equal(f.calls.at(-1).args.p_entries.length,2)
})
test("signed SQL privilege is required before parsing bytes, AI or import",async()=>{
 const disabled=db(false,true)
 const result=await nativeGuestlistImport(disabled,"11111111-1111-4111-8111-111111111111",request("/api/guestlist/import",
  form(new File(["name\nTest"],"list.csv",{type:"text/csv"}))))
 assert.equal(result.status,403)
 assert.deepEqual(disabled.calls.map(x=>x.name),["upt_is_approved","upt_is_admin"])
 const hostile=db()
 const r=await nativeGuestlistImport(hostile,"11111111-1111-4111-8111-111111111111",request("/api/guestlist/import",
  form(new File(["name\nTest"],"list.csv",{type:"text/csv"})),{Origin:"https://evil.invalid"}))
 assert.equal(r.status,403);assert.equal(hostile.calls.length,0)
})
test("rich document AI extraction requires source schema, fixed prompt and staff authorization",async()=>{
 const f=db()
 let calls=0
 const ai={toMarkdown:async()=>({format:"text",data:"Artist: DJ B\nDrinks: Water"}),
  run:async(model,input)=>{
   calls++;assert.equal(model,"@cf/meta/llama-3.3-70b-instruct-fp8-fast")
   assert.match(input.messages[0].content,/onbetrouwbare data/)
   return {response:JSON.stringify({entries:[{name:"DJ B",type:"artist",spots:2,
    notes:null,drinks:"Water",hospitality_notes:null}]})}
  }}
 const file=new File(["%PDF-1.4\nfake test"],"guests.pdf",{type:"application/pdf"})
 const result=await nativeGuestlistImport(f,"11111111-1111-4111-8111-111111111111",request("/api/guestlist/import",form(file)),ai)
 assert.equal(result.status,200);assert.equal(calls,1)
 assert.equal(f.calls.at(-1).args.p_entries[0].name,"DJ B")
 const invalid=await nativeGuestlistImport(f,"11111111-1111-4111-8111-111111111111",request("/api/guestlist/import",form(file)),{
  ...ai,run:async()=>({response:JSON.stringify({entries:[{name:"Bad",type:"admin",spots:1000}]})})
 })
 assert.equal(invalid.status,400)
})
test("original native admin login preserves redirect and missing-field error query",async()=>{
 const native={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_admin-fixture",
  MAIN_AUTH_RUNTIME:{runtimeConfiguration:async()=>({protocol:"main-auth-native-v1",projectUrl:qa,values:{}})}}
 const body=new FormData();body.set("email","");body.set("password","")
 const result=await forwardMainAuth(request("/api/auth/admin-login",body),native)
 assert.equal(result.status,303)
 assert.match(result.headers.get("location"),/uptilldawn-modern-main.*\/login\/admin\?error=/)
 assert.equal(result.headers.get("x-uptilldawn-auth-runtime"),"native-original-source")
})
test("QA guestlist writes are disabled before original backend, SQL or AI execution",async()=>{
 let calls=0
 const res=await app.request(request("/api/guestlist/import",form(
  new File(["name\nPerson"],"list.csv",{type:"text/csv"}))),{},{
  SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",
  UPT_MIGRATION_ALLOW_WRITES:"false",MAIN_AUTH:{fetch:async()=>{calls++;throw Error("no Main call")}}
 })
 assert.equal(res.status,503)
 assert.deepEqual(await res.json(),{error:"migration_writes_disabled"})
 assert.equal(calls,0)
})

test("guestlist keeps quoted separators and multiline notes in the correct column",async()=>{
 const csv='\uFEFFartiest;plaatsen;drank;notitie;backstage\r\n"DJ Test; Duo";2;Water;"VIP first line\r\nsecond ""line""";"Quiet; room"\r\n'
 const f=db()
 const result=await nativeGuestlistImport(f,event,request("/api/guestlist/import",form(new File([csv],"guests.csv",{type:"text/csv"}))))
 assert.equal(result.status,200)
 assert.deepEqual(f.calls.at(-1).args.p_entries,[{
  name:"DJ Test; Duo",type:"artist",spots:"2",notes:'VIP first line\r\nsecond "line"',drinks:"Water",hospitality_notes:"Quiet; room"
 }])
})

test("malformed guestlist does not import valid prefix rows",async()=>{
 const csv='name,spots\nGood,2\n"missing closing quote,1'
 const f=db()
 const result=await nativeGuestlistImport(f,event,request("/api/guestlist/import",form(new File([csv],"guests.csv",{type:"text/csv"}))))
 assert.equal(result.status,400)
 assert.match((await result.json()).error,/aanhalingstekens/)
 assert.deepEqual(f.calls.map(x=>x.name),["upt_is_approved","upt_is_admin"])
})

test('headerless guest lists retain the first artist and later guests',async()=>{
 const rows=[
  ['DJ Mira','artist','2','Water','Stage'],
  ['Crew Jade','guest','1','Tea','Entrance']
 ]
 const files=[
  new File([rows.map(row=>row.join(';')).join('\n')],'guests.csv',{type:'text/csv'}),
  new File([buildXlsx([{name:'Guestlist',rows}])],'guests.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
 ]
 for(const file of files){
  const f=db()
  const response=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)))
  assert.equal(response.status,200,file.name)
  const write=f.calls.find(call=>call.name==='upt_guestlist_import')
  assert.deepEqual(write?.args.p_entries?.map(row=>[row.name,row.type,row.spots]),
   [['DJ Mira','artist','2'],['Crew Jade','guest','1']],file.name)
 }
})

test('guestlist access timeout never reads or imports the file, even after late approval',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const csv=()=>new File(['name,spots\nSynthetic Guest,2\n'],'guests.csv',{type:'text/csv'})
 const req=request('/api/guestlist/import',form(csv()))
 let finish,active
 const old=db()
 const lookup=old.rpc
 old.rpc=(name,args)=>{
  if(name!=='upt_is_admin')return lookup(name,args)
  old.calls.push({name,args})
  return {
   retry(flag){assert.equal(flag,false);return this},
   abortSignal(signal){active=signal;return new Promise(resolve=>{finish=resolve})},
  }
 }
 const response=nativeGuestlistImport(old,event,req)
 for(let i=0;i<8;i++)await Promise.resolve()
 assert.equal(active.aborted,false)
 assert.equal(req.bodyUsed,false)
 t.mock.timers.tick(3500)
 const timedOut=await response
 assert.equal(timedOut.status,503)
 assert.equal((await timedOut.json()).code,'guestlist_access_unavailable')
 assert.equal(active.aborted,true)
 finish({data:true,error:null})
 assert.equal(req.bodyUsed,false)
 assert.deepEqual(old.calls.map(x=>x.name),['upt_is_approved','upt_is_admin'])
 const fresh=db()
 const retried=await nativeGuestlistImport(fresh,event,request('/api/guestlist/import',form(csv())))
 assert.equal(retried.status,200)
 assert.equal(fresh.calls.filter(x=>x.name==='upt_guestlist_import').length,1)
})

test('malformed signed guestlist permission is unavailable, not an authoritative denial',async()=>{
 const synthetic=new File(['name,spots\nSynthetic Guest,2'],'guests.csv',{type:'text/csv'})
 for(const [admin,expected] of [[null,503],[false,403]]){
  const req=request('/api/guestlist/import',form(synthetic))
  const f=db(true,admin)
  const response=await nativeGuestlistImport(f,event,req)
  assert.equal(response.status,expected)
  assert.equal(req.bodyUsed,false)
  assert.deepEqual(f.calls.map(x=>x.name),['upt_is_approved','upt_is_admin'])
 }
})

test("standard compressed Excel shared strings preserve multilingual guest names and cell columns",async ()=>{
 // ExcelJS-generated standard ZIP/DEFLATE workbook with two sheets, shared
 // and rich strings, and deliberately empty cells. Keep the actual bytes
 // rather than requiring a production XLSX writer in the isolated Worker CI.
 const encoded=readFileSync(new URL("./fixtures/guestlist-office-xlsx.base64",import.meta.url),"utf8")
 const file=new File([Buffer.from(encoded,"base64")],"guests.xlsx",{
  type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
 })
 const f=db()
 const result=await nativeGuestlistImport(f,event,request("/api/guestlist/import",form(file)))
 assert.equal(result.status,200)
 assert.deepEqual(await result.json(),{inserted:2,duplicates:0,supplemented:0})
 const writes=f.calls.filter(x=>x.name==="upt_guestlist_import")
 assert.equal(writes.length,1)
 assert.deepEqual(writes[0].args.p_entries,[
  {name:"Élodie & Jürgen",type:"guest",spots:"2",notes:'Label "red" <door> > café',drinks:"",hospitality_notes:""},
  {name:"DJ L’été",type:"artist",spots:"1",notes:"",drinks:"Eau",hospitality_notes:"Tür"},
 ])
})

test("guestlist file input rejects a mistaken file type or unreadable form without booking guests",async ()=>{
 for(const [req,error] of [
  [request("/api/guestlist/import",form(new File(["text fixture"],"guestlist.rtf",{type:"text/rtf"}))),/Gebruik PDF/],
  [request("/api/guestlist/import",null),/Ongeldig importbestand/],
 ]){
  const f=db()
  const result=await nativeGuestlistImport(f,event,req)
  assert.equal(result.status,400)
  assert.match((await result.json()).error,error)
  assert.equal(result.headers.get("cache-control"),"private, no-store")
  assert.deepEqual(f.calls.map(x=>x.name),["upt_is_approved","upt_is_admin"])
 }
})

test('XLSX ignores blank named rows and keeps named guests and notes in their original columns',async()=>{
 // Standard compressed workbook with a blank row before the title, blank A3 and D5 cells, and a blank row 4.
 const bytes=Buffer.from(readFileSync(new URL('./fixtures/guestlist-office-empty-cells.base64',import.meta.url),'utf8'),'base64')
 const f=db()
 const file=new File([bytes],'guests.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
 const response=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)))
 assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{inserted:1,duplicates:0,supplemented:0})
 assert.deepEqual(f.calls.at(-1).args.p_entries,[
  {name:'Noémie & équipe',type:'guest',spots:'2',drinks:'',notes:'Ingang naast de trap',hospitality_notes:''},
 ])
})

test('Main cancels interrupted login and account forms without signing in or publishing cookies',{timeout:3000},async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let authRequests=0,configRequests=0
 t.mock.method(globalThis,'fetch',async()=>{authRequests++;throw Error('unexpected authentication transport')})
 const native={SUPABASE_URL:qa,SUPABASE_ANON_KEY:'sb_publishable_admin-fixture',
  MAIN_AUTH_RUNTIME:{runtimeConfiguration:async()=>{configRequests++;return {protocol:'main-auth-native-v1',projectUrl:qa,values:{}}}}}
 for(const route of ['admin-login','portal-login','account-action'])for(const disconnect of [false,true]){
  const controller=new AbortController()
  const started=Promise.withResolvers()
  let cancelled=0
  const body=new ReadableStream({pull(){started.resolve();return new Promise(()=>{})},cancel(){cancelled++}},{highWaterMark:0})
  const pending=forwardMainAuth(new Request(origin+'/api/auth/'+route,{method:'POST',
   headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'multipart/form-data; boundary=fixture'},
   body,duplex:'half',signal:controller.signal,
  }),native)
  await started.promise
  if(disconnect)controller.abort()
  else t.mock.timers.tick(8_000)
  const response=await pending
  assert.equal(cancelled,1)
  assert.equal(response.headers.get('set-cookie'),null)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal(response.headers.get('x-uptilldawn-auth-runtime'),null)
  if(route==='admin-login'){
   assert.equal(response.status,303)
   const retry=new URL(response.headers.get('location'))
   assert.equal(retry.origin,origin)
   assert.equal(retry.pathname,'/login/admin')
   assert.match(retry.searchParams.get('error'),/Probeer opnieuw/)
  }else{
   assert.equal(response.status,503)
   assert.equal((await response.json()).code,route==='portal-login'?'login_temporarily_unavailable':'auth_temporarily_unavailable')
  }
 }
 assert.equal(authRequests,0)
 assert.equal(configRequests,0)
})

test('guestlist import refuses ambiguous event or document selection before writing',async()=>{
 for(const key of ['event_id','file']){
  const file=new File(['Naam;Spots\nDJ Test;2\n'],'guests.csv',{type:'text/csv'})
  const f=db(),body=form(file)
  body.append(key,key==='file'?file:'22222222-2222-4222-8222-222222222222')
  const response=await nativeGuestlistImport(f,event,request('/api/guestlist/import',body))
  assert.equal(response.status,400)
  assert.deepEqual(f.calls.map(x=>x.name),['upt_is_approved','upt_is_admin'])
 }
})

test('guestlist import does not tell staff to move on after malformed confirmation',async()=>{
 for(const [error,expected] of [[null,200],[undefined,502],[false,502],['',502],[0,502],[{code:'42501'},400],[{code:'503'},502]]){
  const f=db(),records=[]
  const result=await nativeGuestlistImport({rpc(name,args){
   if(name!=='upt_guestlist_import')return f.rpc(name,args)
   records.push(args.p_event)
   return Promise.resolve({error,data:{inserted:1,duplicates:0,supplemented:0}})
  }},event,request('/api/guestlist/import',form(new File(['Naam;Spots\nDJ Test;2\n'],'guests.csv',{type:'text/csv'}))))
  assert.equal(result.status,expected)
  const reply=await result.json()
  if(expected===502)assert.match(reply.error,/niet bevestigd/)
  assert.deepEqual(records,[event])
 }
})

test('guest spreadsheet imports only its first worksheet and keeps escaped display text',async()=>{
 const workbook=buildXlsx([
  {name:'Selected list',rows:[['Naam','Plaatsen','Notitie'],['Tom & Ana <Live>','3','Say "yes" & check']]},
  {name:'Not selected',rows:[['Naam','Plaatsen'],['Unrelated guest','1']]},
 ])
 const rows=await nativeGuestlistXlsx(new File([workbook],'guests.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))
 assert.deepEqual(rows,[{name:'Tom & Ana <Live>',type:'guest',spots:'3',notes:'Say "yes" & check',drinks:'',hospitality_notes:''}])
})

test('guest spreadsheet rejects invalid and oversized imports without submitting any partial batch',async()=>{
 const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 const records=Array.from({length:1001},(_,i)=>['Guest '+i,'1'])
 for(const [contents,error] of [
  ['not an Excel document',/bestandstype/],
  [buildXlsx([{name:'Guestlist',rows:[['Naam','Plaatsen'],...records]}]),/Maximaal 1000/],
 ]){
  const f=db()
  const response=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(new File([contents],'guests.xlsx',{type:mime}))))
  assert.equal(response.status,400)
  assert.match((await response.json()).error,error)
  assert.deepEqual(f.calls.map(x=>x.name),['upt_is_approved','upt_is_admin'])
 }
})

test('structured guestlist extraction defaults absent counts but does not coerce incorrect provider values',async()=>{
 const artist={name:' Fictieve artiest ',type:'artist',notes:' Podium links '}
 const file=new File(['%PDF-1.4\nfictional fixture'],'guests.pdf',{type:'application/pdf'})
 for(const [entry,expected,spots] of [
  [artist,200,'1'],[{...artist,type:'guest',spots:100},200,'100'],
  [{...artist,type:['artist']},400,null],[{...artist,spots:'4'},400,null],
  [{...artist,spots:null},400,null],[{...artist,spots:0},400,null],
  [{...artist,spots:101},400,null],[{...artist,spots:1.5},400,null],
  [{...artist,name:'  '},400,null],[{...artist,drinks:'w'.repeat(3001)},400,null],
  [{...artist,notes:{location:'backstage'}},400,null],[{...artist,extra:'unknown'},400,null],
 ]){
  const f=db()
  const response=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)),{
   toMarkdown:async()=>({format:'text',data:'Fictional PDF; no guest data'}),
   run:async()=>({response:JSON.stringify({entries:[entry]})}),
  })
  assert.equal(response.status,expected)
  const writes=f.calls.filter(x=>x.name==='upt_guestlist_import')
  assert.deepEqual(writes.flatMap(x=>x.args.p_entries),spots===null?[]:[
   {name:'Fictieve artiest',type:entry.type,spots,notes:'Podium links',drinks:'',hospitality_notes:''},
  ])
 }
})

test('guestlist rejects conflicting duplicated columns before importing any guest',async()=>{
 const rows=[['Naam','Naam','Plaatsen'],['Fictieve gast','','1'],['Eerste naam','Andere naam','3']]
 for(const file of [
  new File([rows.map(row=>row.join(';')).join('\n')],'guests.csv',{type:'text/csv'}),
  new File([buildXlsx([{name:'Guestlist',rows}])],'guests.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),
 ]){
  const f=db()
  const response=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)))
  assert.equal(response.status,400,file.name)
  assert.match((await response.json()).error,/Dubbele kolom/)
  assert.deepEqual(f.calls.map(x=>x.name),['upt_is_approved','upt_is_admin'])
 }
})

test('CSV and Excel imports refuse a whole batch if a named guest has an invalid number of spots',async()=>{
 for(const [count,allowed] of [['',true],['001',true],['1',true],['100',true],['0',false],['101',false],['2.5',false],['onbekend',false]]){
  const rows=[['Naam','Plaatsen'],['Fictieve gast','2'],['Tweede gast',count]]
  for(const file of [
   new File([rows.map(row=>row.join(';')).join('\n')],'guests.csv',{type:'text/csv'}),
   new File([buildXlsx([{name:'Guestlist',rows}])],'guests.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),
  ]){
   const f=db()
   const result=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)))
   assert.equal(result.status,allowed?200:400,`${file.name} ${count}`)
   const attempted=f.calls.filter(call=>call.name==='upt_guestlist_import')
   if(allowed)assert.deepEqual(attempted[0].args.p_entries.map(row=>row.spots),['2',count||'1'])
   else{
    assert.equal((await result.json()).code,'guestlist_invalid_spots')
    assert.deepEqual(attempted,[])
   }
  }
 }
})

test('Guestlist worksheet with two values for the same cell does not replace a guest or import a partial list',async()=>{
 for(const [from,to] of [['C3','B3'],['C2','A2'],['B1','A1']]){
  const bytes=Buffer.from(buildXlsx([{name:'Guestlist',rows:[
   ['Naam','Plaatsen','Notitie'],['Fictional Guest','2','Box'],['Other Guest','3','1'],
  ]}]))
  // Test fixture writer stores plain XML. Replace a cell reference with
  // another reference of the same length, without altering the file layout.
  const finder=Buffer.from('r="'+from+'"'),offset=bytes.indexOf(finder)
  assert.ok(offset>0)
  assert.equal(bytes.indexOf(finder,offset+finder.length),-1)
  Buffer.from('r="'+to+'"').copy(bytes,offset)
  const fixture=db()
  const file=new File([bytes],'guests.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
  const result=await nativeGuestlistImport(fixture,event,request('/api/guestlist/import',form(file)))
  assert.equal(result.status,400,from+' → '+to)
  assert.equal((await result.json()).code,'guestlist_invalid_worksheet')
  assert.deepEqual(fixture.calls.map(call=>call.name),['upt_is_approved','upt_is_admin'])
 }
})

test('a blank Excel shared-text cell never copies the first note, and a missing referenced value blocks import',async()=>{
 for(const [fixtureName,note,status] of [['blank','',200],['valid','Balie links',200],['unavailable',null,400]]){
  const encoded=readFileSync(new URL('./fixtures/guestlist-shared-reference-'+fixtureName+'.base64',import.meta.url),'utf8')
  const file=new File([Buffer.from(encoded,'base64')],'guests.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
  const f=db()
  const response=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)))
  assert.equal(response.status,status,fixtureName)
  const writes=f.calls.filter(call=>call.name==='upt_guestlist_import')
  if(note===null){
   assert.equal((await response.json()).code,'guestlist_invalid_worksheet')
   assert.deepEqual(writes,[])
  }else{
   assert.equal(writes.length,1)
   assert.deepEqual(writes[0].args.p_entries,[{name:'Fictieve gast',type:'guest',spots:'2',notes:note,drinks:'',hospitality_notes:''}])
  }
 }
})

test('Worker reports the same actionable invalid places code for CSV and Excel',async()=>{
 const rows=[['Naam','Plaatsen'],['Fictional Guest','101']]
 for(const file of [
  new File([rows.map(row=>row.join(';')).join('\n')],'guests.csv',{type:'text/csv'}),
  new File([buildXlsx([{name:'Guestlist',rows}])],'guests.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),
 ]){
  const fixture=db()
  const response=await nativeGuestlistImport(fixture,event,request('/api/guestlist/import',form(file)))
  assert.equal(response.status,400)
  assert.equal((await response.json()).code,'guestlist_invalid_spots')
  assert.deepEqual(fixture.calls.map(call=>call.name),['upt_is_approved','upt_is_admin'])
 }
})

const sampleRichDocument=()=>new File(['%PDF-1.4\nSynthetic test document'],'fixture.pdf',{type:'application/pdf'})
const artistFromDocument={name:'DJ Fixture',type:'artist',spots:2,notes:null,drinks:' Water ',hospitality_notes:' Room '}
const writeNames=f=>f.calls.map(call=>call.name)
for(const [description,output] of [
 ['undecodable provider reply',{response:'not JSON'}],
 ['empty result',{response:{entries:[]}}],
 ['non-table result',{response:{entries:{name:'not a list'}}}],
 ['wrong sheet shape',[]],
 ['invalid name',{response:{entries:[artistFromDocument,{name:' ',type:'guest'}]}}],
 ['invalid count',{response:{entries:[artistFromDocument,{name:'Guest Fixture',type:'guest',spots:2.5}]}}],
 ['too many guest places',{response:{entries:[artistFromDocument,{name:'Guest Fixture',type:'guest',spots:101}]}}],
 ['notes assigned as a number',{response:{entries:[artistFromDocument,{name:'Guest Fixture',type:'guest',notes:10}]}}],
 ['unsupported added field',{response:{entries:[artistFromDocument,{name:'Guest Fixture',type:'guest',email:'guest@example.invalid'}]}}],
 ['too much booking text',{response:{entries:[artistFromDocument,{name:'Guest Fixture',type:'guest',hospitality_notes:'a'.repeat(3001)}]}}],
]){
 test('Rich guestlist rejects the entire batch after '+description,async()=>{
  const f=db()
  const provider={toMarkdown:async()=>({format:'text',data:'Fixture guest list and hospitality'}),run:async()=>output}
  const result=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(sampleRichDocument())),provider)
  assert.equal(result.status,400)
  assert.match((await result.json()).error,/geen geldige guestlist/)
  assert.deepEqual(writeNames(f),['upt_is_approved','upt_is_admin'])
 })
}
test('Rich guestlist keeps hospitality and drinks on the matched artist and defaults only an omitted count',async()=>{
 const f=db()
 const provider={toMarkdown:async()=>({format:'text',data:'Fixture guest list and hospitality'}),run:async()=>({
  entries:[artistFromDocument,{name:' Guest Fixture ',type:'guest',notes:' Front door '}],
 })}
 const result=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(sampleRichDocument())),provider)
 assert.equal(result.status,200)
 assert.deepEqual(writeNames(f),['upt_is_approved','upt_is_admin','upt_guestlist_import'])
 assert.deepEqual(f.calls.at(-1).args.p_entries,[
  {name:'DJ Fixture',type:'artist',spots:'2',notes:'',drinks:'Water',hospitality_notes:'Room'},
  {name:'Guest Fixture',type:'guest',spots:'1',notes:'Front door',drinks:'',hospitality_notes:''},
 ])
})

test('conflicting artist and guest names in CSV or Excel require correction before any import',async()=>{
 const rows=[['Artiest','Gast','Plaatsen'],['DJ One','','2'],['DJ Two','Other Guest','3']]
 for(const extension of ['csv','xlsx']){
  const file=matrix=>extension==='csv'?
   new File([matrix.map(row=>row.join(';')).join('\n')],'guests.csv',{type:'text/csv'}):
   new File([buildXlsx([{name:'Guestlist',rows:matrix}])],'guests.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
  const f=db()
  const rejected=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file(rows))))
  assert.equal(rejected.status,400,extension)
  assert.equal((await rejected.json()).code,'guestlist_conflicting_people')
  assert.deepEqual(f.calls.map(x=>x.name),['upt_is_approved','upt_is_admin'])
  const corrected=[...rows.slice(0,2),['DJ Two','','2'],['','Other Guest','1']]
  const retry=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file(corrected))))
  assert.equal(retry.status,200,extension)
  assert.equal(f.calls.filter(x=>x.name==='upt_guestlist_import').length,1)
  assert.deepEqual(f.calls.at(-1).args.p_entries.map(x=>[x.name,x.type,x.spots]),
   [['DJ One','artist','2'],['DJ Two','artist','2'],['Other Guest','guest','1']])
 }
})

test('empty templates and truncated spreadsheets cannot book any guest',async()=>{
 const xlsxType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 const rows=[['Naam','Plaatsen'],['Fictional guest','2']]
 const workbook=buildXlsx([{name:'Guestlist',rows}])
 for(const [file,message] of [
  [new File(['Naam,Plaatsen\n'],'template.csv',{type:'text/csv'}),/Geen bruikbare guestlistregels/],
  [new File([buildXlsx([{name:'Guestlist',rows:[rows[0]]}])],'template.xlsx',{type:xlsxType}),/Geen bruikbare guestlistregels/],
  [new File([workbook.slice(0,-12)],'unfinished.xlsx',{type:xlsxType}),/Ongeldig Excelbestand/],
 ]){
  const store=db()
  const response=await nativeGuestlistImport(store,event,request('/api/guestlist/import',form(file)))
  assert.equal(response.status,400,file.name)
  assert.match((await response.json()).error,message)
  assert.deepEqual(writeNames(store),['upt_is_approved','upt_is_admin'])
 }
})

test('temporary document conversion failure never submits an empty guestlist or guesses names',async()=>{
 for(const [provider,status] of [
  [undefined,503],
  [{run:async()=>assert.fail('no conversion is configured')},503],
  [{toMarkdown:async()=>({format:'text',data:'  '}),run:async()=>assert.fail('no source text is available')},400],
 ]){
  const store=db()
  const response=await nativeGuestlistImport(store,event,request('/api/guestlist/import',form(sampleRichDocument())),provider)
  assert.equal(response.status,status)
  assert.deepEqual(writeNames(store),['upt_is_approved','upt_is_admin'])
 }
 const store=db()
 const filename='event-guestlist.pdf'
 const file=new File(['%PDF-1.4\nSynthetic test document'],filename)
 const provider={
  toMarkdown:async(document)=>{
   assert.equal(document.name,filename)
   assert.equal(document.blob.type,'application/octet-stream')
   return {format:'text',data:'Fixture person: Alice Example'}
  },
  run:async(_model,input)=>{
   assert.match(input.messages[1].content,/Alice Example/)
   return {response:{entries:[null]}}
  }
 }
 const response=await nativeGuestlistImport(store,event,request('/api/guestlist/import',form(file)),provider)
 assert.equal(response.status,400)
 assert.match((await response.json()).error,/geen geldige guestlist/)
 assert.deepEqual(writeNames(store),['upt_is_approved','upt_is_admin'])
})

test('office spreadsheet imports cached cell values but never evaluates an uncalculated note or propagates a spreadsheet error',async()=>{
 // Static ExcelJS fixture, deflated ZIP with an absolute OOXML relationship,
 // decimal/hex Unicode references, French headers, sparse cells and one
 // cached numeric and one cached string formula. No ExcelJS needed at runtime.
 const workbook=Buffer.from(readFileSync(new URL('./fixtures/guestlist-office-cached-xlsx.base64',import.meta.url),'utf8'),'base64')
 const file=new File([workbook],'guest list from office.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
 const store=db()
 const response=await nativeGuestlistImport(store,event,request('/api/guestlist/import',form(file)))
 assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{inserted:3,duplicates:0,supplemented:0})
 const writes=store.calls.filter(x=>x.name==='upt_guestlist_import')
 assert.equal(writes.length,1)
 assert.deepEqual(writes[0].args,{p_event:event,p_source_document:file.name,p_entries:[
  {name:'Zoé Łukasz',type:'artist',spots:'2',notes:'',drinks:'Eau',hospitality_notes:'Préparation café'},
  {name:'Renée Example',type:'artist',spots:'1',notes:'',drinks:'Eau',hospitality_notes:'Montée à gauche'},
  {name:'Frank Example',type:'artist',spots:'3',notes:'Café',drinks:'Thé',hospitality_notes:''},
 ]})
})

test('guestlist import reconciles added, existing and supplemented rows without resending the atomic batch',async()=>{
 const names=['Fictional existing','Fictional added','Fictional supplemented']
 const upload=()=>new File(['Naam,Plaatsen\n'+names.map(x=>x+',2').join('\n')],'three guests.csv',{type:'text/csv'})
 for(const [data,status] of [
  [{inserted:1,duplicates:2,supplemented:1},200],
  [{inserted:0,duplicates:3,supplemented:3},200],
  [{inserted:1,duplicates:1,supplemented:1},502],
  [{inserted:2,duplicates:1,supplemented:2},502],
  [{inserted:1,duplicates:2,supplemented:'1'},502],
  [{inserted:1,duplicates:2,supplemented:-1},502],
  [{inserted:1,duplicates:2,supplemented:0.5},502],
  [[{inserted:1,duplicates:2,supplemented:1}],502],
 ]){
  const store=db();let writes=0
  const fixture={rpc(procedure,args){
   if(procedure!=='upt_guestlist_import')return store.rpc(procedure,args)
   const op={retry(enabled){assert.equal(enabled,false);return op},
    abortSignal(signal){
     assert.ok(signal instanceof AbortSignal)
     assert.equal(signal.aborted,false)
     writes++
     assert.equal(args.p_event,event)
     assert.deepEqual(args.p_entries.map(row=>row.name),names)
     return Promise.resolve({error:null,data})
    },
   }
   return op
  }}
  const response=await nativeGuestlistImport(fixture,event,request('/api/guestlist/import',form(upload())))
  assert.equal(response.status,status,JSON.stringify(data))
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  const body=await response.json()
  if(status===200)assert.deepEqual(body,data)
  else assert.match(body.error,/Controleer de guestlist vóór je het bestand opnieuw importeert/)
  assert.equal(writes,1)
 }
})

test('office spreadsheet accepts exactly 1000 guest records and refuses a longer or over-wide list before saving',async()=>{
 const type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 const label=['Naam','Plaatsen']
 const guests=Array.from({length:1002},(_,i)=>['Fictional guest '+(i+1),'1'])
 const sheets=[
  [[label,...guests.slice(0,1000)],200,null],
  [[label,...guests],400,/Maximaal 1000 regels/],
  [[label,['First guest','1',...Array(79).fill('extra form column')]],400,/te veel kolommen/],
 ]
 for(const [rows,status,error] of sheets){
  const store=db()
  const file=new File([buildXlsx([{name:'Guestlist',rows}])],'guest list.xlsx',{type})
  const response=await nativeGuestlistImport(store,event,request('/api/guestlist/import',form(file)))
  assert.equal(response.status,status)
  const writes=store.calls.filter(x=>x.name==='upt_guestlist_import')
  if(error){
   assert.match((await response.json()).error,error)
   assert.deepEqual(writes,[])
  }else{
   assert.deepEqual(await response.json(),{inserted:1000,duplicates:0,supplemented:0})
   assert.equal(writes.length,1)
   assert.equal(writes[0].args.p_entries.at(-1).name,'Fictional guest 1000')
  }
 }
})

test('Worker guestlist preserves ordinary accented identities and notes across localized spreadsheet conventions',async()=>{
 const rows=[
  ['\uFEFF\r\nNaam;;Plaatsen;Soort;Notities\r\n"Zoë; Plaats";unused;2;artiest;"Noot; ingang"',
   {name:'Zoë; Plaats',type:'artist',spots:'2',notes:'Noot; ingang',drinks:'',hospitality_notes:''}],
  ['Nom complet\tInvité\tNombre de places\tBoissons\tNotes en coulisses\nÉlodie\tElodie\t3\tEau\tÀ gauche',
   {name:'Élodie',type:'guest',spots:'3',notes:'',drinks:'Eau',hospitality_notes:'À gauche'}],
  ['Vollständiger Name,Anzahl der Plätze,Art,Getränke\nJürgen,4,Künstler,Wasser',
   {name:'Jürgen',type:'artist',spots:'4',notes:'',drinks:'Wasser',hospitality_notes:''}],
  ['Naam,Opmerkingen\nNora Example,Onthaal links',
   {name:'Nora Example',type:'guest',spots:'1',notes:'Onthaal links',drinks:'',hospitality_notes:''}],
  ['Naam,Opmerkingen\nNora Example,',
   {name:'Nora Example',type:'guest',spots:'1',notes:'',drinks:'',hospitality_notes:''}],
  ['Kari Example,performer,,Water,Desk,Backstage',
   {name:'Kari Example',type:'artist',spots:'1',notes:'Desk',drinks:'Water',hospitality_notes:'Backstage'}],
 ]
 for(const [content,row] of rows){
  const f=db()
  const file=new File([content],'guestlist.csv',{type:'text/csv'})
  const result=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)))
  assert.equal(result.status,200,content)
  assert.deepEqual(await result.json(),{inserted:1,duplicates:0,supplemented:0})
  assert.deepEqual(f.calls.filter(x=>x.name==='upt_guestlist_import').map(x=>x.args),[
   {p_event:event,p_source_document:'guestlist.csv',p_entries:[row]},
  ])
 }
})

test('document guestlist validates complete local extraction output before importing any of the recognized guests',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('Fixture extraction must never leave the test'))
 const guest={name:' Fictieve gast ',type:'guest',spots:1}
 const artist={name:' Fictional act ',type:'artist',spots:100,notes:null,drinks:' Water ',hospitality_notes:' Achteringang '}
 const accepted={entries:[guest,artist]}
 for(const [reply,status] of [
  [{response:JSON.stringify(accepted)},200],
  [accepted,200],
  [{...accepted,partial:true},400],
  [{response:JSON.stringify({...accepted,omitted_rows:2})},400],
  [{entries:{}},400],
  [{response:'Ingevoerd zonder JSON'},400],
  [{response:'[]'},400],
  [{entries:[]},400],
  [{entries:Array.from({length:1001},(_,i)=>({...guest,name:'Fictieve gast '+i}))},400],
  [{entries:[guest,{...artist,notes:'x'.repeat(2001)}]},400],
  [{entries:[guest,{...artist,drinks:'x'.repeat(3001)}]},400],
  [{entries:[guest,{...artist,hospitality_notes:'x'.repeat(3001)}]},400],
  [{entries:[guest,{...artist,drinks:10}]},400],
 ]){
  const f=db()
  const providerCalls=[]
  const result=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(sampleRichDocument())),{
   toMarkdown:async()=>{providerCalls.push('extract');return {format:'text',data:'Festival fixture door list'}},
   run:async(_model,input)=>{providerCalls.push('group');assert.equal(input.messages[1].content,'Festival fixture door list');return reply},
  })
  assert.equal(result.status,status)
  assert.deepEqual(providerCalls,['extract','group'])
  if(status===200){
   assert.deepEqual(await result.json(),{inserted:2,duplicates:0,supplemented:0})
   assert.deepEqual(f.calls.at(-1).args.p_entries,[
    {name:'Fictieve gast',type:'guest',spots:'1',notes:'',drinks:'',hospitality_notes:''},
    {name:'Fictional act',type:'artist',spots:'100',notes:'',drinks:'Water',hospitality_notes:'Achteringang'},
   ])
  }else{
   assert.match((await result.json()).error,/geen geldige guestlist/)
   assert.deepEqual(writeNames(f),['upt_is_approved','upt_is_admin'])
  }
 }
 assert.equal(network.mock.callCount(),0)
})

test('Worker guestlist imports valid namespace-qualified Office inline and shared cells in their original columns',async()=>{
 // Independently verified via OpenPyXL; the worksheet uses m: and shared strings use s:.
 const raw=readFileSync(new URL('./fixtures/guestlist-office-namespace-grid.base64',import.meta.url),'utf8')
 const file=new File([Buffer.from(raw,'base64')],'fictieve gastlijst.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
 const f=db()
 const response=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)))
 const result=await response.json()
 assert.equal(response.status,200,JSON.stringify(result))
 assert.deepEqual(result,{inserted:2,duplicates:0,supplemented:0})
 assert.deepEqual(f.calls.filter(call=>call.name==='upt_guestlist_import').map(call=>call.args),[{
  p_event:event,p_source_document:file.name,p_entries:[
   {name:"Élodie D'Hondt",type:'artist',spots:'2',notes:'Côté accueil — «salut» & entrée',drinks:'',hospitality_notes:''},
   {name:'Jürgen Example',type:'guest',spots:'1',notes:'',drinks:'',hospitality_notes:''},
  ],
 }])
})


test('SpreadsheetML tag normalization leaves text and unprefixed files unchanged',()=>{
 const prolog='<?xml version="1.0"?>'
 const xmlns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
 const metadata='<!-- A label <m:row> --><?fixture <m:c>?>'
 const content='<![CDATA[Fixture label <m:t>]]>&lt;m:t&gt;'
 const bare='<worksheet xmlns="'+xmlns+'"><row><c><t>'+content+'</t></c></row></worksheet>'
 assert.equal(normalizeSpreadsheetElementNames(bare),bare)
 const root='<m:worksheet xmlns:m="'+xmlns+'">'
 const wrong='<m:worksheet xmlns:m="http://fixture.invalid/unrelated"><m:row/></m:worksheet>'
 assert.equal(normalizeSpreadsheetElementNames(wrong),wrong)
 const input=prolog+metadata+root+'<m:row><m:c r="A1"><m:t>'+content+'</m:t></m:c><m:row/></m:row></m:worksheet>'
 const expected=prolog+metadata+root+'<row><c r="A1"><t>'+content+'</t></c><row/></row></m:worksheet>'
 assert.equal(normalizeSpreadsheetElementNames(input),expected)
})

test('Worker imports at most one thousand headerless guests from a local tab-delimited text file',async()=>{
 const names=Array.from({length:1001},(_,i)=>'Fictieve gast '+(i+1))
 const lines=names.map((name,i)=>name+'\t'+(i===0?'performer':'guest')+'\t'+(i===0?'100':'1'))
 for(const [count,status] of [[1000,200],[1001,400]]){
  const f=db()
  const file=new File([lines.slice(0,count).join('\r\n')],'gastlijst.TXT',{type:'text/plain'})
  const result=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)))
  assert.equal(result.status,status)
  if(status===200){
   assert.deepEqual(await result.json(),{inserted:1000,duplicates:0,supplemented:0})
   const [write]=f.calls.filter(call=>call.name==='upt_guestlist_import')
   assert.equal(write.args.p_event,event)
   assert.equal(write.args.p_source_document,'gastlijst.TXT')
   assert.deepEqual(write.args.p_entries.map(row=>row.name),names.slice(0,1000))
   assert.deepEqual(write.args.p_entries[0],{name:names[0],type:'artist',spots:'100',notes:'',drinks:'',hospitality_notes:''})
  }else{
   assert.match((await result.json()).error,/Maximaal 1000 regels/)
   assert.deepEqual(writeNames(f),['upt_is_approved','upt_is_admin'])
  }
 }
})

test('Worker rejects over-limit guestlist files whether or not multipart padding crosses the transport limit',async()=>{
 const normal='Naam,Plaatsen\nFictieve gast,2\n'
 for(const [size,status] of [[10_000_001,400],[10_262_145,413]]){
  const f=db()
  const file=new File([normal,' '.repeat(size-normal.length)],'large-guestlist.csv',{type:'text/csv'})
  const result=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)))
  assert.equal(result.status,status,String(size))
  assert.deepEqual(await result.json(),{error:'Bestand is groter dan 10 MB.'})
  assert.deepEqual(writeNames(f),['upt_is_approved','upt_is_admin'])
 }
 const f=db()
 const corrected=new File([normal],'corrected-guestlist.csv',{type:'text/csv'})
 const recovery=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(corrected)))
 assert.equal(recovery.status,200)
 assert.deepEqual(await recovery.json(),{inserted:1,duplicates:0,supplemented:0})
 assert.deepEqual(writeNames(f),['upt_is_approved','upt_is_admin','upt_guestlist_import'])
})

test('stalled local guestlist upload does not import part of a list and a fresh upload can succeed',async t=>{
 const controller=new AbortController(),started=Promise.withResolvers()
 let stopped=0
 const stream=new ReadableStream({
  pull(){started.resolve();return new Promise(()=>{})},
  cancel(){stopped++},
 },{highWaterMark:0})
 const f=db(),path='/api/guestlist/import'
 const input=new Request(origin+path,{method:'POST',duplex:'half',signal:controller.signal,headers:{
  Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'multipart/form-data; boundary=fixture',
 },body:stream})
 const pending=nativeGuestlistImport(f,event,input)
 await started.promise
 controller.abort()
 const result=await pending
 assert.equal(result.status,503)
 assert.equal((await result.json()).code,'guestlist_file_unreadable')
 assert.equal(stopped,1)
 assert.deepEqual(writeNames(f),['upt_is_approved','upt_is_admin'])
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('Plain text import is local'))
 const corrected=new File(['Naam\tPlaatsen\nFictieve gast\t4'],'guestlist.txt',{type:'text/plain'})
 const recovered=await nativeGuestlistImport(f,event,request(path,form(corrected)))
 assert.equal(recovered.status,200)
 assert.deepEqual(await recovered.json(),{inserted:1,duplicates:0,supplemented:0})
 assert.equal(f.calls.at(-1).args.p_entries[0].spots,'4')
 assert.equal(network.mock.callCount(),0)
})

test('Worker guestlist respects workbook sheet order when the first declared sheet is not sheet1',async()=>{
 // A standard OOXML workbook (verified by OpenPyXL) with named workbook and
 // relationship namespaces; the workbook lists sheet2 before sheet1.
 const raw=readFileSync(new URL('./fixtures/guestlist-office-ordered-prefixed.base64',import.meta.url),'utf8')
 const file=new File([Buffer.from(raw,'base64')],'fictieve gastlijst.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
 const f=db()
 const response=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)))
 assert.equal(response.status,200)
 assert.deepEqual(f.calls.filter(call=>call.name==='upt_guestlist_import').map(call=>call.args),[{
  p_event:event,p_source_document:file.name,p_entries:[
   {name:'Mina Example',type:'guest',spots:'4',notes:'Stage accueil',drinks:'',hospitality_notes:''},
  ],
 }])
})

test('declared guestlist worksheet survives ordinary XML spacing and never falls back from an incomplete workbook',async()=>{
 const fixtures=JSON.parse(readFileSync(new URL('./fixtures/guestlist-declared-sheet-variants.json',import.meta.url),'utf8'))
 const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 const fields={type:'guest',spots:'3',notes:'Side door',drinks:'',hospitality_notes:''}
 for(const [scenario,archive] of Object.entries(fixtures)){
  const store=db()
  const file=new File([Buffer.from(archive,'base64')],'guest list.xlsx',{type:mime})
  const response=await nativeGuestlistImport(store,event,request('/api/guestlist/import',form(file)))
  const expected=scenario.endsWith('formatting')?'Fixture opening act':scenario==='short exporter template'?'Fixture legacy fallback':null
  const body=await response.json()
  assert.equal(response.status,expected?200:400,scenario+' '+JSON.stringify(body))
  if(expected){
   assert.deepEqual(body,{inserted:1,duplicates:0,supplemented:0})
   assert.deepEqual(store.calls.at(-1),{name:'upt_guestlist_import',args:{p_event:event,
    p_source_document:'guest list.xlsx',p_entries:[{name:expected,...fields}]}})
  }else{
   assert.match(body.error,/Excel-werkblad|geen werkblad/)
   assert.deepEqual(writeNames(store),['upt_is_approved','upt_is_admin'])
  }
 }
})

test('guestlist import keeps displayed text without appending Excel pronunciation guides',async t=>{
 const fixtures=JSON.parse(readFileSync(new URL('./fixtures/guestlist-office-phonetic-variants.json',import.meta.url),'utf8'))
 for(const [scenario,archive] of Object.entries(fixtures)){
  await t.test(scenario,async()=>{
   const file=new File([Buffer.from(archive,'base64')],'fictieve gastlijst.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
   const store=db()
   const response=await nativeGuestlistImport(store,event,request('/api/guestlist/import',form(file)))
   assert.equal(response.status,200)
   assert.deepEqual(await response.json(),{inserted:2,duplicates:0,supplemented:0})
   const writes=store.calls.filter(call=>call.name==='upt_guestlist_import')
   assert.equal(writes.length,1)
   assert.deepEqual(writes[0].args.p_entries,[
    {name:'山田 太郎',type:'artist',spots:'2',notes:'Côté accueil — «salut» & entrée',drinks:'',hospitality_notes:''},
    {name:'鈴木 花子',type:'guest',spots:'1',notes:'',drinks:'',hospitality_notes:''},
   ])
  })
 }
})

test('Worker imports the declared first Strict Excel sheet and rejects ambiguous or mismatched relationships before writing',async t=>{
 const sheet="http://purl.oclc.org/ooxml/spreadsheetml/main"
 const strict="http://purl.oclc.org/ooxml/officeDocument/relationships"
 const transitional="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
 const pack="http://schemas.openxmlformats.org/package/2006/relationships"
 for(const scenario of ["strict relationship","wrong relationship type","two relationship IDs"])await t.test(scenario,async()=>{
  const zip=new BriefingZipFixture()
  const ambiguity=scenario==="two relationship IDs"?' legacy:id="second"':""
  zip.file("xl/workbook.xml",`<x:workbook xmlns:x="${sheet}" xmlns:k="${strict}" xmlns:legacy="${transitional}"><x:sheets><x:sheet name="Gasten" k:id="first"${ambiguity}/></x:sheets></x:workbook>`)
  const rel=scenario==="wrong relationship type"?transitional:strict
  zip.file("xl/_rels/workbook.xml.rels",`<Relationships xmlns="${pack}"><Relationship Id="first" Target="worksheets/guests.xml" Type="${rel}/worksheet"/><Relationship Id="second" Target="worksheets/sheet1.xml" Type="${transitional}/worksheet"/></Relationships>`)
  for(const [path,name] of [["guests","Mina Fixture"],["sheet1","Niet importeren"]])
   zip.file(`xl/worksheets/${path}.xml`,`<x:worksheet xmlns:x="${sheet}"><x:sheetData><x:row><x:c t="inlineStr"><x:is><x:t>Naam</x:t></x:is></x:c></x:row><x:row><x:c t="inlineStr"><x:is><x:t>${name}</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>`)
  const file=new File([await zip.generateAsync({type:"uint8array"})],"strict.xlsx",{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})
  const store=db()
  const response=await nativeGuestlistImport(store,event,request("/api/guestlist/import",form(file)))
  const writes=store.calls.filter(row=>row.name==="upt_guestlist_import")
  if(scenario==="strict relationship"){
   assert.equal(response.status,200)
   assert.equal(writes.length,1)
   assert.deepEqual(writes[0].args.p_entries.map(row=>row.name),["Mina Fixture"])
  }else{
   assert.equal(response.status,400)
   assert.match((await response.json()).error,/Ongeldig Excel-werkblad/)
   assert.deepEqual(writes,[])
  }
 })
})

for(const [locale,artist,guest,count,notes] of [
 ['nl','Artiesten','Gasten','Aantal','Opmerkingen'],
 ['fr','Artistes','Invitées','Nombre de places','Remarques'],
 ['en','Artists','Guests','Spots','Notes'],
 ['de','Künstler','Gäste','Anzahl','Bemerkungen'],
]){
 test('Worker guestlist keeps both people from '+locale+' plural column labels',async()=>{
  const stored=db()
  const file=new File([[artist,guest,count,notes].join(';')+'\r\n'+
   'DJ Maré;;3;Early arrival\r\n;Élodie Test;2;At the door\r\n'],
   locale+'-guests.csv',{type:'text/csv'})
  const result=await nativeGuestlistImport(stored,event,request('/api/guestlist/import',form(file)))
  assert.equal(result.status,200,await result.clone().text())
  assert.deepEqual(await result.json(),{inserted:2,duplicates:0,supplemented:0})
  assert.deepEqual(stored.calls.at(-1),{name:'upt_guestlist_import',args:{
   p_event:event,p_source_document:locale+'-guests.csv',p_entries:[
    {name:'DJ Maré',type:'artist',spots:'3',notes:'Early arrival',drinks:'',hospitality_notes:''},
    {name:'Élodie Test',type:'guest',spots:'2',notes:'At the door',drinks:'',hospitality_notes:''},
   ]
  }})
 })
}

test('localized guestlist uses an empty redundant alias without replacing a confirmed name or count',async()=>{
 const stored=db()
 const text='Naam;;Gast;Gasten;Plaatsen;Aantal;Notities\r\n' +
  'Élodie Test;unused;;Elodie Test;2;;At the door\r\n' +
  ';;Guest B;;;3;Second group\r\n'
 const result=await nativeGuestlistImport(stored,event,request('/api/guestlist/import',
  form(new File([text],'revised-list.csv',{type:'text/csv'}))))
 assert.equal(result.status,200,await result.clone().text())
 assert.deepEqual(stored.calls.at(-1).args.p_entries,[
  {name:'Élodie Test',type:'guest',spots:'2',notes:'At the door',drinks:'',hospitality_notes:''},
  {name:'Guest B',type:'guest',spots:'3',notes:'Second group',drinks:'',hospitality_notes:''},
 ])
})

for(const [heading,lines,code] of [
 ['Artists;Guests;Spots','An artist;Another person;2','guestlist_conflicting_people'],
 ['Nom;Invités;Places','Élodie Test;Another person;2','guestlist_name_mismatch'],
 ['Gasten;Guest;Plaatsen','Élodie Test;Another person;2','guestlist_duplicate_column'],
]){
 test('plural guestlist headers reject contradictory rows atomically: '+code,async()=>{
  const stored=db()
  const file=new File([heading+'\r\n'+lines+'\r\n'],'needs-correction.csv',{type:'text/csv'})
  const result=await nativeGuestlistImport(stored,event,request('/api/guestlist/import',form(file)))
  assert.equal(result.status,400,await result.clone().text())
  assert.equal((await result.json()).code,code)
  assert.deepEqual(stored.calls.map(x=>x.name),['upt_is_approved','upt_is_admin'])
 })
}

for(const [name,reply,status] of [
 ['database explicitly refused the selected event',()=>Promise.resolve({data:null,error:{code:'P0001'}}),400],
 ['connection was lost before the receipt',()=>Promise.reject(new Error('connection closed')),502],
 ['the response included an unavailable database result',()=>Promise.resolve({data:null,error:{code:'57014'}}),502],
]){
 test('guestlist import does not retry when '+name,async()=>{
  const stored=db()
  const attempts=[]
  const fixture={rpc(procedure,args){
   if(procedure!=='upt_guestlist_import')return stored.rpc(procedure,args)
   const op={retry(enabled){assert.equal(enabled,false);return op},abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    attempts.push(args)
    return reply()
   }}
   return op
  }}
  const file=new File(['Gasten;Aantal\r\nÉlodie Test;2\r\n'],'result.csv',{type:'text/csv'})
  const result=await nativeGuestlistImport(fixture,event,request('/api/guestlist/import',form(file)))
  assert.equal(result.status,status,await result.clone().text())
  if(status===502)assert.match((await result.json()).error,/Controleer de guestlist vóór je het bestand opnieuw importeert/)
  assert.equal(attempts.length,1)
  assert.equal(attempts[0].p_event,event)
  assert.deepEqual(attempts[0].p_entries.map(row=>[row.name,row.spots]),[['Élodie Test','2']])
 })
}

for(const [locale,detail,separator] of [
 ['nl','Backstage',';'],['fr','Remarques',';'],['en','Notes',','],['de','Notizen','\t'],
]){
 test('Worker does not mistake an ordinary '+locale+' note for the header of a positional guestlist',async()=>{
  for(const [spots,status] of [['2',200],['2.5',400]]){
   const f=db()
   const rows=[['Romy Fixture','',spots,'Water',detail],['Second Fixture','Artist','1','','Confirmed']]
   const file=new File([rows.map(row=>row.join(separator)).join('\r\n')],locale+'-positions.csv',{type:'text/csv'})
   const result=await nativeGuestlistImport(f,event,request('/api/guestlist/import',form(file)))
   assert.equal(result.status,status,await result.clone().text())
   if(status===400){
    assert.equal((await result.json()).code,'guestlist_invalid_spots')
    assert.deepEqual(f.calls.map(call=>call.name),['upt_is_approved','upt_is_admin'])
   }else{
    assert.deepEqual(await result.json(),{inserted:2,duplicates:0,supplemented:0})
    assert.deepEqual(f.calls.at(-1).args.p_entries,[
     {name:'Romy Fixture',type:'guest',spots:'2',drinks:'Water',notes:detail,hospitality_notes:''},
     {name:'Second Fixture',type:'artist',spots:'1',drinks:'',notes:'Confirmed',hospitality_notes:''},
    ])
   }
  }
 })
}

test('Worker imports ordinary UTF-16 Excel XML alongside UTF-8 parts without changing guest names',async t=>{
 const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 const spreadsheet='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
 const links='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
 const pack='http://schemas.openxmlformats.org/package/2006/relationships'
 const workbook=`<workbook xmlns="${spreadsheet}" xmlns:r="${links}"><sheets><sheet name="Signed guest list" sheetId="2" r:id="primary"/></sheets></workbook>`
 const relationship=`<Relationships xmlns="${pack}"><Relationship Id="primary" Target="worksheets/guests.xml" Type="${links}/worksheet"/></Relationships>`
 const shared=`<sst xmlns="${spreadsheet}"><si/><si><r><t>Élodie</t></r><r><t xml:space="preserve"> 山田</t></r></si><si><t>Côté accueil 🎟️</t></si></sst>`
 const worksheet=`<worksheet xmlns="${spreadsheet}"><sheetData>
  <row r="1"><c r="A1" t="inlineStr"><is><t>Invités</t></is></c><c r="B1" t="inlineStr"><is><t>Places</t></is></c><c r="C1" t="inlineStr"><is><t>Remarques</t></is></c></row>
  <row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>3</v></c><c r="C2" t="s"><v>2</v></c></row>
  <row r="3"><c r="A3" t="inlineStr"><is><t>Jürgen 🥁</t></is></c><c r="B3"><v>1</v></c></row>
 </sheetData></worksheet>`
 const entries=[
  {name:'Élodie 山田',type:'guest',spots:'3',notes:'Côté accueil 🎟️',drinks:'',hospitality_notes:''},
  {name:'Jürgen 🥁',type:'guest',spots:'1',notes:'',drinks:'',hospitality_notes:''},
 ]
 function encodeXml(text,encoding){
  if(encoding==='utf8')return Buffer.from('<?xml version="1.0" encoding="UTF-8"?>'+text,'utf8')
  const raw=Buffer.from('<?xml version="1.0" encoding="UTF-16"?>'+text,'utf16le')
  return encoding==='le'?Buffer.concat([Buffer.from([0xff,0xfe]),raw]):Buffer.concat([Buffer.from([0xfe,0xff]),raw.swap16()])
 }
 async function fileFor(encodings,zipCompression,truncate=false){
  const zip=new BriefingZipFixture()
  for(const [index,[name,body]] of [
   ['xl/workbook.xml',workbook],['xl/_rels/workbook.xml.rels',relationship],
   ['xl/sharedStrings.xml',shared],['xl/worksheets/guests.xml',worksheet],
  ].entries()){
   const bytes=encodeXml(body,encodings[index])
   zip.file(name,truncate&&index===3?bytes.subarray(0,-1):bytes)
  }
  return new File([await zip.generateAsync({type:'uint8array',compression:zipCompression})],'regional-guests.xlsx',{type:mime})
 }
 for(const [label,encodings,compression] of [
  ['standard UTF-8',['utf8','utf8','utf8','utf8'],'DEFLATE'],
  ['all little-endian XML',['le','le','le','le'],'STORE'],
  ['all big-endian XML',['be','be','be','be'],'DEFLATE'],
  ['mixed workbook, link, string and worksheet encodings',['utf8','be','le','be'],'DEFLATE'],
 ])await t.test(label,async()=>{
  const stored=db()
  const file=await fileFor(encodings,compression)
  const response=await nativeGuestlistImport(stored,event,request('/api/guestlist/import',form(file)))
  assert.equal(response.status,200,await response.clone().text())
  assert.deepEqual(await response.json(),{inserted:2,duplicates:0,supplemented:0})
  assert.deepEqual(stored.calls.filter(call=>call.name==='upt_guestlist_import'),[
   {name:'upt_guestlist_import',args:{p_event:event,p_source_document:file.name,p_entries:entries}},
  ])
 })
 await t.test('a truncated UTF-16 worksheet never imports a partial row, and a fresh selection works',async()=>{
  const stored=db()
  const encodings=['be','utf8','le','le']
  const broken=await fileFor(encodings,'DEFLATE',true)
  const result=await nativeGuestlistImport(stored,event,request('/api/guestlist/import',form(broken)))
  assert.equal(result.status,400)
  assert.equal((await result.json()).code,'guestlist_invalid_worksheet')
  assert.deepEqual(stored.calls.map(call=>call.name),['upt_is_approved','upt_is_admin'])
  const fresh=await fileFor(encodings,'DEFLATE')
  const recovered=await nativeGuestlistImport(stored,event,request('/api/guestlist/import',form(fresh)))
  assert.equal(recovered.status,200)
  assert.deepEqual(stored.calls.at(-1).args.p_entries,entries)
 })
})

test('Worker Excel guest counts preserve numeric values and never treat checkboxes as seats', async t=>{
 const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 const sheetNs='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
 async function send(countCell,noteCell='<c r="C2" t="inlineStr"><is><t>Reminder</t></is></c>'){
  const zip=new BriefingZipFixture()
  zip.file('xl/worksheets/sheet1.xml',`<worksheet xmlns="${sheetNs}"><sheetData>
   <row r="1"><c r="A1" t="inlineStr"><is><t>Naam</t></is></c><c r="B1" t="inlineStr"><is><t>Plaatsen</t></is></c><c r="C1" t="inlineStr"><is><t>Notities</t></is></c></row>
   <row r="2"><c r="A2" t="inlineStr"><is><t>Mina Fixture</t></is></c>${countCell}${noteCell}</row>
  </sheetData></worksheet>`)
  const file=new File([await zip.generateAsync({type:'uint8array',compression:'DEFLATE'})],'counts.xlsx',{type:mime})
  const stored=db()
  const response=await nativeGuestlistImport(stored,event,request('/api/guestlist/import',form(file)))
  return {response,calls:stored.calls}
 }
 await t.test('boolean cells and cached boolean calculations need a numeric correction',async()=>{
  for(const payload of ['<v>1</v>','<v>0</v>','<f>A2&lt;&gt;&quot;&quot;</f><v>1</v>']){
   const {response,calls}=await send('<c r="B2" t="b">'+payload+'</c>')
   assert.equal(response.status,400,await response.clone().text())
   assert.equal((await response.json()).code,'guestlist_invalid_spots')
   assert.deepEqual(calls.map(x=>x.name),['upt_is_approved','upt_is_admin'])
  }
 })
 await t.test('Excel numeric formatting still records the exact whole seat count and keeps boolean notes',async()=>{
  for(const payload of ['<v>2.00</v>','<v>2E+0</v>','<f>1+1</f><v>+2.0</v>']){
   const {response,calls}=await send('<c r="B2">'+payload+'</c>','<c r="C2" t="b"><v>1</v></c>')
   assert.equal(response.status,200,await response.clone().text())
   assert.deepEqual(calls.at(-1).args.p_entries,[{name:'Mina Fixture',type:'guest',spots:'2',notes:'true',drinks:'',hospitality_notes:''}])
  }
 })
 await t.test('noninteger numbers and textual numeric formatting stay invalid as a count',async()=>{
  for(const cell of ['<c r="B2" t="n"><v>2.5</v></c>','<c r="B2" t="inlineStr"><is><t>2.0</t></is></c>']){
   const {response,calls}=await send(cell)
   assert.equal(response.status,400)
   assert.equal((await response.json()).code,'guestlist_invalid_spots')
   assert.deepEqual(calls.map(x=>x.name),['upt_is_approved','upt_is_admin'])
  }
 })
})

import {registerGuestlistWorkbookChartCases,registerGuestlistWorkbookLiteralTextCases} from '../../tests/helpers/guestlist-workbook-chart-cases.mjs'
registerGuestlistWorkbookChartCases(test,guestlistDeclaredWorksheetRows,nativeGuestlistXlsx)
registerGuestlistWorkbookLiteralTextCases(test,guestlistDeclaredWorksheetRows,nativeGuestlistXlsx)
