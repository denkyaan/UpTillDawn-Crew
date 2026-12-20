import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'

const source=readFileSync('components/pwa-register.tsx','utf8')
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText

function mount({controller=null,user=null,pending=false,online=true,waiting=null,update=async()=>{},onSync=null,workerMode="full"}={}){
 const events=new Map(),windowEvents=new Map()
 let reloads=0,queued=pending,syncs=0,refreshes=0;const logs=[]
 const registration={update,addEventListener:()=>{},waiting}
 const worker={controller,ready:new Promise(()=>{}),register:async()=>workerMode==="disabled"?undefined:registration,getRegistration:async()=>workerMode==="disabled"?undefined:registration,
  addEventListener:(name,handler)=>events.set(name,handler),removeEventListener:name=>events.delete(name)}
 const modules={
  react:{useEffect:effect=>effect()},
  'next/navigation':{useRouter:()=>({refresh:()=>{refreshes++}})},
  '@/lib/providers':{useAuth:()=>({user,profile:user?{approved:true}:null,loading:false})},
  '@/lib/push-client':{clearLocalPushSubscription:async()=>{},supportsWebPush:()=>false},
  '@/lib/crew-queue':{queued:async()=>queued?[{}]:[],queuedUploads:async()=>[],synchronize:async()=>{syncs++;await onSync?.({syncs,setQueued:value=>{queued=value},emit:()=>windowEvents.get('crew-queue-change')()})}},
 }
 const exports={}
 const navigator={...(workerMode==="absent"?{}:{serviceWorker:workerMode==="undefined"?undefined:worker}),onLine:online}
 runInNewContext(compiled,{exports,require:name=>{
  assert.ok(modules[name],'Unexpected import: '+name)
  return modules[name]
 },navigator,document:{visibilityState:'visible',addEventListener:()=>{},removeEventListener:()=>{}},
 window:{location:{reload:()=>reloads++},addEventListener:(name,handler)=>windowEvents.set(name,handler),removeEventListener:name=>windowEvents.delete(name),setInterval:()=>1,clearInterval:()=>{}},console:{error:(...args)=>logs.push(args)}})
 exports.PwaRegister()
 return {
  logs,
  get reloads(){return reloads},
  get syncs(){return syncs},
  get refreshes(){return refreshes},
  online:async()=>{navigator.onLine=true;windowEvents.get('online')();await new Promise(setImmediate)},
  setQueued:value=>{queued=value},
  change:async controller=>{worker.controller=controller;events.get('controllerchange')();await new Promise(setImmediate)},
  queueChanged:async()=>{windowEvents.get('crew-queue-change')();await new Promise(setImmediate)},
 }
}

test('first service worker activation leaves an open form on the current page',async()=>{
 const page=mount(),initialWorker={}
 await page.change(initialWorker)
 assert.equal(page.reloads,0,'First installation must not reload and interrupt a form submission')
 await page.change(initialWorker)
 assert.equal(page.reloads,0,'A duplicate controller event must not reload')
 await page.change({})
 assert.equal(page.reloads,1,'A later replacement must still load the updated application')
})

test('an existing controller reloads only when a different worker replaces it',async()=>{
 const initialWorker={},page=mount({controller:initialWorker})
 await page.change(initialWorker)
 assert.equal(page.reloads,0)
 await page.change(null)
 assert.equal(page.reloads,0)
 await page.change({})
 assert.equal(page.reloads,0,'Claiming an uncontrolled page is not a replacement')
 await page.change({})
 assert.equal(page.reloads,1)
})

test('a real update waits for unsynchronized crew data before reloading',async()=>{
 const page=mount({controller:{},user:{id:'qa-user'},pending:true})
 await page.change({})
 assert.equal(page.reloads,0)
 page.setQueued(false)
 await page.queueChanged()
 assert.equal(page.reloads,1)
})

test('a waiting update cannot repeatedly replay crew work when sync emits its own queue event',async()=>{
 const messages=[]
 const page=mount({user:{id:'qa-user'},pending:true,waiting:{postMessage:value=>messages.push(value.type)},onSync:({syncs,emit})=>{
  // Bound the old failure so a regression fails the assertion rather than hanging the suite.
  if(syncs<8)emit()
 }})
 await new Promise(setImmediate)
 assert.equal(page.syncs,1)
 assert.deepEqual(messages,[])
 page.setQueued(false)
 await page.queueChanged()
 assert.equal(page.syncs,2)
 assert.deepEqual(messages,['UPT_ACTIVATE_UPDATE'])
})

test('reconnect sync and refresh finish even if the worker update fails or ready never resolves',async()=>{
 let updates=0
 const page=mount({user:{id:'qa-user'},online:false,update:async()=>{updates++;throw Error('worker update unavailable')}})
 await new Promise(setImmediate)
 await page.online()
 assert.equal(page.syncs,1)
 assert.equal(page.refreshes,1)
 assert.equal(updates,2)
})

test('a replacement received offline replays once and reloads safely on reconnect',async()=>{
 const page=mount({controller:{},user:{id:'qa-user'},online:false,pending:true,onSync:({setQueued,emit})=>{setQueued(false);emit()}})
 await page.change({})
 assert.equal(page.reloads,0)
 assert.equal(page.syncs,0)
 await page.online()
 assert.equal(page.syncs,1)
 assert.equal(page.reloads,1)
})

for(const workerMode of ['absent','undefined','disabled']){
 test('reconnect runs without a usable service worker: '+workerMode,async()=>{
  const page=mount({workerMode,user:{id:'qa-user'},online:false})
  await new Promise(setImmediate)
  assert.deepEqual(page.logs,[],'unavailable service workers are not registration errors')
  await page.online()
  assert.equal(page.syncs,1)
  assert.equal(page.refreshes,1)
  assert.equal(page.reloads,0)
 })
}
