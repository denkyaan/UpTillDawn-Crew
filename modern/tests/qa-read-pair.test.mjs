import test from 'node:test'
import assert from 'node:assert/strict'
import {readPairForParity} from './qa-read-pair.mjs'

test('both reads start before either completes; the comparison waits for both',async()=>{
 const started=[]
 let releaseOriginal,releaseCandidate,done=false
 const pair=readPairForParity(
  ()=>{started.push('original');return new Promise(resolve=>{releaseOriginal=resolve})},
  ()=>{started.push('candidate');return new Promise(resolve=>{releaseCandidate=resolve})}
 ).then(value=>{done=true;return value})
 await new Promise(setImmediate)
 assert.deepEqual(started,['original','candidate'])
 releaseCandidate('new')
 await new Promise(setImmediate)
 assert.equal(done,false)
 releaseOriginal('old')
 assert.deepEqual(await pair,['old','new'])
})

test('candidate failure still waits for original; original failure is not masked',async()=>{
 let releaseOriginal
 const reason=Error('LEGACY_MAIN_HTTP_503')
 const pair=readPairForParity(
  ()=>new Promise((resolve,reject)=>{releaseOriginal=()=>reject(reason)}),
  ()=>{throw Error('CANDIDATE_FAILED')}
 )
 const verification=assert.rejects(pair,error=>error===reason)
 await new Promise(setImmediate)
 releaseOriginal()
 await verification
})
