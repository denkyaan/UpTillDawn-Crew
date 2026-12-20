import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {buildXlsx} from '../src/api/worker-xlsx.ts'
import {nativeBriefingMediaExtract} from '../src/api/native-briefing-media.ts'
import {nativeOriginalAdministrationOcr} from '../src/api/native-original-administration-ocr.ts'
import {nativeOriginalBriefingAnalyze} from '../src/api/native-original-briefing-analysis.ts'
import {assertBriefingMediaBehavior} from '../../tests/fixtures/briefing-media-behavior.mjs'

const origin='https://fixture.invalid'
const user='11111111-1111-4111-8111-111111111111'
const key='fixture-not-a-provider-key'
const form=(name,body,type,lang)=>{
 const data=new FormData()
 data.set('file',new File([body],name,{type}))
 if(lang)data.set('language',lang)
 return data
}
const request=(path,body,headers={})=>new Request(origin+path,{method:'POST',
 headers:{Origin:origin,'Sec-Fetch-Site':'same-origin',...headers},body})
const pc=(body,code=200)=>Response.json(body,{status:code})
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9lzzkAAAAASUVORK5CYII=','base64')
const pdf='%PDF-1.4\n%%EOF'
const ocrPath='/api/administration/ocr'
const briefingPath='/api/briefing-analyze'
const image=lang=>request(ocrPath,form('fixture.png',png,'image/png',lang))
const doc=()=>request(briefingPath,form('briefing.txt','Sound check at 16h.','text/plain'))
const db={rpc:async name=>{
 assert.equal(name,'upt_current_session_context')
 return {data:[{id:user,approved:true,account_blocked:false,effective_role:'responsible_lead'}],error:null}
}}
const enabled={UPT_ENABLE_EXTERNAL_BRIEFING_AI:'true',OPENAI_API_KEY:key}
async function hasResponse(response,status,body){
 assert.equal(response.status,status)
 assert.deepEqual(await response.json(),body)
}
function stub(t,answers){
 const requests=[]
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  const u=new URL(String(url))
  assert.ok(['api.cloudmersive.com','api.openai.com'].includes(u.hostname),'network must always be simulated')
  const index=requests.push({u,options})-1
  assert.ok(index<answers.length,'unexpected request '+u.pathname)
  const answer=answers[index]
  if(answer instanceof Error)throw answer
  return typeof answer==='function'?answer():answer
 })
 return requests
}

test('briefing media extracts a real embedded image from a valid workbook',async()=>{
 const bytes=await readFile(new URL('./fixtures/briefing-with-pixel.xlsx',import.meta.url))
 const response=await nativeBriefingMediaExtract(request('/api/briefing-extract-media',form(
  'briefing.xlsx',bytes,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')))
 assert.equal(response.status,200)
 const {images}=await response.json()
 assert.deepEqual(images,[{name:'image1.png',mimeType:'image/png',base64:png.toString('base64')}])
})

for(const lang of ['NLD','ENG','FRA','DEU'])test('OCR image uses selected language '+lang+' and returns a reviewable suggestion',async t=>{
 const calls=stub(t,[pc({TextResult:'  Sound check\r\n16:00  ',MeanConfidenceLevel:94,diagnostic:'omit'})])
 const result=await nativeOriginalAdministrationOcr(image(lang),user,key)
 await hasResponse(result,200,{text:'Sound check\n16:00',pages:1,confidence:94,provider:'cloudmersive',reviewRequired:true})
 assert.equal(result.headers.get('cache-control'),'private, no-store')
 assert.equal(calls.length,1)
 assert.equal(calls[0].u.pathname,'/ocr/photo/toText')
 assert.equal(calls[0].options.headers.language,lang)
 assert.equal(calls[0].options.body.get('imageFile').name,'fixture.png')
 assert.deepEqual(Buffer.from(await calls[0].options.body.get('imageFile').arrayBuffer()),png)
})
test('OCR begins a PDF job, resumes while pending, then returns normalized pages',async t=>{
 const waiting=()=>pc({AsyncJobID:'fixture-document-job',AsyncJobStatus:'STARTED'})
 const calls=stub(t,[waiting(),waiting(),pc({Successful:true,OcrPages:[
  {TextResult:' page 1 ',MeanConfidenceLevel:90},{TextResult:' page 2 ',MeanConfidenceLevel:86}]})])
 const result=await nativeOriginalAdministrationOcr(request(ocrPath,form('fixture.pdf',pdf,'application/pdf','NLD')),user,key)
 assert.equal(result.status,202)
 const {pending,token}=await result.json()
 assert.equal(pending,true)
 assert.equal(typeof token,'string')
 const poll=()=>request(ocrPath,undefined,{'x-ocr-job-token':token})
 await hasResponse(await nativeOriginalAdministrationOcr(poll(),user,key),202,{pending:true,token})
 await hasResponse(await nativeOriginalAdministrationOcr(poll(),user,key),200,{
  text:'page 1\n\npage 2',pages:2,confidence:88,provider:'cloudmersive',reviewRequired:true})
 assert.deepEqual(calls.map(x=>[x.options.method,x.u.pathname]),[
  ['POST','/ocr/pdf/toText'],['GET','/ocr/pdf/get-job-status'],['GET','/ocr/pdf/get-job-status']])
 assert.equal(calls[1].u.searchParams.get('AsyncJobID'),'fixture-document-job')
})
for(const [description,upstream,status,error] of [
 ['unreadable reply',()=>new Response('not json'),502,'ocr_invalid_or_oversized_response'],
 ['temporary quota',()=>pc({},429),503,'ocr_rate_limited'],
 ['unavailable provider',()=>pc({},503),503,'ocr_provider_unavailable'],
 ['network outage',()=>{throw Error('offline')},503,'ocr_provider_timeout_or_unavailable'],
 ['no text',()=>pc({TextResult:'    '}),422,'ocr_empty_or_invalid'],
])test('OCR image reports '+description+' without recording any result',async t=>{
 const calls=stub(t,[upstream])
 await hasResponse(await nativeOriginalAdministrationOcr(image('NLD'),user,key),status,{error})
 assert.equal(calls.length,1)
})
for(const [description,upload] of [
 ['rejected upload',()=>pc({},503)],
 ['unrecognized upload',()=>pc({id:'missing'})],
 ['network outage',()=>{throw Error('synthetic connection unavailable')}],
 ['unreadable response',()=>new Response('not json')],
])test('optional briefing fallback reports '+description+' without requesting analysis',async t=>{
 const calls=stub(t,[upload])
 await hasResponse(await nativeOriginalBriefingAnalyze(doc(),db,user,enabled),502,{error:'Bestand kon niet voor analyse worden voorbereid.'})
 assert.deepEqual(calls.map(x=>x.u.pathname),['/v1/files'])
})

for(const [description,response,status,body] of [
 ['formatted instructions',()=>pc({output:[{content:[{type:'output_text',text:'```json\n{"title":"  Sound check  ","instructions":"  Arrive at 16:00.  "}\n```'}]}]}),200,{title:'Sound check',instructions:'Arrive at 16:00.'}],
 ['unreadable instructions',()=>pc({output_text:'not-json'}),502,{error:'Documentanalyse kon niet worden verwerkt.'}],
 ['no returned text',()=>pc({output:[]}),502,{error:'Geen analyse ontvangen.'}],
 ['empty document result',()=>pc({output_text:'{"title":" ","instructions":""}'}),422,{error:'Geen leesbare briefingtekst gevonden.'}],
 ['unavailable inference',()=>pc({},503),502,{error:'Documentanalyse is mislukt.'}],
])test('optional briefing fallback releases temporary file after '+description,async t=>{
 const calls=stub(t,[pc({id:'file-fixture'}),response,pc({deleted:true})])
 await hasResponse(await nativeOriginalBriefingAnalyze(doc(),db,user,enabled),status,body)
 assert.deepEqual(calls.map(x=>[x.options.method,x.u.pathname]),[
  ['POST','/v1/files'],['POST','/v1/responses'],['DELETE','/v1/files/file-fixture']])
})

test('optional briefing upload bounds an independently stalled response body',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const started=Promise.withResolvers()
 let signal
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  assert.equal(new URL(String(url)).pathname,'/v1/files')
  signal=options.signal
  return new Response(new ReadableStream({pull(){
   started.resolve()
   return new Promise(()=>{})
  }}))
 })
 const result=nativeOriginalBriefingAnalyze(doc(),db,user,enabled)
 await started.promise
 t.mock.timers.tick(30_000)
 await hasResponse(await result,502,{error:'Bestand kon niet voor analyse worden voorbereid.'})
 assert.equal(signal.aborted,true)
 assert.equal(globalThis.fetch.mock.callCount(),1)
})

test('temporary-file cleanup is bounded and does not replace a successful analysis',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const started=Promise.withResolvers()
 const calls=[]
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  calls.push([new URL(String(url)).pathname,options.method])
  if(calls.length===1)return pc({id:'file-fixture'})
  if(calls.length===2)return pc({output_text:'{"title":"Sound check","instructions":"Arrive at 16:00."}'})
  started.resolve(options.signal)
  return new Promise(()=>{})
 })
 const result=nativeOriginalBriefingAnalyze(doc(),db,user,enabled)
 const signal=await started.promise
 t.mock.timers.tick(5_000)
 await hasResponse(await result,200,{title:'Sound check',instructions:'Arrive at 16:00.'})
 assert.equal(signal.aborted,true)
 assert.deepEqual(calls,[['/v1/files','POST'],['/v1/responses','POST'],['/v1/files/file-fixture','DELETE']])
})

test('stalled analysis times out and releases the known file without retrying inference',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const started=Promise.withResolvers()
 const calls=[]
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  calls.push([new URL(String(url)).pathname,options.method])
  if(calls.length===1)return pc({id:'file-fixture'})
  if(calls.length===2){
   started.resolve(options.signal)
   return new Promise(()=>{})
  }
  return pc({deleted:true})
 })
 const result=nativeOriginalBriefingAnalyze(doc(),db,user,enabled)
 const signal=await started.promise
 t.mock.timers.tick(60_000)
 await hasResponse(await result,502,{error:'Documentanalyse kon niet worden verwerkt.'})
 assert.equal(signal.aborted,true)
 assert.deepEqual(calls,[['/v1/files','POST'],['/v1/responses','POST'],['/v1/files/file-fixture','DELETE']])
})

test('briefing media distinguishes unreadable and oversized uploads without extracting a partial result',async t=>{
 const provider=t.mock.method(globalThis,'fetch',async()=>{throw Error('Document extraction must stay local')})
 const url='/api/briefing-extract-media'
 const headers={'Content-Type':'multipart/form-data; boundary=briefingfixture'}
 await hasResponse(await nativeBriefingMediaExtract(request(url,'incomplete local upload',headers)),
  400,{error:'Ongeldig of te groot briefingbestand.'})
 await hasResponse(await nativeBriefingMediaExtract(request(url,'incomplete local upload',
  {...headers,'Content-Length':'22000000'})),413,{error:'Ongeldig of te groot briefingbestand.'})
 assert.equal(provider.mock.callCount(),0)
})

test('briefing analysis distinguishes incomplete form data from an over-limit upload before using AI',async t=>{
 const requests=stub(t,[])
 const content={'Content-Type':'multipart/form-data; boundary=briefingfixture'}
 await hasResponse(await nativeOriginalBriefingAnalyze(request(briefingPath,'incomplete local upload',content),db,user,enabled),
  400,{error:'Ongeldig briefingbestand.'})
 await hasResponse(await nativeOriginalBriefingAnalyze(request(briefingPath,'incomplete local upload',
  {...content,'Content-Length':'22000000'}),db,user,enabled),413,{error:'Bestand is leeg of groter dan 20 MB.'})
 assert.equal(requests.length,0)
})

test('Worker briefing retains image order, cap and localized recovery for real Word and PowerPoint documents',async t=>{
 const calls=stub(t,[])
 await assertBriefingMediaBehavior(nativeBriefingMediaExtract)
 assert.deepEqual(calls,[])
})

test('OCR accepts a new supported upload after a request exceeded the streaming cap',async t=>{
 const limit=5*1024*1024+250_000
 let cancelled=false
 const stream=new ReadableStream({
  start(controller){controller.enqueue(new Uint8Array(limit));controller.enqueue(Uint8Array.of(1))},
  cancel(){cancelled=true}
 })
 const upload=new Request(origin+ocrPath,{method:'POST',duplex:'half',headers:{
  Origin:origin,'Content-Type':'multipart/form-data; boundary=fixture',
 },body:stream})
 const calls=stub(t,[pc({TextResult:'Subtotaal 12,40 EUR'})])
 await hasResponse(await nativeOriginalAdministrationOcr(upload,user,key),413,{error:'upload_too_large_or_invalid'})
 assert.equal(cancelled,true)
 assert.equal(calls.length,0)
 await hasResponse(await nativeOriginalAdministrationOcr(image('NLD'),user,key),200,{
  text:'Subtotaal 12,40 EUR',pages:1,confidence:null,provider:'cloudmersive',reviewRequired:true,
 })
 assert.equal(calls.length,1)
})

test('OCR requests a valid attachment and supported language before attempting OCR',async t=>{
 const calls=stub(t,[])
 const fileLimit=5*1024*1024
 const cases=[
  [request(ocrPath,'document'),415,'invalid_upload'],
  [request(ocrPath,'incomplete multipart form',{'Content-Type':'multipart/form-data; boundary=fixture'}),413,'upload_too_large_or_invalid'],
  [request(ocrPath,new FormData()),422,'invalid_file'],
  [request(ocrPath,form('short.png',png.subarray(0,7),'image/png','NLD')),422,'invalid_file'],
  [request(ocrPath,form('large.png',Buffer.alloc(fileLimit+1),'image/png','NLD')),422,'invalid_file'],
  [image(),422,'invalid_language'],
  [image('ESP'),422,'invalid_language'],
 ]
 for(const [req,status,error] of cases){
  await hasResponse(await nativeOriginalAdministrationOcr(req,user,key),status,{error})
 }
 assert.equal(calls.length,0)
})

test('OCR accepts an ordinary uppercase JPEG and retains readable PDF pages without inventing confidence',async t=>{
 const jpeg=Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9','hex')
 const calls=stub(t,[
  pc({TextResult:' Invoice\u0000\rSubtotal 12.40 EUR ',MeanConfidenceLevel:101}),
  pc({Successful:true,OcrPages:[
   null,{TextResult:' Reference: SAMPLE-01 ',MeanConfidenceLevel:-1},
   {TextResult:123,MeanConfidenceLevel:'95'},'invalid page',
   {TextResult:' Total: 12.40 EUR ',MeanConfidenceLevel:101},
  ]}),
 ])
 const upload=(name,body,type)=>request(ocrPath,form(name,body,type,'ENG'))
 await hasResponse(await nativeOriginalAdministrationOcr(upload('receipt.JPEG',jpeg,'image/jpeg'),user,key),200,{
  text:'Invoice\nSubtotal 12.40 EUR',pages:1,confidence:null,provider:'cloudmersive',reviewRequired:true,
 })
 assert.equal(calls[0].options.body.get('imageFile').type,'image/jpeg')
 assert.deepEqual(Buffer.from(await calls[0].options.body.get('imageFile').arrayBuffer()),jpeg)
 await hasResponse(await nativeOriginalAdministrationOcr(upload('invoice.PDF',pdf,'application/pdf'),user,key),200,{
  text:'Reference: SAMPLE-01\n\nTotal: 12.40 EUR',pages:3,confidence:null,provider:'cloudmersive',reviewRequired:true,
 })
 assert.equal(calls[1].options.body.get('imageFile').type,'application/pdf')
})

test('OCR does not turn empty or unsuccessful PDF analysis into a draft suggestion',async t=>{
 const calls=stub(t,[pc({Successful:false,OcrPages:[{TextResult:'Not confirmed'}]}),pc({OcrPages:[]}),
  pc({Successful:true,OcrPages:[{TextResult:' '}]}),pc([]),pc(null)])
 const req=()=>request(ocrPath,form('invoice.pdf',pdf,'application/pdf','DEU'))
 for(let i=0;i<4;i++){
  await hasResponse(await nativeOriginalAdministrationOcr(req(),user,key),422,{error:'ocr_pdf_unavailable_or_pending'})
 }
 await hasResponse(await nativeOriginalAdministrationOcr(req(),user,key),502,{error:'ocr_invalid_or_oversized_response'})
 assert.equal(calls.length,5)
})

test('OCR tells the operator when credentials need attention and retries only on a fresh upload',async t=>{
 const calls=stub(t,[pc({},401),pc({},403),pc({TextResult:'Confirmed OCR suggestion'})])
 for(const lang of ['FRA','ENG']){
  await hasResponse(await nativeOriginalAdministrationOcr(image(lang),user,key),503,{error:'ocr_invalid_credentials'})
 }
 await hasResponse(await nativeOriginalAdministrationOcr(image('NLD'),user,key),200,{
  text:'Confirmed OCR suggestion',pages:1,confidence:null,provider:'cloudmersive',reviewRequired:true,
 })
 assert.deepEqual(calls.map(x=>x.options.headers.language),['FRA','ENG','NLD'])
})

test('Worker distinguishes no embedded briefing pictures from a missing, empty, or duplicate workbook selection',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('Briefing media is local'))
 const target='/api/briefing-extract-media'
 const workbookType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 const textOnly=buildXlsx([{name:'Briefing',rows:[['Entrance','16:00'],['Setup','Room A']]}])
 for(const [selection,locale,status,payload] of [
  [new FormData(),'en',400,{error:'No file received.'}],
  [form('briefing.xlsx',new Uint8Array(),workbookType),'fr',400,{error:'Le fichier est vide ou dépasse 20 Mo.'}],
  [form('briefing.xlsx',textOnly,workbookType),'de',200,{images:[]}],
 ]){
  await hasResponse(await nativeBriefingMediaExtract(request(target,selection,{'Accept-Language':locale})),status,payload)
 }
 const duplicate=form('briefing.xlsx',textOnly,workbookType)
 duplicate.append('file',new File([textOnly],'second.xlsx',{type:workbookType}))
 await hasResponse(await nativeBriefingMediaExtract(request(target,duplicate,{
  Cookie:'uptilldawn-language=de','Accept-Language':'fr',
 })),400,{error:'Wähle pro Upload eine Briefingdatei aus.'})
 const text=form('briefing.txt','Drankkraam klaarzetten','text/plain')
 await hasResponse(await nativeBriefingMediaExtract(request(target,text)),200,{images:[]})
 assert.equal(network.mock.callCount(),0)
})

test('interrupted local briefing selection is not treated as an empty result, and a fresh selection works',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('Briefing media is local'))
 const target='/api/briefing-extract-media'
 const controller=new AbortController()
 const stream=new ReadableStream({pull(){return new Promise(()=>{})}})
 const input=new Request(origin+target,{method:'POST',duplex:'half',signal:controller.signal,headers:{
  Origin:origin,'Content-Type':'multipart/form-data; boundary=fixture','Accept-Language':'en',
 },body:stream})
 const pending=nativeBriefingMediaExtract(input)
 controller.abort()
 const interrupted=await pending
 await hasResponse(interrupted,408,{code:'briefing_upload_interrupted',error:'The upload was interrupted. Try uploading the file again.'})
 assert.equal(interrupted.headers.get('cache-control'),'private, no-store')
 const bytes=await readFile(new URL('./fixtures/briefing-with-pixel.xlsx',import.meta.url))
 const recovered=await nativeBriefingMediaExtract(request(target,form('briefing.xlsx',bytes,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')))
 await hasResponse(recovered,200,{images:[{name:'image1.png',mimeType:'image/png',base64:png.toString('base64')}]})
 assert.equal(network.mock.callCount(),0)
})

test('briefing media distinguishes standard Office previews without supported images from a readable embedded photo',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('Image preview must stay local'))
 const target='/api/briefing-extract-media'
 const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 const run=(bytes,name)=>nativeBriefingMediaExtract(request(target,form(name,bytes,mime)))
 const gifWorkbook=await readFile(new URL('./fixtures/briefing-ordinary-logo.xlsx',import.meta.url))
 const photoWorkbook=await readFile(new URL('./fixtures/briefing-ordinary-photo.xlsx',import.meta.url))
 const localChecklist=buildXlsx([{name:'Crew notes',rows:[['Load in','14:00'],['Sound check','16:00']]}])
 await hasResponse(await run(localChecklist,'crew-notes.xlsx'),200,{images:[]})
 // The workbook logo is a regular embedded GIF, which preview does not support.
 await hasResponse(await run(gifWorkbook,'crew-logo.xlsx'),200,{images:[]})
 // An uncompressed workbook retains its PNG and exposes a portable filename.
 await hasResponse(await run(photoWorkbook,'crew-photos.xlsx'),200,{
  images:[{name:'sc_ne.png',mimeType:'image/png',base64:png.toString('base64')}],
 })
 assert.equal(network.mock.callCount(),0)
})

test('empty Office exports report a localized size issue and allow an immediate local retry',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('This preview must remain local'))
 const target='/api/briefing-extract-media'
 const mimePrefix='application/vnd.openxmlformats-officedocument.'
 const inputs=[
  ['briefing-with-pixel.xlsx',mimePrefix+'spreadsheetml.sheet',1],
  ['briefing-six-images.docx',mimePrefix+'wordprocessingml.document',5],
  ['briefing-one-slide.pptx',mimePrefix+'presentationml.presentation',1],
 ]
 const errors={
  nl:'Bestand is leeg of groter dan 20 MB.',
  fr:'Le fichier est vide ou dépasse 20 Mo.',
  en:'The file is empty or larger than 20 MB.',
  de:'Die Datei ist leer oder größer als 20 MB.',
 }
 for(const [name,type,count] of inputs){
  const valid=await readFile(new URL('./fixtures/'+name,import.meta.url))
  for(const [locale,error] of Object.entries(errors)){
   const headers={Cookie:'other=fixture; uptilldawn-language='+locale,'Accept-Language':'nl'}
   await hasResponse(await nativeBriefingMediaExtract(request(target,form(name,'',type),headers)),400,{error})
   const result=await nativeBriefingMediaExtract(request(target,form(name,valid,type),headers))
   assert.equal(result.status,200)
   const {images}=await result.json()
   assert.equal(images.length,count)
   assert.ok(images.every(({name,base64})=>name&&base64))
  }
 }
 await hasResponse(await nativeBriefingMediaExtract(request(target,form('notes.txt','Crew plan','text/plain'))),200,{images:[]})
 assert.equal(network.mock.callCount(),0)
})
