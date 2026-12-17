import test from 'node:test'
import assert from 'node:assert/strict'
import {readIncidentMedia} from '../lib/crew/incident-media.ts'

const confirmed=path=>({path,signedUrl:'https://fixture.invalid/'+path,error:null})

test('incident photos keep available links while missing or failed photos offer recovery',async()=>{
 const expected=['first.png','second.png','third.png']
 const calls=[]
 const result=await readIncidentMedia(expected,async(paths,seconds)=>{
  calls.push([paths,seconds])
  return {data:[confirmed('first.png'),{...confirmed('second.png'),error:'not available'},null,confirmed('unrelated.png')],error:null}
 })
 assert.deepEqual(calls,[[expected,300]])
 assert.deepEqual([...result.urls],[['first.png',confirmed('first.png').signedUrl]])
 assert.equal(result.incomplete,true)
 const recovered=await readIncidentMedia(expected,async paths=>({data:paths.map(confirmed),error:null}))
 assert.equal(recovered.incomplete,false)
 assert.deepEqual([...recovered.urls.keys()],expected)
})

test('incident photo signing is batched and a failed request does not discard later batches',async()=>{
 const expected=Array.from({length:51},(_,i)=>'photo-'+i+'.png')
 const calls=[]
 const result=await readIncidentMedia(expected,async(paths,seconds)=>{
  calls.push([paths.length,seconds])
  if(paths.length===50)throw Error('fixture outage')
  return {data:paths.map(confirmed),error:null}
 })
 assert.deepEqual(calls,[[50,300],[1,300]])
 assert.deepEqual([...result.urls.keys()],[expected[50]])
 assert.equal(result.incomplete,true)
})

test('incident photo read keeps previously confirmed links and ignores late optional links',async()=>{
 const expected=Array.from({length:51},(_,i)=>'photo-'+i+'.png')
 let release
 const delayed=new Promise(resolve=>{release=resolve})
 const result=await readIncidentMedia(expected,paths=>paths.length===50?
  Promise.resolve({data:paths.map(confirmed),error:null}):delayed,25)
 assert.equal(result.incomplete,true)
 assert.equal(result.urls.size,50)
 release({data:[confirmed(expected[50])],error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(result.urls.has(expected[50]),false)
})

test('no incident photos does not call storage or suggest a retry',async()=>{
 const result=await readIncidentMedia([],()=>assert.fail('no photos needed'))
 assert.deepEqual(result,{urls:new Map(),incomplete:false})
})
