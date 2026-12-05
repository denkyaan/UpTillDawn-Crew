import {test} from 'node:test'
import assert from 'node:assert/strict'
import {signedWorkMedia} from '../lib/crew/signed-work-media.ts'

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
