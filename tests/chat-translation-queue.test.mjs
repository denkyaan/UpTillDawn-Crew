import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {chatTranslationKey,createChatTranslationQueue,rememberChatTranslation} from '../lib/chat-translation-queue.ts'

const key=(id,locale='nl',text='Bonjour')=>chatTranslationKey('user / channel',locale,id,text)
const settle=()=>new Promise(resolve=>setImmediate(resolve))
const job=(id,run,done=()=>{})=>({key:key(id),run,done})

test('revision, locale and conversation separately identify translations',()=>{
 assert.notEqual(key('id','nl'),key('id','fr'))
 assert.notEqual(key('id','nl','a'),key('id','nl','b'))
 assert.notEqual(key('id'),chatTranslationKey('different user', 'nl','id','Bonjour'))
})

test('refresh while translating deduplicates and stale queued work is replaced',async()=>{
 const q=createChatTranslationQueue()
 let finish,runs=0
 const done=[]
 const one=job('one',()=>{runs++;return new Promise(resolve=>{finish=resolve})},v=>done.push(v))
 q.replaceAutomatic([one,job('old',()=>{assert.fail('stale job ran')})])
 await settle()
 q.replaceAutomatic([one,job('new',async()=>'second',v=>done.push(v))])
 finish('first')
 await settle()
 assert.equal(runs,1)
 assert.deepEqual(done.filter(v=>v==='second'),['second'])
})

test('ordinary failures cool down without blocking later messages; explicit retry may succeed',async()=>{
 let time=0,attempt=0
 const q=createChatTranslationQueue(()=>time)
 const failures=job('unavailable',async()=>{attempt++;throw new Error('test failure')})
 const values=[]
 const ok=job('good',async()=>'good',v=>values.push(v))
 q.replaceAutomatic([failures,ok])
 await settle()
 q.replaceAutomatic([failures])
 await settle()
 assert.equal(attempt,1)
 assert.deepEqual(values,['good'])
 time=31_000
 q.replaceAutomatic([failures])
 await settle()
 assert.equal(attempt,2)
 assert.equal(await q.manual(job('unavailable',async()=>'available')),'available')
})

test('a hung provider is bounded and subsequent messages keep moving',async()=>{
 const q=createChatTranslationQueue(Date.now,10)
 let signal
 await new Promise(resolve=>{
  q.replaceAutomatic([
   job('hung',s=>{signal=s;return new Promise(()=>{})}),
   job('next',async()=>'next',resolve),
  ])
 })
 assert.equal(signal.aborted,true)
})

test('see original is independent of cached text and feeds automatic selection',()=>{
 const source=readFileSync(new URL('../components/crew/chat-client.tsx',import.meta.url),'utf8')
 assert.match(source,/const translated=originalMessages\[originalKey\]\?undefined:cachedTranslation/)
 assert.match(source,/rememberChatTranslation\(previous,originalKey,true\)/)
 assert.match(source,/originalMessages\[JSON.stringify\(\[translationScope,message.id\]\)\]/)
 assert.doesNotMatch(source,/delete next\[message.id\]/)
 let cache={}
 for(let i=0;i<200;i++)cache=rememberChatTranslation(cache,key(String(i)),String(i))
 assert.equal(Object.keys(cache).length,160)
 assert.equal(cache[key('0')],undefined)
})

test('changing conversation cancels both active and waiting translations without delaying the new scope',async()=>{
 const q=createChatTranslationQueue()
 let oldSignal,releaseOld,oldDone=false
 q.replaceAutomatic([job('old-active',signal=>{
  oldSignal=signal
  return new Promise(resolve=>{releaseOld=resolve})
 },()=>{oldDone=true})])
 await settle()
 let staleManualRuns=0
 const oldManual=q.manual(job('old-manual',async()=>{staleManualRuns++;return 'old'}))
 const cancelled=assert.rejects(oldManual,{message:'CHAT_TRANSLATION_SCOPE_CHANGED'})
 q.resetScope()
 let resolveNew
 const delivered=new Promise(resolve=>{resolveNew=resolve})
 q.replaceAutomatic([job('new-active',async()=>'current',resolveNew)])
 assert.equal(await delivered,'current')
 await cancelled
 assert.equal(oldSignal.aborted,true)
 assert.equal(staleManualRuns,0)
 releaseOld('too late')
 await settle()
 assert.equal(oldDone,false)
})

test('manual and automatic views reuse the exact same translated message without a second request',async()=>{
 const q=createChatTranslationQueue(),release=Promise.withResolvers(),started=Promise.withResolvers()
 const delivered=[]
 q.replaceAutomatic([job('message',()=>{started.resolve();return release.promise},v=>delivered.push(v))])
 await started.promise
 const opened=q.manual(job('message',()=>assert.fail('duplicate request')))
 release.resolve('Goedenavond')
 assert.equal(await opened,'Goedenavond')
 await settle()
 assert.equal(await q.manual(job('message',()=>assert.fail('manual cache should be enough'))),'Goedenavond')
 q.replaceAutomatic([job('message',()=>assert.fail('automatic cache should be enough'),v=>delivered.push(v))])
 assert.deepEqual(delivered,['Goedenavond','Goedenavond'])
})

test('queued translations yield to an explicit choice without discarding other ordinary messages',async()=>{
 const q=createChatTranslationQueue(),initial=Promise.withResolvers(),started=Promise.withResolvers(),last=Promise.withResolvers()
 const order=[]
 q.replaceAutomatic([
  job('first',()=>{started.resolve();order.push('first');return initial.promise}),
  job('open manually',()=>assert.fail('removed from automatic work')),
  job('last',async()=>{order.push('last');return 'last'},last.resolve),
 ])
 await started.promise
 const userChoice=q.manual(job('open manually',async()=>{order.push('manual');return 'manual'}))
 await assert.rejects(q.manual(job('another manual',()=>assert.fail('busy manual queue'))),{message:'CHAT_TRANSLATION_BUSY'})
 initial.reject(new Error('automatic fixture unavailable'))
 assert.equal(await userChoice,'manual')
 assert.equal(await last.promise,'last')
 assert.deepEqual(order,['first','manual','last'])
})

test('resetting the conversation before its first network turn cancels that work immediately',async()=>{
 const q=createChatTranslationQueue(),done=[]
 q.replaceAutomatic([job('previous',()=>assert.fail('old conversation may not start a request'),v=>done.push(v))])
 q.resetScope()
 assert.equal(await q.manual(job('current',async()=>'current conversation')),'current conversation')
 await settle()
 assert.deepEqual(done,[])
})

test('the queue bounds saved translations without evicting current recent results',async()=>{
 const q=createChatTranslationQueue()
 for(let n=0;n<161;n++)assert.equal(await q.manual(job('fixture'+n,async()=>String(n))),String(n))
 assert.equal(await q.manual(job('fixture160',()=>assert.fail('recent cached translation'))),'160')
 const runs=[]
 assert.equal(await q.manual(job('fixture0',async()=>{runs.push('oldest');return 'again'})),'again')
 assert.deepEqual(runs,['oldest'])

 const first=key('cache-first')
 let cache=rememberChatTranslation({},first,'old')
 for(let n=0;n<159;n++)cache=rememberChatTranslation(cache,key('other'+n),String(n))
 cache=rememberChatTranslation(cache,first,'updated')
 cache=rememberChatTranslation(cache,key('new'),'new')
 assert.equal(cache[first],'updated')
 assert.equal(cache[key('other0')],undefined)
})
