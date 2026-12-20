import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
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
