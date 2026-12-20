import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire,registerHooks} from 'node:module'
import {crc32} from 'node:zlib'
import {readFile} from 'node:fs/promises'
import {nativeBriefingMediaExtract} from '../modern/src/api/native-briefing-media.ts'
import {nativeOriginalBriefingAnalyze} from '../modern/src/api/native-original-briefing-analysis.ts'
import {assertBriefingMediaBehavior} from './fixtures/briefing-media-behavior.mjs'

const ocrRoute=new URL('../app/api/administration/ocr/route.ts',import.meta.url).href
const mediaRoute=new URL('../app/api/briefing-extract-media/route.ts',import.meta.url).href
const analysisRoute=new URL('../app/api/briefing-analyze/route.ts',import.meta.url).href
const slot=Symbol.for('upt.administration.document.routes.fixture')
const doubles={
 '@/lib/administration/access':'administrationAccess,sameOrigin',
 '@/lib/supabase/crew-server':'createClient',
}
const hook=registerHooks({resolve(id,ctx,next){
 if([ocrRoute,mediaRoute,analysisRoute].includes(ctx.parentURL)){
  if(id==='next/server')return next('next/server.js',ctx)
  if(doubles[id])return {shortCircuit:true,url:'data:text/javascript,'+
   encodeURIComponent(doubles[id].split(',').map(name=>
    'export const '+name+'=(...args)=>globalThis[Symbol.for("upt.administration.document.routes.fixture")].'+name+'(...args)').join(';'))}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const [{POST:ocr},{POST:media},{POST:analysis}]=await Promise.all([import(ocrRoute),import(mediaRoute),import(analysisRoute)]).finally(()=>hook.deregister())
const origin='https://office.fixture.invalid'
const ocrPath='/api/administration/ocr'
const mediaPath='/api/briefing-extract-media'
const user='84000000-0000-4000-8000-000000000001'
const key='local-fixture-never-a-real-key'
const sheetType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9lzzkAAAAASUVORK5CYII=','base64')
const pdf='%PDF-1.4\n%%EOF'
const workbook=await readFile(new URL('../modern/tests/fixtures/briefing-with-pixel.xlsx',import.meta.url))
const request=(path,body,extra={})=>new Request(origin+path,{
 method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin',...extra},body,
})
function file(name,body,type,language){
 const form=new FormData()
 form.set('file',new File([body],name,{type}))
 if(language!==undefined)form.set('language',language)
 return form
}
const pic=language=>request(ocrPath,file('local.png',png,'image/png',language))
const sheet=()=>request(mediaPath,file('local.xlsx',workbook,sheetType))
const ok=(payload,status=200)=>Response.json(payload,{status})
async function expectJson(response,status,body){
 assert.equal(response.status,status)
 assert.deepEqual(await response.json(),body)
}
function fixture(t,opts={}){
 const calls=[]
 const actor={id:user,approved:true,account_blocked:false,effective_role:'responsible_lead'}
 globalThis[slot]={
  administrationAccess:async()=>opts.access??{ok:true,user:{id:user}},
  sameOrigin:req=>req.headers.get('origin')===origin,
  createClient:async()=>({
   auth:{getUser:async()=>({data:{user:opts.anonymous?null:{id:user}}})},
   rpc:async(name)=>{
    assert.equal(name,'upt_current_session_context')
    if(opts.sessionFailure==='throw')throw Error('Local session transport interruption')
    if(opts.sessionFailure==='error')return {data:null,error:{message:'Local session unavailable'}}
    return {data:Object.hasOwn(opts,'session')?opts.session:[actor],error:null}
   },
  }),
 }
 t.after(()=>delete globalThis[slot])
 const old=process.env.CLOUDMERSIVE_OCR_API_KEY
 if(opts.unconfigured)delete process.env.CLOUDMERSIVE_OCR_API_KEY
 else process.env.CLOUDMERSIVE_OCR_API_KEY=key
 t.after(()=>{if(old===undefined)delete process.env.CLOUDMERSIVE_OCR_API_KEY;else process.env.CLOUDMERSIVE_OCR_API_KEY=old})
 t.mock.method(globalThis,'fetch',async (input,settings)=>{
  const url=new URL(input)
  assert.equal(url.origin,'https://api.cloudmersive.com')
  assert.equal(settings.headers.Apikey,key)
  assert.equal(settings.cache,'no-store')
  assert.ok(settings.signal instanceof AbortSignal)
  const index=calls.push({url,settings})-1
  assert.ok(index<(opts.responses?.length??0),'no real or extra provider requests')
  const result=opts.responses[index]
  if(result instanceof Error)throw result
  return result
 })
 return calls
}
test('Next briefing confirms an actual valid workbook extraction matches Main Worker without provider traffic',async t=>{
 const calls=fixture(t)
 const expected={images:[{name:'image1.png',mimeType:'image/png',base64:png.toString('base64')}]}
 await expectJson(await media(sheet()),200,expected)
 await expectJson(await nativeBriefingMediaExtract(sheet()),200,expected)
 await expectJson(await media(request(mediaPath,file('local.txt','Simple instructions','text/plain'))),200,{images:[]})
 await expectJson(await media(request(mediaPath,file('local.xlsx','',sheetType))),400,{error:'Bestand is leeg of groter dan 20 MB.'})
 await expectJson(await media(request(mediaPath,file('local.xlsx','Not a workbook',sheetType))),400,{error:'Ongeldig of onveilig briefingbestand.'})
 await expectJson(await media(request(mediaPath,file('local.xlsx',workbook.subarray(0,100),sheetType))),422,{error:'Ingesloten afbeeldingen konden niet betrouwbaar worden uitgelezen.'})
 assert.deepEqual(calls,[])
})
test('Next briefing reports unreadable uploads without an unhandled server error and remains usable',async t=>{
 const calls=fixture(t)
 const error={error:'Ongeldig of te groot briefingbestand.'}
 await expectJson(await media(request(mediaPath,'unreadable',{ 'Content-Type':'text/plain' })),400,error)
 await expectJson(await media(request(mediaPath,'truncated',{ 'Content-Type':'multipart/form-data; boundary=not-present' })),400,error)
 const valid=await media(sheet())
 assert.equal(valid.status,200)
 assert.equal((await valid.json()).images.length,1)
 assert.deepEqual(calls,[])
})
test('Next briefing media does not extract on absent or unconfirmed role assignments',async t=>{
 fixture(t,{anonymous:true})
 await expectJson(await media(sheet()),401,{error:'Niet ingelogd.'})
})
test('Next briefing media treats a missing or incomplete session result as denied',async t=>{
 fixture(t,{session:null})
 await expectJson(await media(sheet()),403,{error:'Geen toegang.'})
})
for(const lang of ['NLD','ENG','FRA','DEU'])test('Next OCR returns a reviewable suggestion with locale '+lang,async t=>{
 const calls=fixture(t,{responses:[ok({TextResult:' Check\r\n16:00 ',MeanConfidenceLevel:90})]})
 const out=await ocr(pic(lang))
 assert.equal(out.headers.get('cache-control'),'private, no-store')
 await expectJson(out,200,{text:'Check\n16:00',pages:1,confidence:90,provider:'cloudmersive',reviewRequired:true})
 assert.equal(calls.length,1)
 assert.equal(calls[0].url.pathname,'/ocr/photo/toText')
 assert.equal(calls[0].settings.headers.language,lang)
 assert.deepEqual(Buffer.from(await calls[0].settings.body.get('imageFile').arrayBuffer()),png)
})
test('Next OCR exits before provider calls when unconfigured, or uses valid input only',async t=>{
 const calls=fixture(t,{unconfigured:true})
 await expectJson(await ocr(pic('NLD')),503,{error:'ocr_not_configured'})
 assert.deepEqual(calls,[])
})
test('Next OCR keeps a normal PDF job identity when resuming until the result is available',async t=>{
 const pending={AsyncJobID:'local-document-01',AsyncJobStatus:'STARTED'}
 const calls=fixture(t,{responses:[ok(pending),ok(pending),ok({Successful:true,OcrPages:[
  {TextResult:'page one',MeanConfidenceLevel:83},{TextResult:'page two',MeanConfidenceLevel:91},
 ]})]})
 const start=await ocr(request(ocrPath,file('local.pdf',pdf,'application/pdf','NLD')))
 assert.equal(start.status,202)
 const {token}=await start.json()
 assert.ok(token)
 const poll=()=>request(ocrPath,undefined,{'x-ocr-job-token':token})
 await expectJson(await ocr(poll()),202,{pending:true,token})
 await expectJson(await ocr(poll()),200,{text:'page one\n\npage two',pages:2,confidence:87,provider:'cloudmersive',reviewRequired:true})
 assert.deepEqual(calls.map(x=>[x.settings.method,x.url.pathname,x.url.searchParams.get('AsyncJobID')]),[
  ['POST','/ocr/pdf/toText',null],['GET','/ocr/pdf/get-job-status','local-document-01'],['GET','/ocr/pdf/get-job-status','local-document-01'],
 ])
})
for(const [title,response,status,error] of [
 ['provider credentials rejected',ok({},401),503,'ocr_invalid_credentials'],
 ['provider quota',ok({},429),503,'ocr_rate_limited'],
 ['unavailable provider',ok({},503),503,'ocr_provider_unavailable'],
 ['unreadable upstream result',new Response('incomplete'),502,'ocr_invalid_or_oversized_response'],
 ['no recognized text',ok({TextResult:' '}),422,'ocr_empty_or_invalid'],
 ['interruption',new Error('fixture connection interrupted'),503,'ocr_provider_timeout_or_unavailable'],
])test('Next OCR reports '+title+' without repeating the request',async t=>{
 const calls=fixture(t,{responses:[response]})
 await expectJson(await ocr(pic('NLD')),status,{error})
 assert.equal(calls.length,1)
})
test('Next OCR declines a missing document or unsupported language before upstream traffic',async t=>{
 const calls=fixture(t)
 await expectJson(await ocr(request(ocrPath,'plain',{'Content-Type':'text/plain'})),415,{error:'invalid_upload'})
 await expectJson(await ocr(pic('unsupported')),422,{error:'invalid_language'})
 await expectJson(await ocr(request(ocrPath,file('x.png','not a PNG payload','image/png','NLD'))),422,{error:'unsupported_file_format'})
 assert.deepEqual(calls,[])
})

for(const failure of ['throw','error'])test('briefing media and analysis return retryable unavailability before reading a file: '+failure,async t=>{
 const calls=fixture(t,{sessionFailure:failure})
 const body={error:'Toegang kon niet worden gecontroleerd.'}
 const mediaRequest=sheet()
 await expectJson(await media(mediaRequest),503,body)
 assert.equal(mediaRequest.bodyUsed,false)
 const analyzeRequest=request('/api/briefing-analyze',file('local.txt','Fictieve briefing','text/plain'))
 const client=await globalThis[slot].createClient()
 await expectJson(await nativeOriginalBriefingAnalyze(analyzeRequest,client,user,{}),503,body)
 assert.equal(analyzeRequest.bodyUsed,false)
 assert.deepEqual(calls,[])
})

for(const [name,path,run,locale,retryCopy] of [
 ['Next media',mediaPath,media,'nl',/opnieuw/],
 ['Worker media',mediaPath,nativeBriefingMediaExtract,'fr',/Réessayez/],
 ['Next analysis','/api/briefing-analyze',analysis,'en',/Try uploading/],
 ['Worker analysis','/api/briefing-analyze',async req=>nativeOriginalBriefingAnalyze(req,
  await globalThis[slot].createClient(),user,{UPT_ENABLE_EXTERNAL_BRIEFING_AI:'true',OPENAI_API_KEY:key}),'de',/erneut/],
]){
 test(name+' releases a partial briefing upload with no document or provider action',async t=>{
  const calls=fixture(t)
  const realTimer=globalThis.setTimeout
  for(const mode of ['abandoned','deadline']){
   const parent=new AbortController()
   let start,close,guard,cancelled=0
   const editing=new Promise(resolve=>{start=resolve})
   const body=new ReadableStream({
    start(controller){close=()=>controller.close()},
    pull(){start()},
    cancel(){cancelled++},
   },{highWaterMark:0})
   const clock=mode==='deadline'?t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>realTimer(fn,ms===45_000?20:ms,...args)):null
   try{
    const pending=run(new Request(origin+path,{
     method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'multipart/form-data; boundary=local-briefing','Accept-Language':locale,...(locale==='fr'?{Cookie:'uptilldawn-language=fr','Accept-Language':'nl'}:{})},
     body,signal:parent.signal,duplex:'half',
    }))
    await editing
    if(mode==='abandoned')parent.abort()
    const reply=await Promise.race([pending,new Promise(resolve=>{guard=realTimer(()=>resolve(null),300)})])
    clearTimeout(guard)
    if(!reply){close();await pending}
    assert.ok(reply,'partial document intake must not wait indefinitely')
    assert.equal(reply.status,408)
    assert.equal(reply.headers.get('cache-control'),'private, no-store')
    const result=await reply.json()
    assert.equal(result.code,'briefing_upload_interrupted')
    assert.match(result.error,retryCopy)
    assert.equal(result.images,undefined)
    assert.equal(result.title,undefined)
    assert.equal(cancelled,1)
    assert.deepEqual(calls,[])
   }finally{clock?.mock.restore()}
  }
 })
}

test('original briefing retains image order, cap and localized recovery for real Word and PowerPoint documents',async t=>{
 const calls=fixture(t)
 await assertBriefingMediaBehavior(media)
 await assertBriefingMediaBehavior(nativeBriefingMediaExtract)
 assert.deepEqual(calls,[])
})

test('both briefing analysis routes guide ordinary file-selection mistakes back to a safe local retry',async t=>{
 const calls=fixture(t)
 const path='/api/briefing-analyze'
 const client=await globalThis[slot].createClient()
 const oldEnabled=process.env.UPT_ENABLE_EXTERNAL_BRIEFING_AI,oldKey=process.env.OPENAI_API_KEY
 t.after(()=>{
  if(oldEnabled===undefined)delete process.env.UPT_ENABLE_EXTERNAL_BRIEFING_AI
  else process.env.UPT_ENABLE_EXTERNAL_BRIEFING_AI=oldEnabled
  if(oldKey===undefined)delete process.env.OPENAI_API_KEY
  else process.env.OPENAI_API_KEY=oldKey
 })
 delete process.env.UPT_ENABLE_EXTERNAL_BRIEFING_AI
 delete process.env.OPENAI_API_KEY
 const invalid=[
  [()=>request(path,'not a form'),400,'Ongeldig briefingbestand.'],
  [()=>request(path,new FormData()),400,'Geen bestand ontvangen.'],
  [()=>request(path,file('notes.txt','','text/plain')),400,'Bestand is leeg of groter dan 20 MB.'],
  [()=>request(path,file('notes.txt',Buffer.alloc(20*1024*1024+1,32),'text/plain')),400,'Bestand is leeg of groter dan 20 MB.'],
  [()=>request(path,file('schedule.ics','BEGIN:VCALENDAR\nEND:VCALENDAR','text/calendar')),415,'Dit bestandstype wordt niet ondersteund.'],
  [()=>request(path,file('schedule.xlsx','Workbook download was incomplete',sheetType)),400,'Ongeldig of onveilig briefingbestand.'],
  [()=>request(path,'',{'Content-Type':'multipart/form-data; boundary=fixture-notes','Content-Length':String(21*1024*1024)}),413,'Bestand is leeg of groter dan 20 MB.'],
 ]
 for(const invoke of [analysis,req=>nativeOriginalBriefingAnalyze(req,client,user,{})]){
  for(const [input,status,error] of invalid)await expectJson(await invoke(input()),status,{error})
  await expectJson(await invoke(request(path,file('notes.txt','Crew meeting at 19:00.','text/plain'))),503,
   {error:'Externe AI-analyse staat uit. Gebruik de lokale briefingimport.'})
 }
 process.env.UPT_ENABLE_EXTERNAL_BRIEFING_AI='true'
 for(const invoke of [analysis,req=>nativeOriginalBriefingAnalyze(req,client,user,{UPT_ENABLE_EXTERNAL_BRIEFING_AI:'true'})]){
  await expectJson(await invoke(request(path,file('notes.txt','Crew meeting at 19:00.','text/plain'))),503,
   {error:'Documentanalyse is niet geconfigureerd.'})
 }
 assert.deepEqual(calls,[])
 assert.equal(globalThis.fetch.mock.callCount(),0)
})

test('both briefing analysis routes leave documents unopened for a signed worker without an event lead role',async t=>{
 const calls=fixture(t,{session:[{id:user,approved:true,account_blocked:false,effective_role:'staff'}]})
 const client=await globalThis[slot].createClient()
 for(const invoke of [analysis,req=>nativeOriginalBriefingAnalyze(req,client,user,{})]){
  const upload=request('/api/briefing-analyze',file('notes.txt','Crew meeting at 19:00.','text/plain'))
  await expectJson(await invoke(upload),403,{error:'Geen toegang.'})
  assert.equal(upload.bodyUsed,false)
 }
 assert.deepEqual(calls,[])
})

test('both briefing media routes keep ordinary image-free inputs, oversized Office files and changed selections distinct',async t=>{
 const calls=fixture(t)
 const de={Cookie:'uptilldawn-language=de-BE','Accept-Language':'nl'}
 for(const handler of [media,nativeBriefingMediaExtract]){
  await expectJson(await handler(request(mediaPath,file('local.txt','Bring the stock manifest','text/plain'),de)),200,{images:[]})
  await expectJson(await handler(request(mediaPath,file('door-map.png',png,'image/png'),de)),200,{images:[]})
  await expectJson(await handler(request(mediaPath,file('unfinished.xlsx','',sheetType),de)),400,
   {error:'Die Datei ist leer oder größer als 20 MB.'})
  await expectJson(await handler(request(mediaPath,file('large.xlsx',Buffer.alloc(20*1024*1024+1,32),sheetType),de)),400,
   {error:'Die Datei ist leer oder größer als 20 MB.'})
  await expectJson(await handler(request(mediaPath,file('unfinished.xlsx','Incomplete spreadsheet attachment',sheetType),de)),400,
   {error:'Die Briefingdatei ist ungültig oder unsicher.'})
  await expectJson(await handler(request(mediaPath,'not a form',de)),400,
   {error:'Die Briefingdatei ist ungültig oder zu groß.'})
  await expectJson(await handler(request(mediaPath,'',{'Content-Type':'multipart/form-data; boundary=fixture-sheet',
   'Content-Length':String(21*1024*1024),...de})),413,{error:'Die Briefingdatei ist ungültig oder zu groß.'})
  await expectJson(await handler(sheet()),200,{images:[{name:'image1.png',mimeType:'image/png',base64:png.toString('base64')}]})
 }
 assert.deepEqual(calls,[])
 assert.equal(globalThis.fetch.mock.callCount(),0)
})

for(const [runtime,handler] of [['Next',media],['Worker',nativeBriefingMediaExtract]])
test(runtime+' briefing abandons a stalled Office file read and accepts a fresh file in the same form',async t=>{
 const calls=fixture(t)
 const stable={images:[{name:'image1.png',mimeType:'image/png',base64:png.toString('base64')}]}
 const base=File.prototype.arrayBuffer
 for(const [reason,locale,message] of [
  ['abort','fr','Le téléversement a été interrompu. Réessayez de téléverser le fichier.'],
  ['timeout','de','Der Upload wurde unterbrochen. Versuche, die Datei erneut hochzuladen.'],
 ]){
  const readStarted=Promise.withResolvers(),release=Promise.withResolvers()
  const transport=new AbortController()
  let reads=0,settled,body
  const blobRead=t.mock.method(File.prototype,'arrayBuffer',function(){
   if(this.name==='stalled-briefing.xlsx'){
    reads++
    readStarted.resolve()
    return release.promise
   }
   return base.call(this)
  })
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const upload=request(mediaPath,file('stalled-briefing.xlsx',workbook,sheetType),{
    Cookie:'uptilldawn-language='+locale,'Accept-Language':'nl',
   })
   const pending=handler(new Request(upload,{signal:transport.signal})).then(result=>{settled=result;return result})
   await readStarted.promise
   if(reason==='abort')transport.abort()
   else t.mock.timers.tick(6000)
   await new Promise(setImmediate)
   assert.equal(settled?.status,408,'the cancelled read must return before its bytes become available')
   assert.equal(settled.headers.get('cache-control'),'private, no-store')
   body=await settled.json()
   assert.deepEqual(body,{code:'briefing_upload_interrupted',error:message})
   release.resolve(Uint8Array.from(workbook).buffer)
   await pending
   assert.equal(reads,1)
  }finally{release.resolve(Uint8Array.from(workbook).buffer);blobRead.mock.restore();t.mock.timers.reset()}
  await expectJson(await handler(sheet()),200,stable)
 }
 assert.deepEqual(calls,[])
 assert.equal(globalThis.fetch.mock.callCount(),0)
})

test('briefing media keeps supported embedded images in ZIP order and skips entries outside each Office image budget',async t=>{
 const calls=fixture(t)
 const Zip=createRequire(createRequire(import.meta.url).resolve('exceljs'))('jszip')
 // Valid small PNGs with optional plain-text metadata allow exercising the
 // Office attachment budgets without requiring large images or a provider.
 function annotatedPng(mib){
  const payload=Buffer.alloc(mib*1024*1024,65)
  Buffer.from('Description\0').copy(payload)
  const type=Buffer.from('tEXt')
  const chunk=Buffer.concat([Buffer.alloc(4),type,payload,Buffer.alloc(4)])
  chunk.writeUInt32BE(payload.length)
  chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),chunk.length-4)
  return Buffer.concat([png.subarray(0,-12),chunk,png.subarray(-12)])
 }
 const tooLarge=annotatedPng(11)
 const standard=annotatedPng(7)
 const zip=new Zip()
 zip.file('xl/drawings/thumbnail.png',png)
 zip.file('xl/media/office-preview.svg','<svg xmlns="http://www.w3.org/2000/svg"/>')
 zip.file('xl/media/larger-attachment.png',tooLarge)
 zip.file('xl/media/room-planning.png',standard)
 zip.file('xl/media/access-map.PNG',standard)
 zip.file('xl/media/session-layout.png',standard)
 zip.file('xl/media/note étage.png',png,{compression:'STORE'})
 zip.file('xl/media/alternate.png',png)
 zip.file('xl/media/final.png',png)
 zip.file('xl/media/sixth-eligible.png',png)
 const bytes=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'})
 for(const handler of [media,nativeBriefingMediaExtract]){
  const result=await handler(request(mediaPath,file('planning.xlsx',bytes,sheetType)))
  assert.equal(result.status,200)
  const {images}=await result.json()
  assert.deepEqual(images.map(image=>image.name),['room-planning.png','access-map.PNG','note__tage.png','alternate.png','final.png'])
  for(const [index,image] of images.entries()){
   assert.equal(image.mimeType,'image/png')
   assert.deepEqual(Buffer.from(image.base64,'base64'),index<2?standard:png)
  }
 }
 assert.deepEqual(calls,[])
})

test('briefing media reports an office export beyond the configured archive entry budget, then accepts a fresh file',async t=>{
 const calls=fixture(t)
 const Zip=createRequire(createRequire(import.meta.url).resolve('exceljs'))('jszip')
 const zip=new Zip()
 for(let n=0;n<5001;n++)zip.file('xl/worksheets/sheet'+(n+1)+'.xml','<worksheet/>',{createFolders:false})
 const bytes=await zip.generateAsync({type:'uint8array',compression:'STORE'})
 const de={Cookie:'uptilldawn-language=de'}
 for(const handler of [media,nativeBriefingMediaExtract]){
  await expectJson(await handler(request(mediaPath,file('full-team-export.xlsx',bytes,sheetType),de)),422,
   {error:'Eingebettete Bilder konnten nicht zuverlässig gelesen werden.'})
  await expectJson(await handler(sheet()),200,{images:[{name:'image1.png',mimeType:'image/png',base64:png.toString('base64')}]})
 }
 assert.deepEqual(calls,[])
})
