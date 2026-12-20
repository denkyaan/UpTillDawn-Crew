import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const route=new URL('../app/api/administration/ocr/route.ts',import.meta.url).href
const owner='11111111-1111-4111-8111-111111111111'
const origin='https://administration.fixture.invalid'
const endpoint=origin+'/api/administration/ocr'
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL!==route)return next(id,context)
 if(id==='next/server')return {url:'data:text/javascript,export const NextResponse=Response',shortCircuit:true}
 if(id==='@/lib/administration/access')return {
  url:'data:text/javascript,'+encodeURIComponent('export const administrationAccess=async()=>({ok:true,user:{id:'+JSON.stringify(owner)+'}});export const sameOrigin=request=>new URL(request.url).origin===request.headers.get("origin")'),
  shortCircuit:true,
 }
 if(id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {POST}=await import(route).finally(()=>hook.deregister())

const jpg=Buffer.from([255,216,255,224,1,2,3,4,255,217])
const makeForm=language=>{
 const data=new FormData()
 data.set('file',new File([jpg],'synthetic.jpg',{type:'image/jpeg'}))
 data.set('language',language)
 return data
}
const post=(body,options={})=>new Request(endpoint,{
 method:'POST',body,signal:options.signal,duplex:'half',
 headers:{origin,...options.headers},
})
function localProvider(t){
 const old=process.env.CLOUDMERSIVE_OCR_API_KEY
 process.env.CLOUDMERSIVE_OCR_API_KEY='fixture-only-not-a-real-key'
 t.after(()=>{if(old===undefined)delete process.env.CLOUDMERSIVE_OCR_API_KEY;else process.env.CLOUDMERSIVE_OCR_API_KEY=old})
 const requests=[]
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(String(url),'https://api.cloudmersive.com/ocr/photo/toText')
  assert.equal(init.method,'POST')
  const file=init.body.get('imageFile')
  assert.equal(file.name,'synthetic.jpg')
  assert.equal(file.type,'image/jpeg')
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),jpg)
  requests.push(init.headers.language)
  return Response.json({TextResult:'Synthetic extracted text',ConfidenceLevel:90})
 })
 return requests
}

for(const mode of ['upload timed out','navigation cancelled']){
 test('original OCR never reads a partial document after '+mode+'; retry is fresh',async t=>{
  const requests=localProvider(t)
  const entered=Promise.withResolvers(),controller=new AbortController()
  let cancelled=0
  const body=new ReadableStream({pull(){return new Promise(()=>{})},cancel(){cancelled++}})
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const request=post(body,{signal:controller.signal,headers:{'content-type':'multipart/form-data; boundary=fixture'}})
   const originalReader=request.body.getReader.bind(request.body)
   t.mock.method(request.body,'getReader',()=>{entered.resolve();return originalReader()})
   const first=POST(request)
   await entered.promise
   if(mode==='upload timed out')t.mock.timers.tick(20_000)
   else controller.abort()
   const stopped=await first
   assert.equal(stopped.status,413)
   assert.deepEqual(await stopped.json(),{error:'upload_too_large_or_invalid'})
   assert.equal(stopped.headers.get('cache-control'),'private, no-store')
   assert.equal(cancelled,1)
   assert.deepEqual(requests,[])
   const retried=await POST(post(makeForm('FRA')))
   assert.equal(retried.status,200)
   assert.equal((await retried.json()).reviewRequired,true)
   assert.deepEqual(requests,['FRA'])
  }finally{controller.abort()}
 })
}

test('original OCR refuses incomplete documents before it prepares a read, not as empty text',async t=>{
 const requests=localProvider(t)
 const incomplete=post('--fixture\r\n',{headers:{'content-type':'multipart/form-data; boundary=fixture'}})
 const invalidLanguage=post(makeForm('XYZ'))
 const missingPhoto=post(new FormData())
 for(const [request,status,message] of [
  [incomplete,413,'upload_too_large_or_invalid'],
  [invalidLanguage,422,'invalid_language'],
  [missingPhoto,422,'invalid_file'],
 ]){
  const failed=await POST(request)
  assert.equal(failed.status,status)
  assert.deepEqual(await failed.json(),{error:message})
 }
 assert.deepEqual(requests,[])
})
