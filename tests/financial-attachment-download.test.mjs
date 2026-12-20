import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeFinancialAttachment} from '../modern/src/api/native-admin-document-routes.ts'

const route=new URL('../app/api/administration/finance/attachments/[id]/route.ts',import.meta.url).href
const hook=registerHooks({resolve(id,context,next){
 if(decodeURIComponent(context.parentURL??'')===route){
  if(id==='@/lib/administration/access')return {url:'data:text/javascript,'+
   encodeURIComponent('export const administrationAccess=async()=>globalThis.financeAttachmentFixture'),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const {GET}=await import(route).finally(()=>hook.deregister())

const id='a0000000-0000-4000-8000-000000000001'
const signedLink='https://storage.test/storage/v1/object/sign/admin-financial-attachments/'+id+'/proof.png?token=short-lived'
function harness({denied,attachment={storage_path:id+'/'+id+'.png',original_name:'proof.png'},lookupError,scanStatus='clean',scanError,signError,signedUrl=signedLink,hold}={}){
 const calls=[]
 const db={
  from(table){calls.push(['table',table]);return{select(columns){calls.push(['select',columns]);return{eq(column,value){calls.push(['where',column,value]);return this},retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},async maybeSingle(){if(hold&&table==='upload_security_scans')return hold;if(lookupError instanceof Error)throw lookupError;return table==='admin_financial_attachments'?{data:attachment,error:lookupError}:{data:scanStatus===null?null:{status:scanStatus},error:scanError}}}}}},
  storage:{from(bucket){calls.push(['bucket',bucket]);return{async createSignedUrl(path,ttl,options){calls.push(['sign',path,ttl,options]);return{data:signError?null:{signedUrl},error:signError}}}}},
 }
 return {async get(requested,prepare=false){
  const previous=process.env.NEXT_PUBLIC_SUPABASE_URL
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://storage.test'
  globalThis.financeAttachmentFixture=denied?{ok:false,status:denied}:{ok:true,db}
  try{return await GET(new Request('https://app.test/download'+(prepare?'?download=prepare':'')),{params:Promise.resolve({id:requested??id})})}
  finally{
   delete globalThis.financeAttachmentFixture
   if(previous===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=previous
  }
 },native:(requested=id,prepare=false)=>nativeFinancialAttachment(db,requested,'https://storage.test',prepare),calls}
}
test('revoked or unavailable administration access cannot query or sign attachments',async()=>{
 for(const denied of [401,403,503]){const h=harness({denied});assert.equal((await h.get()).status,denied);assert.deepEqual(h.calls,[])}
})
test('invalid identities, absent objects and database failures never sign a file',async()=>{
 for(const [options,requested,status] of [[{},'../other',422],[{attachment:null},id,404],[{lookupError:{code:'XX000'}},id,503]]){
  const h=harness(options);assert.equal((await h.get(requested)).status,status);assert.ok(!h.calls.some(call=>call[0]==='sign'))
 }
})
test('pending, failed, missing, scanning and malicious verdicts block downloads before signing',async()=>{
 for(const [status,expected] of [['pending',423],['scanning',423],['scan_failed',423],[null,423],['infected',410],['suspicious',410]]){
  const h=harness({scanStatus:status});const response=await h.get()
  assert.equal(response.status,expected,String(status));assert.equal(response.headers.get('location'),null)
  assert.ok(!h.calls.some(c=>c[0]==='sign'),String(status))
 }
})
test('scanner registry outages fail closed and never issue a signed URL',async()=>{
 const h=harness({scanError:{code:'XX000'}})
 const response=await h.get()
 assert.equal(response.status,503)
 assert.equal((await response.json()).error,'scan_status_unavailable')
 assert.equal(h.calls.some(c=>c[0]==='sign'),false)
})
test('only a clean, registered private object may be signed for sixty seconds',async()=>{
 const h=harness({attachment:{storage_path:id+'/'+id+'.png',original_name:'../proof\r\n.png'}})
 const response=await h.get()
 assert.equal(response.status,303);assert.equal(response.headers.get('location'),signedLink)
 assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(response.headers.get('referrer-policy'),'no-referrer')
 assert.deepEqual(h.calls.filter(c=>c[0]==='where'),[['where','id',id],['where','bucket_id','admin-financial-attachments'],['where','storage_path',id+'/'+id+'.png']])
 assert.ok(h.calls.some(c=>c[0]==='bucket'&&c[1]==='admin-financial-attachments'))
 const signing=h.calls.find(c=>c[0]==='sign');assert.equal(signing[1],id+'/'+id+'.png');assert.equal(signing[2],60);assert.equal(signing[3].download,'.._proof.png')
})
test('storage errors return an unavailable response without redirecting',async()=>{
 const h=harness({signError:{message:'not found'}});const response=await h.get();assert.equal(response.status,503);assert.equal(response.headers.get('location'),null)
})

test('the prepared download preserves the validated link and private no-store contract',async()=>{
 const response=await harness().get(id,true)
 assert.equal(response.status,200)
 assert.equal(response.headers.get('location'),null)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(await response.json(),{href:signedLink})
})
test('unusable storage replies fail without a redirect or prepared link',async()=>{
 for(const signedUrl of ['',signedLink.replace('storage.test','other.invalid'),signedLink.split('?')[0],'https://storage.test/storage/v1undefined']){
  for(const prepare of [false,true]){
   const response=await harness({signedUrl}).get(id,prepare)
   assert.equal(response.status,503)
   assert.equal(response.headers.get('location'),null)
   assert.deepEqual(await response.json(),{error:'attachment_download_failed'})
  }
 }
})


test('a thrown lookup returns the same no-store unavailable response, without signing',async()=>{
 const h=harness({lookupError:new Error('private fixture error')})
 const response=await h.get(id,true)
 assert.equal(response.status,503)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(await response.json(),{error:'attachment_download_failed'})
 assert.equal(h.calls.some(c=>c[0]==='sign'),false)
})

test('a late clean scan does not start signing after the request deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let resolve
 const hold=new Promise(r=>{resolve=r})
 const h=harness({hold})
 const pending=h.get(id,true)
 await new Promise(r=>setImmediate(r))
 assert.ok(h.calls.some(c=>c[0]==='table'&&c[1]==='upload_security_scans'))
 t.mock.timers.tick(7000)
 const response=await pending
 assert.equal(response.status,503)
 resolve({data:{status:'clean'},error:null})
 await new Promise(r=>setImmediate(r))
 assert.equal(h.calls.some(c=>c[0]==='sign'),false)
})

test('Main does not sign a scan that completes after its download deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let resolve,scanSignal,scanReads=0,signs=0
 const pendingScan=new Promise(r=>{resolve=r})
 const db={
  from(table){return {select(){return this},eq(){return this},
   retry(value){assert.equal(value,false);return this},
   abortSignal(signal){if(table==='upload_security_scans')scanSignal=signal;return this},
   async maybeSingle(){
   if(table==='upload_security_scans'){scanReads++;return pendingScan}
   return {data:{storage_path:id+'/proof.png',original_name:'proof.png'},error:null}
  }}},
  storage:{from(){signs++;throw new Error('must not sign')}}
 }
 const pending=nativeFinancialAttachment(db,id,'https://storage.test',true)
 await new Promise(r=>setImmediate(r))
 assert.equal(scanReads,1)
 t.mock.timers.tick(7000)
 const response=await pending
 assert.equal(response.status,503)
 assert.equal(scanSignal.aborted,true)
 assert.equal(response.headers.get('location'),null)
 resolve({data:{status:'clean'},error:null})
 await new Promise(r=>setImmediate(r))
 assert.equal(signs,0)
})


test('Main finance attachment reports missing records, pending verification and unavailable storage without offering a download',async()=>{
 for(const [options,requested,status,error,relations] of [
  [{},'incomplete',422,'invalid_attachment',[]],
  [{attachment:null},id,404,'attachment_not_found',['admin_financial_attachments']],
  [{lookupError:{code:'57014'}},id,503,'attachment_lookup_failed',['admin_financial_attachments']],
  [{scanStatus:'pending'},id,423,'attachment_awaiting_security_scan',['admin_financial_attachments','upload_security_scans']],
  [{scanStatus:'suspicious'},id,410,'attachment_blocked',['admin_financial_attachments','upload_security_scans']],
  [{scanError:{code:'57014'}},id,503,'scan_status_unavailable',['admin_financial_attachments','upload_security_scans']],
  [{signError:{message:'Link expired before delivery'}},id,503,'attachment_download_failed',['admin_financial_attachments','upload_security_scans']],
  [{signedUrl:''},id,503,'attachment_download_failed',['admin_financial_attachments','upload_security_scans']],
 ]){
  const f=harness(options)
  const result=await f.native(requested,true)
  assert.equal(result.status,status)
  assert.deepEqual(await result.json(),{error})
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  assert.equal(result.headers.get('location'),null)
  assert.deepEqual(f.calls.filter(([kind])=>kind==='table').map(([,table])=>table),relations)
  assert.equal(f.calls.filter(([kind])=>kind==='sign').length,+(Object.hasOwn(options,'signError')||Object.hasOwn(options,'signedUrl')))
 }
})

test('Main finance attachment uses a confirmed current result for both prepared and direct download without changing attachment state',async()=>{
 for(const prepare of [false,true]){
  const h=harness({attachment:{storage_path:id+'/'+id+'.png',original_name:'Factuur café.png'}})
  const response=await h.native(id,prepare)
  assert.equal(response.status,prepare?200:303)
  assert.equal(response.headers.get('referrer-policy'),'no-referrer')
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal(response.headers.get('location'),prepare?null:signedLink)
  if(prepare)assert.deepEqual(await response.json(),{href:signedLink})
  assert.deepEqual(h.calls.filter(call=>call[0]==='where'),[['where','id',id],['where','bucket_id','admin-financial-attachments'],['where','storage_path',id+'/'+id+'.png']])
  assert.deepEqual(h.calls.filter(call=>call[0]==='sign'),[['sign',id+'/'+id+'.png',60,{download:'Factuur café.png'}]])
 }
})

test('Next finance attachment passes cancellation through both signed lookups and never retries a stalled read',async()=>{
 const relations=['admin_financial_attachments','upload_security_scans']
 for(const stage of relations){
  const entered=Promise.withResolvers(),release=Promise.withResolvers()
  const controller=new AbortController(),reads=[],transport=[]
  let signs=0
  const accepts={data:{storage_path:id+'/proof.png',original_name:'proof.png'},error:null}
  const scan={data:{status:'clean'},error:null}
  const held=stage===relations[0]?accepts:scan
  const db={
   from(table){
    const query={
     select:()=>query,eq:()=>query,
     retry(flag){transport.push([table,flag]);return query},
     abortSignal(signal){transport.push([table,signal]);return query},
     async maybeSingle(){
      reads.push(table)
      if(table===stage){entered.resolve();return release.promise}
      return accepts
     },
    }
    return query
   },
   storage:{from(){signs++;assert.fail('stalled lookup must not sign')}},
  }
  globalThis.financeAttachmentFixture={ok:true,db}
  try{
   const pending=GET(new Request('https://app.test/download?download=prepare',{signal:controller.signal}),{params:Promise.resolve({id})})
   await entered.promise
   controller.abort()
   const result=await pending
   assert.equal(result.status,503,stage)
   assert.equal(result.headers.get('cache-control'),'private, no-store',stage)
   assert.equal(result.headers.get('location'),null,stage)
   const scope=stage===relations[0]?relations.slice(0,1):relations
   assert.deepEqual(reads,scope,stage)
   assert.deepEqual(transport.filter(([,state])=>state===false).map(([relation])=>relation),scope,stage)
   assert.deepEqual(transport.filter(([,state])=>state instanceof AbortSignal).map(([relation,signal])=>[relation,signal.aborted]),scope.map(relation=>[relation,true]),stage)
   release.resolve(held)
   await new Promise(setImmediate)
   assert.equal(signs,0,stage)
   assert.deepEqual(reads,scope,stage)
  }finally{release.resolve(held);delete globalThis.financeAttachmentFixture}
  const recovery=harness()
  const response=await recovery.get(id,true)
  assert.equal(response.status,200,stage)
  assert.deepEqual(await response.json(),{href:signedLink},stage)
  assert.equal(recovery.calls.filter(([kind])=>kind==='sign').length,1,stage)
 }
})
