import {test} from 'node:test'
import assert from 'node:assert/strict'
import {signedWorkMedia,signedWorkMediaWithExpiry} from '../lib/crew/signed-work-media.ts'

test('signs only authorized input paths, once in bounded batches',async()=>{
 const paths=Array.from({length:81},(_,i)=>'briefings/'+i)
 const sent=[]
 const urls=await signedWorkMedia([...paths,paths[0],''],async (batch,seconds)=>{
  sent.push(batch.length)
  assert.equal(seconds,300)
  return {error:null,data:[...batch.map(path=>({path,signedUrl:'private:'+path,error:path===paths[0]?'missing':null})),{path:'foreign',signedUrl:'other'}]}
 })
 assert.deepEqual(sent,[80,1])
 assert.equal(urls.size,80)
 assert.equal(urls.has('foreign'),false)
 assert.equal(urls.has(paths[0]),false)
 assert.equal(urls.get(paths[80]),'private:'+paths[80])
})

test('returns promptly even if Storage hangs; late links cannot change rendered state',async()=>{
 let deliver
 const urls=await signedWorkMedia(['briefings/a'],()=>new Promise(resolve=>{deliver=resolve}),15)
 assert.equal(urls.size,0)
 deliver({error:null,data:[{path:'briefings/a',signedUrl:'late'}]})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(urls.size,0)
})

test('private links use the signing start and expire before the Storage token',async t=>{
 let clock=10_000
 t.mock.method(Date,'now',()=>clock)
 const result=await signedWorkMediaWithExpiry(['fixture/photo'],async(paths,seconds)=>{
  assert.deepEqual(paths,['fixture/photo'])
  assert.equal(seconds,300)
  clock+=1_500
  return {error:null,data:[{path:paths[0],signedUrl:'private:fixture/photo'}]}
 })
 assert.equal(result.expiresAt,305_000)
 assert.equal(result.urls.get('fixture/photo'),'private:fixture/photo')
})

test('incomplete optional signing results do not erase the confirmed private paths',async()=>{
 const paths=Array.from({length:161},(_,index)=>'fixture/photo-'+index)
 const attempted=[]
 const result=await signedWorkMedia(paths,async batch=>{
  attempted.push(batch[0])
  if(batch[0]===paths[0])return {data:{},error:null}
  if(batch[0]===paths[80])return {data:[{path:paths[80],signedUrl:'unconfirmed'}]}
  return {data:[null,{path:paths[160],signedUrl:123},{path:'fixture/foreign',signedUrl:'wrong'},
   {path:paths[160],signedUrl:'private:confirmed',error:null}],error:null}
 })
 assert.deepEqual(attempted,[paths[0],paths[80],paths[160]])
 assert.deepEqual([...result],[[paths[160],'private:confirmed']])
})

test('conflicting duplicate attachment links stay unavailable while exact siblings remain visible', async()=>{
 const [ambiguous,clean,duplicate,missing]=['conflict','clean','same','missing'].map(name=>'fixture/'+name)
 const result=await signedWorkMedia([ambiguous,clean,duplicate,missing],async()=>({error:null,data:[
  {path:ambiguous,signedUrl:'private:a'},
  {path:clean,signedUrl:'private:clean'},
  {path:ambiguous,signedUrl:'private:b'},
  {path:duplicate,signedUrl:'private:same'},
  {path:ambiguous,signedUrl:'private:a'},
  {path:duplicate,signedUrl:'private:same'},
  {path:missing,signedUrl:'',error:'missing'},
 ]}))
 assert.deepEqual([...result],[[clean,'private:clean'],[duplicate,'private:same']])
 const fresh=await signedWorkMedia([ambiguous],async()=>({error:null,data:[{path:ambiguous,signedUrl:'private:recovered'}]}))
 assert.equal(fresh.get(ambiguous),'private:recovered')
})

test('an optional signing batch outage or timeout retains completed attachments without repeating requests',async t=>{
 const paths=Array.from({length:161},(_,i)=>'fixture/attachment-'+i)
 const sent=[],last=Promise.withResolvers(),started=Promise.withResolvers()
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const request=signedWorkMedia(paths,async batch=>{
   sent.push(batch.length)
   if(batch[0]===paths[0])throw Error('Fixture Storage connection interrupted')
   if(batch[0]===paths[80])return {error:null,data:[{path:paths[80],signedUrl:'private:known'}]}
   started.resolve()
   return last.promise
  },50)
  await started.promise
  t.mock.timers.tick(50)
  const result=await request
  assert.deepEqual(sent,[80,80,1])
  assert.deepEqual([...result],[[paths[80],'private:known']])
  last.resolve({error:null,data:[{path:paths[160],signedUrl:'private:late'}]})
  await new Promise(setImmediate)
  assert.deepEqual([...result],[[paths[80],'private:known']])
 }finally{t.mock.timers.reset()}
})
