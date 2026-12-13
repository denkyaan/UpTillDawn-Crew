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
