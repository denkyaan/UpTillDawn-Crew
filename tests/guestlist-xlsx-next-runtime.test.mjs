import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire,registerHooks} from 'node:module'
import {readFile} from 'node:fs/promises'
import ExcelJS from 'exceljs'
import {guestlistWorkbookLiteralTextFixture} from './helpers/guestlist-workbook-chart-cases.mjs'

const event='11111111-1111-4111-8111-111111111111'
const origin='https://crew.uptilldawn.workers.dev'
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

test('signed Guestlist import reads ordinary XLSX and quoted CSV without moving data between columns',async()=>{
 const lock=JSON.parse(await readFile(new URL('../package-lock.json',import.meta.url),'utf8'))
 const rootRequire=createRequire(import.meta.url)
 const fromExcel=createRequire(rootRequire.resolve('exceljs'))
 assert.equal(fromExcel('unzipper/package.json').version,lock.packages['node_modules/unzipper'].version)
 assert.match(lock.packages['node_modules/unzipper'].version,/^0\.12\.(?:[4-9]|[1-9]\d+)$/)
 const next=new URL('../app/api/guestlist/import/route.ts',import.meta.url)
 const worker=new URL('../modern/src/api/native-original-guestlist.ts',import.meta.url)
 const lib=new URL('../lib/',import.meta.url)
 const bridge=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
 const hooks=registerHooks({resolve(id,context,nextResolve){
  if(context.parentURL!==next.href&&context.parentURL!==worker.href)return nextResolve(id,context)
  if(id==='@/lib/supabase/crew-server')return bridge('export const createClient=async()=>globalThis.__guestlistSpreadsheetDb')
  if(id==='@opennextjs/cloudflare')return bridge('export const getCloudflareContext=()=>{if(globalThis.__guestlistSpreadsheetContextUnavailable)throw Error("private fixture context");return {env:{AI:globalThis.__guestlistSpreadsheetAI}}}')
  if(id==='@/lib/upload-security'||id.endsWith('/lib/upload-security.ts'))
   return bridge('export const validateUploadSecurity=async(file)=>globalThis.__guestlistSpreadsheetScan(file)')
  if(id.startsWith('@/lib/'))return nextResolve(new URL(id.slice(6)+'.ts',lib).href,context)
  if(id.endsWith('/guestlist-delimited'))return nextResolve(new URL('events/guestlist-delimited.ts',lib).href,context)
  return nextResolve(id,context)
 }})
 const [{POST},{nativeGuestlistImport}]=await Promise.all([import(next.href),import(worker.href)]).finally(()=>hooks.deregister())
 const fileName='guestlist-test.xlsx',writes=[]
 let validated=false,approved=true,expectedFileName=fileName,expectedMime=mime
 let receipt={inserted:1,duplicates:0,supplemented:0},dbFailure=null,accessFailure=false,receiptError=null
 globalThis.__guestlistSpreadsheetScan=async file=>{assert.equal(file.name,expectedFileName);assert.equal(file.type,expectedMime);validated=true}
 globalThis.__guestlistSpreadsheetDb={
  auth:{getUser:async()=>({data:{user:{id:event}}})},
  async rpc(name,input){
   if(name==='upt_is_approved')return {data:approved}
   if(name==='upt_is_admin')return accessFailure?{data:null,error:{message:'private credential lookup error'}}:{data:true}
   assert.equal(name,'upt_guestlist_import')
   assert.equal(validated,true)
   writes.push(input)
   if(dbFailure==='transport')throw Error('private fixture write error')
   if(dbFailure)return {data:null,error:{code:dbFailure,message:'private fixture database error'}}
   return {data:receipt,error:receiptError}
  },
 }
 const workbook=new ExcelJS.Workbook()
 const worksheet=workbook.addWorksheet('Guestlist')
 worksheet.addRow(['Naam','Type','Plaatsen','Notitie'])
 worksheet.addRow(['Fictieve gast','gast',2,'Geen echte gastgegevens'])
 const bytes=await workbook.xlsx.writeBuffer()
 const request=(content=bytes,signal,duplicate)=>{
  const body=new FormData()
  body.set('event_id',event)
  body.set('file',new File([content],expectedFileName,{type:expectedMime}))
  if(duplicate==='event_id')body.append('event_id','22222222-2222-4222-8222-222222222222')
  if(duplicate==='file')body.append('file',body.get('file'))
  return new Request(origin+'/api/guestlist/import',{method:'POST',headers:{origin},body,signal})
 }
 try{
  const actorRead=globalThis.__guestlistSpreadsheetDb.auth.getUser
  const accessRpc=globalThis.__guestlistSpreadsheetDb.rpc
  let releaseIdentity,markStarted,lateAccess=0
  const identityStarted=new Promise(resolve=>{markStarted=resolve})
  globalThis.__guestlistSpreadsheetDb.auth.getUser=()=>new Promise(resolve=>{releaseIdentity=resolve;markStarted()})
  globalThis.__guestlistSpreadsheetDb.rpc=(...args)=>{lateAccess++;return accessRpc(...args)}
  const abandoned=new AbortController()
  const interruptedRequest=request(bytes,abandoned.signal)
  const pending=POST(interruptedRequest)
  await identityStarted
  abandoned.abort()
  let observer
  try{
   const interrupted=await Promise.race([pending,new Promise(resolve=>{observer=setTimeout(()=>resolve(null),75)})])
   assert.ok(interrupted,'a closed upload must not keep waiting for identity')
   assert.equal(interrupted.status,503)
   assert.equal((await interrupted.json()).code,'guestlist_access_unavailable')
   assert.equal(interruptedRequest.bodyUsed,false)
  }finally{
   clearTimeout(observer)
   releaseIdentity({data:{user:{id:event}}})
   await pending
   globalThis.__guestlistSpreadsheetDb.auth.getUser=actorRead
   globalThis.__guestlistSpreadsheetDb.rpc=accessRpc
  }
  assert.equal(lateAccess,0)
  for(const [status,expected] of [[0,503],[503,503],[401,401]]){
   const req=request()
   globalThis.__guestlistSpreadsheetDb.auth.getUser=async()=>({data:{user:null},error:{status,message:'fixture internal auth error'}})
   const result=await POST(req)
   assert.equal(result.status,expected)
   assert.equal(req.bodyUsed,false)
   assert.equal(result.headers.get('cache-control'),'private, no-store')
   assert.doesNotMatch(await result.text(),/fixture internal auth error/)
  }
  globalThis.__guestlistSpreadsheetDb.auth.getUser=actorRead
  assert.equal(validated,false)
  assert.deepEqual(writes,[])
  for(const [label,submit] of [['Next',POST],['Main',req=>nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,req)]]){
   const started=Promise.withResolvers(),requestAbort=new AbortController()
   let bodyController,cancellations=0,observed
   const body=new ReadableStream({
    start(controller){bodyController=controller},
    pull(){started.resolve();return new Promise(()=>{})},
    cancel(){cancellations++},
   },{highWaterMark:0})
   const req=new Request(origin+'/api/guestlist/import',{method:'POST',
    headers:{origin,'Content-Type':'multipart/form-data; boundary=fixture-read'},
    body,duplex:'half',signal:requestAbort.signal})
   const pending=submit(req).then(response=>{observed=response})
   try{
    await started.promise
    requestAbort.abort()
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(observed?.status,503,label+' abandoned upload must stop immediately')
    assert.equal((await observed.json()).code,'guestlist_file_unreadable')
    assert.equal(cancellations,1)
    assert.equal(validated,false)
   }finally{
    try{bodyController.close()}catch{}
    await pending
   }
   assert.deepEqual(writes,[])
  }
  const wrongOrigin=new Request(origin+'/api/guestlist/import',{method:'POST',
   headers:{origin:'https://another.fixture.invalid'},body:new FormData()})
  assert.equal((await POST(wrongOrigin)).status,403)
  assert.equal(wrongOrigin.bodyUsed,false)
  assert.equal(validated,false)
  assert.deepEqual(writes,[])
  accessFailure=true
  const unavailableRequest=request()
  const unavailable=await POST(unavailableRequest)
  assert.equal(unavailable.status,503)
  const failure=await unavailable.json()
  assert.equal(failure.code,'guestlist_access_unavailable')
  assert.doesNotMatch(failure.error,/private credential/)
  assert.equal(unavailableRequest.bodyUsed,false)
  assert.equal(validated,false)
  assert.deepEqual(writes,[])
  accessFailure=false
  const result=await POST(request())
  assert.equal(result.status,200)
  assert.deepEqual(await result.json(),{inserted:1,duplicates:0,supplemented:0})
  assert.deepEqual(writes,[{p_event:event,p_source_document:fileName,p_entries:[{
   name:'Fictieve gast',type:'guest',spots:'2',notes:'Geen echte gastgegevens',drinks:'',hospitality_notes:'',
  }]}])
  expectedFileName='guestlist-test.csv';expectedMime='text/csv';validated=false
  const accented='Naam;Plaatsen;Notitie\nCafé Fixture;2;Après le concert'
  const windows1252=Uint8Array.from(accented,c=>c.charCodeAt(0))
  const preEncodingWrites=writes.length
  for(const [label,submit] of [['Next',POST],['Main',req=>nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,req)]]){
   for(const [fileName,media] of [['fictitious-people.csv','text/csv'],['fictitious-people.txt','text/plain']]){
    expectedFileName=fileName;expectedMime=media
    const before=writes.length
    {
     const result=await submit(request(windows1252))
     assert.equal(writes.length,before,label+' must not save names corrupted by decoding')
     assert.equal(result.status,400,label)
     assert.deepEqual(await result.json(),{error:'Sla het CSV- of tekstbestand op als UTF-8 en probeer opnieuw.'},label)
    }
    for(const input of [accented,'\uFEFF'+accented]){
     const result=await submit(request(input))
     assert.equal(result.status,200,label)
     assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:fileName,p_entries:[{
      name:'Café Fixture',type:'guest',spots:'2',notes:'Après le concert',drinks:'',hospitality_notes:'',
     }]},label)
    }
    assert.equal(writes.length,before+2,label)
   }
  }
  writes.splice(preEncodingWrites)
  expectedFileName='guestlist-test.csv';expectedMime='text/csv';validated=false
  const csv=await POST(request('Naam;Plaatsen;Notitie\r\n"Fictieve gast; Duo";2;"eerste\r\ntweede regel"'))
  assert.equal(csv.status,200)
  assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:expectedFileName,p_entries:[{
   name:'Fictieve gast; Duo',type:'guest',spots:'2',notes:'eerste\r\ntweede regel',drinks:'',hospitality_notes:'',
  }]})
  const malformed=await POST(request('Naam;Plaatsen\nFictieve gast;2\n"onafgesloten;1'))
  assert.equal(malformed.status,400)
  assert.match((await malformed.json()).error,/aanhalingstekens/)
  assert.equal(writes.length,2)
  for(const [label,submit] of [['Next',POST],['Main',request=>nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,request)]]){
   const beforeHeaders=writes.length
   const conflict=await submit(request('Naam;Naam;Plaatsen\nEnige gast;;1\nEerste naam;Andere naam;2'))
   assert.equal(conflict.status,400,label)
   assert.match((await conflict.json()).error,/Dubbele kolom/)
   assert.equal(writes.length,beforeHeaders,label)
   const people=await submit(request('Artiest;Gast;Plaatsen\nEnige artiest;;1\nAndere artiest;Fictieve gast;2'))
   assert.equal(people.status,400,label)
   assert.equal((await people.json()).code,'guestlist_conflicting_people',label)
   assert.equal(writes.length,beforeHeaders,label)
   for(const kind of ['Artiest','Gast']){
    const mismatch=await submit(request('Naam;'+kind+';Plaatsen\nEnige naam;Enige naam;1\nAndere naam;Verkeerde persoon;2'))
    assert.equal(mismatch.status,400,label)
    assert.equal((await mismatch.json()).code,'guestlist_name_mismatch',label)
    assert.equal(writes.length,beforeHeaders,label)
   }
   for(const [headers,values] of [
    ['Artiest;Soort;Plaatsen','Fictieve artiest;gast;2'],
    ['Gast;Type;Plaatsen','Fictieve gast;artist;2'],
    ['Artiste;Catégorie;Places','Fictieve artiest;invité;2'],
    ['Gast;Kategorie;Plätze','Fictieve gast;Künstler;2'],
   ]){
    const conflict=await submit(request(headers+'\n'+values))
    assert.equal(conflict.status,400,label+' contradictory person type')
    assert.equal((await conflict.json()).code,'guestlist_type_mismatch',label)
    assert.equal(writes.length,beforeHeaders,label)
   }
   const unambiguous=await submit(request('Naam;Naam;Plaatsen\nFictieve gast;;2'))
   assert.equal(unambiguous.status,200,label)
   assert.equal(writes.at(-1).p_entries[0].name,'Fictieve gast',label)
   receipt={inserted:2,duplicates:0,supplemented:0};validated=false
   const headerless=await submit(request('DJ Mira;artist;2;Water;Stage\nCrew Jade;gast;1;Tea;Entrance'))
   assert.equal(headerless.status,200,label)
   assert.deepEqual(await headerless.json(),receipt)
   assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:expectedFileName,p_entries:[
    {name:'DJ Mira',type:'artist',spots:'2',notes:'Stage',drinks:'Water',hospitality_notes:''},
    {name:'Crew Jade',type:'guest',spots:'1',notes:'Entrance',drinks:'Tea',hospitality_notes:''},
   ]},label)
   receipt={inserted:1,duplicates:0,supplemented:0};validated=false
   const labelled=await submit(request('Naam;Artiest\nDJ Mira;DJ Mira'))
   assert.equal(labelled.status,200,label)
   assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:expectedFileName,p_entries:[
    {name:'DJ Mira',type:'artist',spots:'1',notes:'',drinks:'',hospitality_notes:''},
   ]},label)
   for(const count of ['0','101','2.5','2,5','1e2','onbekend']){
    const before=writes.length
    const invalid=await submit(request('Naam;Plaatsen\nFictieve gast;1\nOnzeker aantal;'+count))
    assert.equal(writes.length,before,'Do not import the valid first row of a rejected batch')
    assert.equal(invalid.status,400,`${label}: ${count}`)
    assert.equal((await invalid.json()).code,'guestlist_invalid_spots')
   }
   const beforeAlias=writes.length
   const aliased=await submit(request('Naam;Plaatsen;Spots\nDubbel aantal;2;3'))
   assert.equal(aliased.status,400,label)
   assert.match((await aliased.json()).error,/Dubbele kolom/)
   assert.equal(writes.length,beforeAlias,label)
   const matching=await submit(request('Naam;Plaatsen;Spots\nEenzelfde aantal;2;2'))
   assert.equal(matching.status,200,label)
   assert.equal(writes.at(-1).p_entries[0].spots,'2')
   const beforePositional=writes.length
   const positional=await submit(request('Fictieve gast;guest;onbekend\nTweede gast;guest;1'))
   assert.equal(positional.status,400,label)
   assert.equal((await positional.json()).code,'guestlist_invalid_spots')
   assert.equal(writes.length,beforePositional,'Do not silently remove the invalid first guest')
   receipt={inserted:3,duplicates:0,supplemented:0}
   const valid=await submit(request('Naam;Plaatsen\nMinimum;1\nMaximum;100\nStandaard;'))
   assert.equal(valid.status,200,label)
   assert.deepEqual(writes.at(-1).p_entries.map(row=>row.spots),['1','100','1'])
   receipt={inserted:1,duplicates:0,supplemented:0}
   for(const duplicate of ['event_id','file']){
    validated=false
    const before=writes.length
    const response=await submit(request('Naam;Plaatsen\nFictieve gast;2',undefined,duplicate))
    assert.equal(response.status,400,label)
    assert.equal(validated,false,label)
    assert.equal(writes.length,before,label)
   }
   for(const invalidError of [undefined,false,0,'']){
    receiptError=invalidError
    const before=writes.length
    const response=await submit(request('Naam;Plaatsen\nFictieve gast;2'))
    assert.equal(response.status,502,label)
    assert.match((await response.json()).error,/niet bevestigd/i)
    assert.equal(writes.length,before+1,label)
   }
   receiptError=null
   for(const malformedReceipt of [null,{}, {inserted:1}, {inserted:'1',duplicates:0,supplemented:0},
    {inserted:0,duplicates:0,supplemented:0}, {inserted:1,duplicates:0,supplemented:1}]){
    receipt=malformedReceipt;validated=false
    const before=writes.length
    const result=await submit(request('Naam;Plaatsen\nFictieve gast;2'))
    assert.equal(result.status,502,label)
    assert.match((await result.json()).error,/controleer.*guestlist/i)
    assert.equal(writes.length,before+1,label)
   }
   receipt={inserted:0,duplicates:1,supplemented:1};validated=false
   const existing=await submit(request('Naam;Plaatsen\nFictieve gast;2'))
   assert.equal(existing.status,200,label)
   assert.deepEqual(await existing.json(),receipt)
   for(const [code,status] of [['transport',502],['PGRST000',502],['P0001',400]]){
    dbFailure=code;validated=false
    const before=writes.length
    const result=await submit(request('Naam;Plaatsen\nFictieve gast;2'))
    assert.equal(result.status,status,label)
    assert.equal((await result.text()).includes('private fixture'),false,label)
    assert.equal(writes.length,before+1,label)
   }
   dbFailure=null
  }
  const empty=new Request(origin+'/api/guestlist/import',{method:'POST',body:'not a form'})
  const malformedBody=await POST(empty)
  assert.equal(malformedBody.status,400)
  assert.deepEqual(await malformedBody.json(),{error:'Ongeldig importbestand.'})
  const blankBook=new ExcelJS.Workbook()
  blankBook.addWorksheet('Guestlist').addRow(['Naam','Plaatsen'])
  const blankBytes=await blankBook.xlsx.writeBuffer()
  const incorrectBook=new ExcelJS.Workbook()
  incorrectBook.addWorksheet('Guestlist').addRows([['Naam','Plaatsen'],['Fictieve gast',2],['Andere gast',2.5]])
  const incorrectBytes=await incorrectBook.xlsx.writeBuffer()
  for(const [label,submit] of [['Next',POST],['Main',req=>nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,req)]]){
   const before=writes.length
   for(const [name,type,data] of [
    ['empty.csv','text/csv','Naam;Plaatsen\n'],
    ['empty.txt','text/plain','Naam;Plaatsen\n'],
    ['empty.xlsx',mime,blankBytes],
   ]){
    expectedFileName=name;expectedMime=type;validated=false
    const response=await submit(request(data))
    assert.equal(response.status,400,label+' '+name)
    assert.deepEqual(await response.json(),{error:'Geen bruikbare guestlistregels gevonden.'},label+' '+name)
    assert.equal(validated,true)
    assert.equal(writes.length,before)
   }
   expectedFileName='incorrect.xlsx';expectedMime=mime;validated=false
   const invalid=await submit(request(incorrectBytes))
   assert.equal(invalid.status,400,label)
   assert.equal((await invalid.json()).code,'guestlist_invalid_spots')
   assert.equal(writes.length,before,label)
  }
  expectedFileName='fixture.pdf';expectedMime='application/pdf'
  const source='Fictieve artiest, 4 plaatsen. Geen echte gastgegevens.'
  const parsed={entries:[{name:'Fictieve artiest',type:'artist',spots:4,notes:null,drinks:null,hospitality_notes:null}]}
  const guest={name:' Fictieve gast 🪪 ',type:'guest',spots:100,notes:'  achteraan ',drinks:null,hospitality_notes:'  bel aan  '}
  const extraAIResults=new Map([
   ['trimmed-at-limit',{entries:[guest]}],
   ['one-place-minimum',{entries:[{...guest,spots:1}]}],
   ['zero-spots',{entries:[{...guest,spots:0}]}],
   ['over-capacity',{entries:[{...guest,spots:101}]}],
   ['fractional-spots',{entries:[{...guest,spots:1.5}]}],
   ['missing-rows',{}],
   ['non-list-rows',{entries:{first:guest}}],
   ['empty-list',{entries:[]}],
   ['too-many-rows',{entries:Array.from({length:1001},(_,i)=>({...guest,name:'Fictieve gast '+i}))}],
   ['invalid-row-shape',{entries:[null]}],
   ['array-row-shape',{entries:[[guest.name,guest.type,1]]}],
   ['unrecognized-metadata',{entries:[guest],summary:'Only expected entries are accepted'}],
   ['unrecognized-column',{entries:[{...guest,allergies:'fixture'}]}],
   ['missing-name',{entries:[{...guest,name:undefined}]}],
   ['oversized-name',{entries:[{...guest,name:'X'.repeat(241)}]}],
   ['object-notes',{entries:[{...guest,notes:{value:'not plain text'}}]}],
   ['oversized-notes',{entries:[{...guest,notes:'X'.repeat(2001)}]}],
   ['oversized-rider',{entries:[{...guest,drinks:'X'.repeat(3001)}]}],
   ['oversized-hospitality',{entries:[{...guest,hospitality_notes:'X'.repeat(3001)}]}],
  ])
  for(const name of ['Next','Main']){
   for(const scenario of ['good','plain-object','conversion-error','conversion-invalid','provider-down','model-down','invalid-model','missing-spots','invalid-type','text-spots','empty-entry','aborted',...extraAIResults.keys()]){
    const effects=[]
    const controller=new AbortController()
    const ai={
     toMarkdown:async (file,options)=>{
      effects.push('convert')
      assert.equal(file.name,expectedFileName)
      assert.equal(options.conversionOptions.pdf.metadata,false)
      if(scenario==='conversion-error')return {format:'error',error:'private fixture diagnostic'}
      if(scenario==='conversion-invalid')return {format:'text',data:{private:'fixture'}}
      if(scenario==='provider-down')throw Error('private fixture connection detail')
      if(scenario==='aborted')controller.abort()
      return [{format:'text',data:source}]
     },
     run:async (_model,input)=>{
      effects.push('model')
      assert.deepEqual(input.messages[1],{role:'user',content:source})
      if(scenario==='model-down')throw Error('private fixture model detail')
      if(extraAIResults.has(scenario))return {response:JSON.stringify(extraAIResults.get(scenario))}
      if(scenario==='invalid-model')return {response:'not valid JSON'}
      if(scenario==='missing-spots')return {entries:[{name:'Fictieve artiest',type:'artist'}]}
      if(scenario==='invalid-type')return {entries:[{...parsed.entries[0],type:['artist']}]}
      if(scenario==='text-spots')return {entries:[{...parsed.entries[0],spots:'4'}]}
      if(scenario==='empty-entry')return {entries:[{...parsed.entries[0],name:'   '}]}
      return scenario==='plain-object'?parsed:{response:JSON.stringify(parsed)}
     },
    }
    globalThis.__guestlistSpreadsheetAI=ai
    const before=writes.length
    receipt={inserted:1,duplicates:0,supplemented:0}
    const body=new FormData()
    body.set('event_id',event)
    body.set('file',new File(['%PDF-fake-local-only'],expectedFileName,{type:expectedMime}))
    const req=new Request(origin+'/api/guestlist/import',{method:'POST',headers:{origin},body,signal:controller.signal})
    const result=name==='Next'?await POST(req):await nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,req,ai)
    const ok=['good','plain-object','missing-spots','trimmed-at-limit','one-place-minimum'].includes(scenario)
    const temporary=['provider-down','model-down','aborted'].includes(scenario)
    assert.equal(result.status,ok?200:temporary?503:400,name+' '+scenario)
    assert.match(result.headers.get('cache-control'),/no-store/)
    assert.equal((await result.text()).includes('private fixture'),false)
    assert.deepEqual(effects,([ 'conversion-error','conversion-invalid','provider-down','aborted'].includes(scenario))?['convert']:['convert','model'])
    assert.equal(writes.length,before+(ok?1:0),name+' '+scenario)
    if(ok)assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:expectedFileName,
      p_entries:scenario==='trimmed-at-limit'||scenario==='one-place-minimum'?
       [{name:'Fictieve gast 🪪',type:'guest',spots:scenario==='trimmed-at-limit'?'100':'1',notes:'achteraan',drinks:'',hospitality_notes:'bel aan'}]:
       [{name:'Fictieve artiest',type:'artist',spots:scenario==='missing-spots'?'1':'4',notes:'',drinks:'',hospitality_notes:''}]})
   }
  }
  // Spreadsheet formatting should not turn actual names into "[object Object]".
  const styled=new ExcelJS.Workbook()
  const styledSheet=styled.addWorksheet('Guestlist')
  styledSheet.addRow([{richText:[{text:'Na',font:{bold:true}},{text:'am'}]},'Plaatsen','Notitie'])
  styledSheet.addRow([{richText:[{text:'Fictieve ',font:{italic:true}},{text:'Dupré & Co'}]},
   {formula:'1+1',result:2},{richText:[{text:'Podium '},{text:'links',font:{bold:true}}]}])
  styledSheet.addRow([{error:'#N/A'},1,'geen geldige naam'])
  styledSheet.addRow([{formula:'A20',result:{error:'#REF!'}},1,'geen geldige naam'])
  const styledBytes=await styled.xlsx.writeBuffer()
  const previousFileName=expectedFileName,previousMime=expectedMime,previousReceipt=receipt
  expectedFileName=fileName;expectedMime=mime
  receipt={inserted:1,duplicates:0,supplemented:0}
  for(const [label,submit] of [['Next',POST],['Main',req=>nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,req)]]){
   const before=writes.length
   const response=await submit(request(styledBytes))
   assert.equal(response.status,200,label)
   assert.equal(writes.length,before+1,label)
   assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:fileName,p_entries:[{
    name:'Fictieve Dupré & Co',type:'guest',spots:'2',notes:'Podium links',drinks:'',hospitality_notes:'',
   }]},label)
  }
  // A nonblank but unreadable count must not quietly become one.
  for(const count of [{error:'#REF!'},{formula:'1/0',result:{error:'#DIV/0!'}},{formula:'A42'},new Date('2026-12-20T12:00:00Z')]){
   const workbook=new ExcelJS.Workbook()
   const sheet=workbook.addWorksheet('Guestlist')
   sheet.addRow(['Naam','Plaatsen'])
   sheet.addRow(['Valide eerste gast',2])
   sheet.addRow(['Onzekere gast',count])
   const bytes=await workbook.xlsx.writeBuffer()
   for(const [label,submit] of [['Next',POST],['Main',req=>nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,req)]]){
    const before=writes.length
    const response=await submit(request(bytes))
    assert.equal(writes.length,before,label+' cannot write any row on a disputed count')
    assert.equal(response.status,400,label)
    assert.equal((await response.json()).code,'guestlist_invalid_spots',label)
   }
  }
  expectedFileName=previousFileName;expectedMime=previousMime;receipt=previousReceipt
  const confirmedWrites=writes.length
  globalThis.__guestlistSpreadsheetAI=undefined
  globalThis.__guestlistSpreadsheetContextUnavailable=true
  for(const [label,submit] of [['Next',POST],['Main',req=>nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,req)]]){
   const unconfigured=await submit(request('%PDF-fake-local-only'))
   assert.equal(unconfigured.status,503,label)
   assert.doesNotMatch(await unconfigured.text(),/private fixture context/)
   assert.equal(unconfigured.headers.get('cache-control'),'private, no-store')
   for(const [file,selectedEvent] of [[undefined,event],['dummy.txt',undefined]]){
    const body=new FormData()
    if(file)body.set('file',new File(['fixture'],file,{type:'text/plain'}))
    if(selectedEvent)body.set('event_id',selectedEvent)
    validated=false
    const invalid=await submit(new Request(origin+'/api/guestlist/import',{method:'POST',headers:{origin},body}))
    assert.equal(invalid.status,400,label)
    assert.match((await invalid.json()).error,/Evenement en bestand zijn verplicht/)
    assert.equal(validated,false,label)
   }
   expectedFileName='fixture.unsupported';expectedMime='application/octet-stream'
   const unsupported=await submit(request('fixture only'))
   assert.equal(unsupported.status,400,label)
   assert.match((await unsupported.json()).error,/Gebruik PDF.*XLSX.*CSV/)
   assert.equal(validated,false,label)
   expectedFileName='fixture.pdf';expectedMime='application/pdf'
   assert.equal(writes.length,confirmedWrites,label)
  }
  // Ordinary fixture spreadsheets whose local reads stall. A late read
  // must never result in a write once the operator left the screen.
  const scan=globalThis.__guestlistSpreadsheetScan
  for(const [fixtureFile,fixtureMime,method,data,answer] of [
   ['fixture.csv','text/csv','arrayBuffer','Naam,Type,Plaatsen\nTest gast,gast,1',new TextEncoder().encode('Naam,Type,Plaatsen\nTest gast,gast,1').buffer],
   [fileName,mime,'arrayBuffer',bytes,Uint8Array.from(bytes).buffer],
  ]){
   expectedFileName=fixtureFile;expectedMime=fixtureMime
   for(const [label,submit] of [['Next',POST],['Main',req=>nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,req)]]){
    const started=Promise.withResolvers(),release=Promise.withResolvers()
    globalThis.__guestlistSpreadsheetScan=async file=>{
     await scan(file)
     file[method]=()=>{started.resolve();return release.promise}
    }
    const navigation=new AbortController(),baseline=writes.length
    let response
    const pending=submit(request(data,navigation.signal)).then(result=>{response=result;return result})
    try{
     await started.promise
     navigation.abort()
     await new Promise(resolve=>setImmediate(resolve))
     assert.equal(response?.status,503,label+', a local '+method+' read must not hold the import open')
     const body=await response.json()
     assert.equal(body.code,'guestlist_file_unreadable')
     assert.match(body.error,/Selecteer het bestand opnieuw/)
     assert.equal(writes.length,baseline,label)
    }finally{
     release.resolve(answer)
     await pending
     globalThis.__guestlistSpreadsheetScan=scan
    }
    assert.equal(writes.length,baseline,label+', no write after a late read')
   }
  }
  // The actual import must preserve the columns an operator sees in each locale.
  receipt={inserted:1,duplicates:0,supplemented:0}
  const submitters=[POST,req=>nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,req)]
  const localized=[
   [['Naam','Soort','Aantal','Drank','Notitie','Backstage'],['Test Écho','Artiest',3,'Water','Note','Rust']],
   [['Name','Category','Quantity','Beverage','Remarks','Backstage notes'],['Test Écho','Performer',3,'Water','Note','Rust']],
   [['Nom','Catégorie','Nombre de places','Boissons','Remarques','Notes coulisses'],['Test Écho','Artiste',3,'Water','Note','Rust']],
   [['Name','Kategorie','Anzahl der Plätze','Getränke','Bemerkungen','Backstage-Notizen'],['Test Écho','Künstler',3,'Water','Note','Rust']],
  ]
  for(const [header,values] of localized){
   const book=new ExcelJS.Workbook()
   const sheet=book.addWorksheet('Fictief')
   sheet.addRow(header);sheet.addRow(values)
   const excel=await book.xlsx.writeBuffer()
   for(const [name,type,data] of [
    ['fixtures.csv','text/csv',header.join(';')+'\n'+values.join(';')],
    [fileName,mime,excel],
   ]){
    expectedFileName=name;expectedMime=type
    for(const submit of submitters){
     const result=await submit(request(data))
     assert.equal(result.status,200,header[0]+': '+await result.text())
     assert.deepEqual(writes.at(-1).p_entries,[{name:'Test Écho',type:'artist',spots:'3',drinks:'Water',notes:'Note',hospitality_notes:'Rust'}])
    }
   }
  }
  // Unusual but ordinary spreadsheet exports should preserve the display value.
  const formats=new ExcelJS.Workbook()
  const formatted=formats.addWorksheet('Fictieve gasten')
  formatted.addRow(['Naam','Plaatsen','Notitie','Backstage'])
  formatted.addRow([{text:'Gast van organisatie',hyperlink:'https://fixture.invalid/contact'},null,
   new Date('2026-03-01T00:00:00Z'),false])
  formatted.addRow([' ',' ',' ',' '])
  expectedFileName='formatted.xlsx';expectedMime=mime
  const formatResult=await POST(request(await formats.xlsx.writeBuffer()))
  assert.equal(formatResult.status,200)
  assert.deepEqual(writes.at(-1).p_entries,[{name:'Gast van organisatie',type:'guest',spots:'1',
   notes:'2026-03-01T00:00:00.000Z',drinks:'',hospitality_notes:'false'}])
  // Spreadsheet checkboxes and calculated booleans are not seat counts.
  for(const [label,value] of [['checked',true],['unchecked',false],['calculated',{formula:'1=1',result:true}]]){
   const book=new ExcelJS.Workbook()
   const sheet=book.addWorksheet('Fictieve gasten')
   sheet.addRow(['Naam','Plaatsen'])
   sheet.addRow(['Gast van organisatie',value])
   const bytes=await book.xlsx.writeBuffer()
   const priorWrites=writes.length
   for(const submit of submitters){
    const response=await submit(request(bytes))
    assert.equal(response.status,400,label)
    assert.equal((await response.json()).code,'guestlist_invalid_spots',label)
   }
   assert.equal(writes.length,priorWrites,label)
  }
  const ordered=Buffer.from(await readFile(new URL('../modern/tests/fixtures/guestlist-office-ordered-prefixed.base64',import.meta.url),'utf8'),'base64')
  expectedFileName='guestlist-logical-order.xlsx';expectedMime=mime
  const Zip=fromExcel('jszip')
  const beforeWrongManifest=writes.length
  for(const mode of ['unavailable relationship table','missing advertised worksheet']){
   const copy=await Zip.loadAsync(ordered)
   const relationshipFile='xl/_rels/workbook.xml.rels'
   if(mode==='unavailable relationship table')copy.remove(relationshipFile)
   else{
    const rels=await copy.file(relationshipFile).async('string')
    const missing=rels.replace('worksheets/sheet2.xml','worksheets/not-saved.xml')
    assert.notEqual(missing,rels)
    copy.file(relationshipFile,missing)
   }
   const response=await POST(request(await copy.generateAsync({type:'nodebuffer',compression:'DEFLATE'})))
   assert.equal(response.status,400,mode)
   assert.match((await response.json()).error,/Excel-werkblad|geen werkblad/i)
   assert.equal(writes.length,beforeWrongManifest,'Never substitute the available physical sheet1')
  }
  const orderedResponse=await POST(request(ordered))
  const orderedBody=await orderedResponse.json()
  assert.equal(orderedResponse.status,200,JSON.stringify(orderedBody))
  assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:expectedFileName,p_entries:[
   {name:'Mina Example',type:'guest',spots:'4',notes:'Stage accueil',drinks:'',hospitality_notes:''},
  ]})
  const strict=await Zip.loadAsync(ordered)
  for(const name of Object.keys(strict.files)){
   const part=strict.file(name)
   if(!part||!name.endsWith('.xml')&&!name.endsWith('.rels'))continue
   const xml=await part.async('string')
   strict.file(name, xml
    .replaceAll('http://schemas.openxmlformats.org/spreadsheetml/2006/main','http://purl.oclc.org/ooxml/spreadsheetml/main')
    .replaceAll('http://schemas.openxmlformats.org/officeDocument/2006/relationships','http://purl.oclc.org/ooxml/officeDocument/relationships'))
  }
  const strictFixture=await strict.generateAsync({type:'nodebuffer',compression:'DEFLATE'})
  for(const [label,submit] of [['Original',POST],['Worker',req=>nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,req)]]){
   const response=await submit(request(strictFixture))
   const body=await response.json()
   assert.equal(response.status,200,label+' '+JSON.stringify(body))
   assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:expectedFileName,p_entries:[
    {name:'Mina Example',type:'guest',spots:'4',notes:'Stage accueil',drinks:'',hospitality_notes:''},
   ]})
  }
  const emptyShared=await Zip.loadAsync(ordered)
  const sheetNs='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  emptyShared.file('xl/sharedStrings.xml',`<x:sst xmlns:x="${sheetNs}"><x:si/><x:si><x:r><x:t/></x:r><x:r><x:t>Zoë &amp; Nély</x:t></x:r></x:si><x:si><x:t>Artist</x:t></x:si></x:sst>`)
  emptyShared.file('xl/worksheets/sheet2.xml',`<worksheet xmlns="${sheetNs}"><sheetData>
   <row r="1"><c r="A1" t="inlineStr"><is><t>Naam</t></is></c><c r="B1" t="inlineStr"><is><t>Type</t></is></c></row>
   <row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="s"><v>2</v></c></row>
  </sheetData></worksheet>`)
  const emptySharedFixture=await emptyShared.generateAsync({type:'nodebuffer',compression:'DEFLATE'})
  for(const submit of submitters){
   const response=await submit(request(emptySharedFixture))
   assert.equal(response.status,200,await response.text())
   assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:expectedFileName,p_entries:[
    {name:'Zoë & Nély',type:'artist',spots:'1',notes:'',drinks:'',hospitality_notes:''},
   ]})
  }
  const preLiteralReceipt=receipt
  receipt={inserted:2,duplicates:0,supplemented:0}
  for(const named of [false,true]){
   const literal=await guestlistWorkbookLiteralTextFixture(named)
   const literalBytes=await literal.file.arrayBuffer()
   for(const submit of submitters){
    const beforeLiteral=writes.length
    const response=await submit(request(literalBytes))
    assert.equal(response.status,200,await response.text())
    assert.equal(writes.length,beforeLiteral+1)
    assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:expectedFileName,p_entries:literal.entries})
   }
  }
  receipt=preLiteralReceipt
  const prior=writes.length
  const withoutSheet=new ExcelJS.Workbook()
  expectedFileName='no-sheet.xlsx'
  const noSheet=await POST(request(await withoutSheet.xlsx.writeBuffer()))
  assert.equal(noSheet.status,400)
  assert.deepEqual(await noSheet.json(),{error:'Excelbestand bevat geen werkblad.'})
  expectedFileName='large.csv';expectedMime='text/csv'
  const fullList='Naam;Plaatsen\n'+Array.from({length:1001},(_,i)=>'Fixture gast '+(i+1)+';1').join('\n')
  const overRows=await POST(request(fullList))
  assert.equal(overRows.status,400)
  assert.deepEqual(await overRows.json(),{error:'Maximaal 1000 regels per import.'})
  const bytesOverLimit=await POST(request(Buffer.alloc(10_000_001,32)))
  assert.equal(bytesOverLimit.status,400)
  assert.deepEqual(await bytesOverLimit.json(),{error:'Bestand is groter dan 10 MB.'})
  const multipartOverLimit=await POST(request(Buffer.alloc(10_300_000,32)))
  assert.equal(multipartOverLimit.status,413)
  assert.deepEqual(await multipartOverLimit.json(),{error:'Bestand is groter dan 10 MB.'})
  assert.equal(writes.length,prior)
  const knownWrites=writes.length
  approved=false;validated=false
  assert.equal((await POST(request())).status,403)
  assert.equal(validated,false)
  assert.equal(writes.length,knownWrites)
 }finally{
  delete globalThis.__guestlistSpreadsheetDb
  delete globalThis.__guestlistSpreadsheetScan
  delete globalThis.__guestlistSpreadsheetAI
  delete globalThis.__guestlistSpreadsheetContextUnavailable
 }
})
