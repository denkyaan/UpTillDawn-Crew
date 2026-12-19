import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const route=new URL('../app/api/briefing-analyze/route.ts',import.meta.url).href
const slot=Symbol.for('upt.legacy-briefing.fixture')
const fake='data:text/javascript,'+encodeURIComponent(
 'export const createClient=()=>globalThis[Symbol.for("upt.legacy-briefing.fixture")]()',
)
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===route&&id==='next/server')return next('next/server.js',ctx)
 if(ctx.parentURL===route&&id==='@/lib/supabase/crew-server')return {shortCircuit:true,url:fake}
 if(ctx.parentURL===route&&id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const {POST}=await import(route).finally(()=>hook.deregister())

const origin='https://crew.fixture.invalid'
const user={id:'11111111-1111-4111-8111-111111111111'}
const fileId='file-synthetic_123'
const defaultRole={id:user.id,approved:true,account_blocked:false,effective_role:'responsible_lead'}
const key='fictional-test-marker'
function doc(type='text/plain',name='briefing.txt',content='Soundcheck om 16:00.'){
 const form=new FormData()
 if(name)form.set('file',new File([content],name,{type}))
 return form
}
function request(body=doc(),{headers={},signal}={}){
 return new Request(origin+'/api/briefing-analyze',{method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin',...headers},body,signal})
}
const response=(body,status=200)=>Response.json(body,{status})
const uploaded=()=>response({id:fileId})
const result=()=>response({output_text:'{"title":"  Soundcheck  ","instructions":""}'})

function fixture(t,{enabled=true,configured=true,auth,session,answers=[],createFails=false}={}){
 for(const [name,value] of [['UPT_ENABLE_EXTERNAL_BRIEFING_AI',enabled?'true':undefined],['OPENAI_API_KEY',configured?key:undefined]]){
  const prior=process.env[name]
  if(value===undefined)delete process.env[name];else process.env[name]=value
  t.after(()=>{if(prior===undefined)delete process.env[name];else process.env[name]=prior})
 }
 const callers=[],requests=[]
 globalThis[slot]=async()=>{
  callers.push('create')
  if(createFails)throw Error('fixture unavailable')
  return {
   auth:{getUser:async()=>{callers.push('auth');return auth??{data:{user},error:null}}},
   rpc:async name=>{callers.push(name);return session??{data:[defaultRole],error:null}},
  }
 }
 t.after(()=>delete globalThis[slot])
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const parsed=new URL(url)
  const index=requests.push({path:parsed.pathname,...options})-1
  assert.equal(parsed.origin,'https://api.openai.com')
  assert.equal(options.headers.Authorization,'Bearer '+key)
  assert.ok(index<answers.length,'unexpected provider call')
  assert.ok(options.signal instanceof AbortSignal)
  return answers[index](options)
 })
 return {callers,requests}
}
const pathOf=({method,path})=>method+' '+path

for(const [name,options,expected] of [
 ['cross-site origin',{headers:{Origin:'https://elsewhere.fixture.invalid'}},403],
 ['cross-site navigation metadata',{headers:{'Sec-Fetch-Site':'same-site'}},403],
])test('legacy briefing rejects '+name+' before reading auth or content',async t=>{
 const f=fixture(t)
 assert.equal((await POST(request(doc(),options))).status,expected)
 assert.deepEqual(f.callers,[])
 assert.deepEqual(f.requests,[])
})

for(const [name,options,code] of [
 ['no actor',{auth:{data:{user:null}}},401],
 ['unavailable auth',{auth:{data:{user:null},error:{status:503}}},503],
 ['unsigned lookup',{createFails:true},503],
 ['rejected scope',{session:{error:{code:'503'}}},503],
 ['broken scope',{session:{data:[null],error:null}},503],
 ['ordinary staff',{session:{data:[{...defaultRole,effective_role:'staff'}],error:null}},403],
 ['blocked actor',{session:{data:[{...defaultRole,account_blocked:true}],error:null}},403],
 ['disabled provider fallback',{enabled:false},503],
 ['unconfigured provider fallback',{configured:false},503],
])test('legacy briefing stops without a provider call for '+name,async t=>{
 const f=fixture(t,options)
 assert.equal((await POST(request())).status,code)
 assert.deepEqual(f.requests,[])
})

for(const [name,body,headers,code] of [
 ['no file',doc('text/plain',null),{},400],
 ['empty file',doc('text/plain','briefing.txt',''),{},400],
 ['unsupported file',doc('video/webm','briefing.webm'),{},415],
 ['invalid multipart','not-multipart',{'content-type':'multipart/form-data; boundary=fixture'},400],
 ['oversized declared body',doc(),{'content-length':String(24*1024*1024)},413],
])test('legacy briefing gives a recoverable response for '+name,async t=>{
 const f=fixture(t)
 assert.equal((await POST(request(body,{headers}))).status,code)
 assert.deepEqual(f.requests,[])
})

for(const [name,reply] of [
 ['rejected upload',()=>response({},503)],
 ['transport interruption',()=>{throw Error('synthetic offline')}],
 ['invalid upload identity',()=>response({id:'unconfirmed'})],
 ['oversized provider receipt',()=>new Response('x'.repeat(64001))],
])test('legacy briefing avoids analysis and cleanup after '+name,async t=>{
 const f=fixture(t,{answers:[reply]})
 assert.equal((await POST(request())).status,502)
 assert.deepEqual(f.requests.map(pathOf),['POST /v1/files'])
})

for(const [name,reply,code] of [
 ['readable partial analysis',result,200],
 ['empty analysis',()=>response({output_text:'{"title":"","instructions":""}'}),422],
 ['bad analysis JSON',()=>response({output_text:'bad json'}),502],
 ['missing analysis',()=>response({output:[]}),502],
 ['remote analysis error',()=>response({},503),502],
 ['transport interruption',()=>{throw Error('synthetic offline')},502],
])test('legacy briefing cleans up only the confirmed temporary file after '+name,async t=>{
 const f=fixture(t,{answers:[uploaded,reply,()=>{throw Error('cleanup transport unavailable')}]})
 const res=await POST(request())
 assert.equal(res.status,code)
 if(code===200)assert.deepEqual(await res.json(),{title:'Soundcheck',instructions:''})
 assert.deepEqual(f.requests.map(pathOf),['POST /v1/files','POST /v1/responses','DELETE /v1/files/'+fileId])
 assert.equal(f.requests[0].body.get('purpose'),'user_data')
 assert.equal(f.requests[0].body.get('file').name,'briefing.txt')
 assert.equal(JSON.parse(f.requests[1].body).input[0].content[0].file_id,fileId)
})

test('legacy briefing cancels a stalled analysis body on disconnect, then releases its confirmed temporary file',async t=>{
 const controller=new AbortController()
 let started
 const streamStarted=new Promise(ok=>{started=ok})
 let cancelled=false
 const f=fixture(t,{answers:[
  uploaded,()=>new Response(new ReadableStream({pull(){started()},cancel(){cancelled=true}},{highWaterMark:0})),
  ()=>response({deleted:true}),
 ]})
 const pending=POST(request(doc(),{signal:controller.signal}))
 await streamStarted
 controller.abort()
 assert.equal((await pending).status,502)
 assert.equal(cancelled,true)
 assert.equal(f.requests[2].signal.aborted,false)
 assert.deepEqual(f.requests.map(pathOf),['POST /v1/files','POST /v1/responses','DELETE /v1/files/'+fileId])
})
