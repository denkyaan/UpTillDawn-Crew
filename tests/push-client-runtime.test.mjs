import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const hook=registerHooks({resolve(specifier,context,nextResolve){
 if(specifier==='@/lib/locale-preferences')specifier=new URL('../lib/locale-preferences.ts',import.meta.url).href
 if(specifier==='./push-request-deadline')specifier+='.ts'
 return nextResolve(specifier,context)
}})
const push=await import('../lib/push-client.ts')
hook.deregister()

const endpoint='https://push.example.invalid/fixture'
const keys={p256dh:'fake-key',auth:'fake-auth'}
const confirmed={ok:true,id:'1943397b-a8c0-496c-9e44-2051a3303341'}
const keyBytes=[4,...Array.from({length:64},(_,i)=>(i+191)%256)]
const encodedKey=Buffer.from(keyBytes).toString('base64url')
function fixture(t,{permission='granted',prompt='granted',device='desktop',standalone=false,installed=false,
 current=null,ready,holdSubscribe,config={publicKey:encodedKey,unreadCount:8},badConfig=false,badSave=false,badBadge=false,holdBadgeConfig,failDelete=false,receipt=confirmed,detachResult='confirmed'}={}){
 const receipts=[]
 const makeSub=(key=keyBytes,id=endpoint,body={endpoint:id,keys})=>({
  endpoint:id,options:{applicationServerKey:key===null?null:new Uint8Array(key).buffer},
  toJSON:()=>body,
  unsubscribe:async()=>{
   receipts.push(['unsubscribe',id])
   if(detachResult!=='still-active')subscription=null
   return detachResult==='confirmed'
  },
 })
 let subscription=current?makeSub(...current):null
 const pushManager={
  getSubscription:async()=>subscription,
  subscribe:async options=>{
   receipts.push(['subscribe',Array.from(options.applicationServerKey),options.userVisibleOnly])
   if(holdSubscribe)await holdSubscribe()
   subscription=makeSub()
   return subscription
  },
 }
 const navigator={
  userAgent:device,language:'en',languages:['en'],standalone:installed,
  serviceWorker:{ready:ready??Promise.resolve({pushManager})},
  setAppBadge:async n=>{receipts.push(['set badge',n]);if(badBadge)throw Error('Badge unavailable')},
  clearAppBadge:async()=>{receipts.push(['clear badge'])},
 }
 const Notification={permission,requestPermission:async()=>{receipts.push(['prompt']);const decision=await prompt;if(Notification.permission==='default')Notification.permission=decision;return decision}}
 const stored=new Map()
 const cache={put:async(key,value)=>{stored.set(key,value)},delete:async key=>stored.delete(key)}
 const caches={match:async key=>stored.get(key),open:async()=>cache}
 const globalValues={navigator,Notification,caches,document:{documentElement:{lang:'fr'}},window:{
  navigator,Notification,PushManager:class{},matchMedia:()=>({matches:standalone}),atob:globalThis.atob,
 }}
 for(const [name,value] of Object.entries(globalValues)){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,name)
  Object.defineProperty(globalThis,name,{value,configurable:true})
  t.after(()=>descriptor?Object.defineProperty(globalThis,name,descriptor):delete globalThis[name])
 }
 t.mock.method(globalThis,'fetch',async(url,request)=>{
  assert.ok(request.signal instanceof AbortSignal)
  if(url==='/api/push/config'){
   receipts.push(['read config',request.cache,request.credentials])
   if(holdBadgeConfig)await holdBadgeConfig()
   return {ok:!badConfig,json:async()=>config}
  }
  assert.equal(url,'/api/push/subscription')
  receipts.push([request.method,JSON.parse(request.body)])
  if(failDelete&&request.method==='DELETE')throw Error('Network offline')
  return {ok:!badSave,json:async()=>receipt}
 })
 return {receipts,navigator}
}
const configCall=['read config','no-store','include']
const saveCall=['POST',{endpoint,keys,locale:'fr'}]

test('unsupported or, on iOS, not installed: no push configuration request or subscription',async t=>{
 const f=fixture(t,{device:'iPhone'})
 assert.equal(push.isInstalledPwa(),false)
 assert.equal(await push.getPushState(),'needs_install')
 assert.equal(await push.enablePushNotifications(),'needs_install')
 delete f.navigator.serviceWorker
 assert.equal(await push.enablePushNotifications(),'unsupported')
 assert.equal(await push.disablePushNotifications(),'unsupported')
 assert.deepEqual(f.receipts,[])
})

test('Safari legacy install detection and denied permission do not reprompt',async t=>{
 const f=fixture(t,{device:'iPad',installed:true,permission:'denied'})
 assert.equal(push.isInstalledPwa(),true)
 assert.equal(await push.getPushState(),'denied')
 assert.equal(await push.enablePushNotifications(),'denied')
 await push.refreshPushBadge()
 assert.deepEqual(f.receipts,[])
})

test('available web app does not prompt in the background',async t=>{
 const f=fixture(t,{device:'iPad',standalone:true,permission:'default'})
 assert.equal(push.isInstalledPwa(),true)
 assert.equal(await push.getPushState(),'default')
 assert.equal(await push.enablePushNotifications({requestPermission:false}),'default')
 assert.deepEqual(f.receipts,[])
})

test('new explicit consent creates one scoped subscription with localized metadata before setting unread badge',async t=>{
 const f=fixture(t,{permission:'default'})
 assert.equal(await push.enablePushNotifications(),'granted')
 assert.deepEqual(f.receipts,[['prompt'],configCall,['subscribe',keyBytes,true],saveCall,['set badge',8]])
})

test('declining permission never creates a subscription or reads config',async t=>{
 const f=fixture(t,{permission:'default',prompt:'denied'})
 assert.equal(await push.enablePushNotifications(),'denied')
 assert.deepEqual(f.receipts,[['prompt']])
})

test('already current key reuses the same endpoint; a badge failure does not invalidate a stored subscription',async t=>{
 const f=fixture(t,{current:[keyBytes],badBadge:true})
 assert.equal(await push.getPushState(),'granted')
 assert.equal(await push.enablePushNotifications(),'granted')
 assert.deepEqual(f.receipts,[configCall,saveCall,['set badge',8]])
})

test('an equivalent padded push key does not replace the subscription',async t=>{
 const f=fixture(t,{current:[keyBytes],config:{publicKey:encodedKey+'=',unreadCount:8}})
 assert.equal(await push.enablePushNotifications(),'granted')
 assert.deepEqual(f.receipts,[configCall,saveCall,['set badge',8]])
})

for(const key of [null,[1],[1,2],[4,...keyBytes.slice(1,-1),0]])test('rotation replaces exactly the outdated endpoint: '+String(key),async t=>{
 const previous='https://push.example.invalid/previous'
 const f=fixture(t,{current:[key,previous]})
 assert.equal(await push.enablePushNotifications(),'granted')
 assert.deepEqual(f.receipts,[configCall,['unsubscribe',previous],['DELETE',{endpoint:previous}],
  ['subscribe',keyBytes,true],saveCall,['set badge',8]])
})

test('disabling removes the one existing endpoint and clears badge without a replacement',async t=>{
 const f=fixture(t,{current:[keyBytes],permission:'denied'})
 assert.equal(await push.disablePushNotifications(),'denied')
 assert.deepEqual(f.receipts,[['unsubscribe',endpoint],['DELETE',{endpoint}],['clear badge']])
 await push.clearLocalPushSubscription()
 assert.equal(f.receipts.at(-1)[0],'clear badge')
})

test('a never-ready service worker times out without mutating subscriptions or badge state',async t=>{
 const f=fixture(t,{ready:new Promise(()=>{})})
 t.mock.method(console,'error',()=>{})
 assert.equal(await push.disablePushNotifications(8),'error')
 assert.deepEqual(f.receipts,[])
})

for(const detach of ['disablePushNotifications','clearLocalPushSubscription'])
 test(`${detach} cancels an older enrollment before any late subscription can be persisted`,async t=>{
  const started=Promise.withResolvers(), subscribed=Promise.withResolvers()
  const f=fixture(t,{holdSubscribe:()=>{
   started.resolve()
   return subscribed.promise
  }})
  const enabling=push.enablePushNotifications({requestPermission:false})
  await started.promise
  await push[detach]()
  subscribed.resolve()
  assert.equal(await enabling,'default')
  assert.deepEqual(f.receipts,[configCall,['subscribe',keyBytes,true],['clear badge'],['unsubscribe',endpoint]])
  assert.equal(await push.getPushState(),'default')
  f.receipts.length=0
  assert.equal(await push.enablePushNotifications({requestPermission:false}),'granted')
  assert.deepEqual(f.receipts,[configCall,['subscribe',keyBytes,true],saveCall,['set badge',8]])
 })

test('a permission dialog that resolves after detaching cannot start a server enrollment',async t=>{
 const permission=Promise.withResolvers()
 const f=fixture(t,{permission:'default',prompt:permission.promise})
 const enabling=push.enablePushNotifications()
 await push.disablePushNotifications()
 permission.resolve('granted')
 assert.equal(await enabling,'default')
 assert.deepEqual(f.receipts,[['prompt'],['clear badge']])
})

for(const options of [{badConfig:true},{badSave:true},{current:[keyBytes,endpoint,{endpoint,keys:{auth:'only-auth'}}]}])
 test('bad config or persistence cannot publish a success badge: '+Object.keys(options)[0],async t=>{
  const f=fixture(t,options)
  t.mock.method(console,'error',()=>{})
  assert.equal(await push.enablePushNotifications(),'error')
  assert.ok(!f.receipts.some(([kind])=>kind==='set badge'))
  if(options.badConfig||options.current)assert.ok(!f.receipts.some(([kind])=>kind==='POST'))
 })

test('a malformed push configuration cannot remove a working subscription or change its badge',async t=>{
 const malformed=[null,'','A!',encodedKey.slice(1),Buffer.from([3,...keyBytes.slice(1)]).toString('base64url')]
 for(const publicKey of malformed)await t.test(String(publicKey),async t=>{
  const f=fixture(t,{current:[keyBytes],config:{publicKey,unreadCount:8}})
  t.mock.method(console,'error',()=>{})
  assert.equal(await push.enablePushNotifications(),'error')
  assert.deepEqual(f.receipts,[configCall])
  assert.equal(await push.getPushState(),'granted')
 })
})

for(const receipt of [null,{}, {ok:true,id:null},{ok:true,id:'unknown'},{ok:false,id:confirmed.id}])
 test('an unconfirmed push save stays retryable without changing the app badge: '+JSON.stringify(receipt),async t=>{
  const f=fixture(t,{receipt})
  t.mock.method(console,'error',()=>{})
  assert.equal(await push.enablePushNotifications(),'error')
  assert.deepEqual(f.receipts,[configCall,['subscribe',keyBytes,true],saveCall])
 })

test('badge refresh only reads unread state and can clear an empty badge',async t=>{
 const f=fixture(t,{config:{publicKey:encodedKey,unreadCount:0}})
 assert.equal(await push.getPushState(),'default')
 await push.refreshPushBadge()
 assert.deepEqual(f.receipts,[configCall,['clear badge']])
})

test('a late unread count cannot put a previous account badge back after local detach',async t=>{
 const started=Promise.withResolvers(),reply=Promise.withResolvers()
 const f=fixture(t,{current:[keyBytes],holdBadgeConfig:()=>{started.resolve();return reply.promise}})
 const old=push.refreshPushBadge()
 await started.promise
 await push.clearLocalPushSubscription()
 reply.resolve()
 await old
 assert.deepEqual(f.receipts,[configCall,['unsubscribe',endpoint],['DELETE',{endpoint}],['clear badge']])
 await push.refreshPushBadge()
 assert.deepEqual(f.receipts.slice(-2),[configCall,['set badge',8]],'later refreshes still work')
})

test('an offline server delete still clears the local subscription and device badge',async t=>{
 const f=fixture(t,{current:[keyBytes],failDelete:true})
 assert.equal(await push.disablePushNotifications(),'default')
 assert.equal(await push.getPushState(),'default')
 assert.deepEqual(f.receipts,[['unsubscribe',endpoint],['DELETE',{endpoint}],['clear badge']])
})

for(const unreadCount of [null,'6',-1,2.5])
 test('unconfirmed unread count does not replace the device badge: '+String(unreadCount),async t=>{
  const f=fixture(t,{config:{publicKey:encodedKey,unreadCount}})
  await push.refreshPushBadge()
  assert.deepEqual(f.receipts,[configCall])
 })

test('settings opt-out survives reopening and blocks background enrollment until an explicit enable',async t=>{
 const f=fixture(t,{current:[keyBytes]})
 await push.pausePushNotifications()
 f.receipts.length=0
 assert.equal(await push.getPushState(),'default')
 assert.equal(await push.enablePushNotifications({requestPermission:false}),'default')
 await push.refreshPushBadge()
 assert.deepEqual(f.receipts,[])
 assert.equal(await push.enablePushNotifications(),'granted')
 assert.ok(f.receipts.some(([kind])=>kind==='POST'))
})

test('a stalled permission dialog releases the action without late enrollment and permits an explicit retry',{timeout:3000},async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 t.mock.method(console,'error',()=>{})
 const decision=Promise.withResolvers()
 const f=fixture(t,{permission:'default',prompt:decision.promise})
 const enabling=push.enablePushNotifications()
 assert.deepEqual(f.receipts,[['prompt']],'the native permission dialog opens synchronously')
 t.mock.timers.tick(45_000)
 const observed=await Promise.race([enabling,new Promise(resolve=>setImmediate(()=>resolve('still waiting')))])
 assert.equal(observed,'error')
 globalThis.Notification.permission='granted'
 decision.resolve('granted')
 await decision.promise
 assert.deepEqual(f.receipts,[['prompt']],'late permission must not run the old enrollment')
 assert.equal(await push.enablePushNotifications(),'granted')
 assert.deepEqual(f.receipts,[['prompt'],configCall,['subscribe',keyBytes,true],saveCall,['set badge',8]])
})

test('browser dismissal leaves notification preference unchanged and permits a later explicit request',async t=>{
 const f=fixture(t,{permission:'default',prompt:'default'})
 assert.equal(await push.enablePushNotifications(),'default')
 assert.equal(await push.getPushState(),'default')
 assert.deepEqual(f.receipts,[['prompt']])
 Notification.requestPermission=async()=>{f.receipts.push(['prompt']);Notification.permission='granted';return 'granted'}
 assert.equal(await push.enablePushNotifications(),'granted')
 assert.deepEqual(f.receipts,[['prompt'],['prompt'],configCall,['subscribe',keyBytes,true],saveCall,['set badge',8]])
})

test('revoking browser permission during an unread refresh never publishes the late count',async t=>{
 const started=Promise.withResolvers(),reply=Promise.withResolvers()
 const f=fixture(t,{current:[keyBytes],holdBadgeConfig:()=>{started.resolve();return reply.promise}})
 const old=push.refreshPushBadge()
 await started.promise
 Notification.permission='denied'
 reply.resolve()
 await old
 assert.deepEqual(f.receipts,[configCall])
 assert.equal(await push.getPushState(),'denied')
 await push.refreshPushBadge()
 assert.deepEqual(f.receipts,[configCall])
})

test('unread badge updates are optional on devices missing the relevant method',async t=>{
 const f=fixture(t)
 delete f.navigator.setAppBadge
 await push.syncAppBadgeCount(8)
 await push.syncAppBadgeCount(null)
 assert.deepEqual(f.receipts,[])
 await push.syncAppBadgeCount(0)
 assert.deepEqual(f.receipts,[['clear badge']])
 delete f.navigator.clearAppBadge
 await push.syncAppBadgeCount(0)
 assert.deepEqual(f.receipts,[['clear badge']])
 assert.equal(await push.enablePushNotifications(),'granted')
 assert.deepEqual(f.receipts.slice(1),[configCall,['subscribe',keyBytes,true],saveCall])
})

test('service worker startup failure does not read or alter a push subscription',async t=>{
 const f=fixture(t,{ready:Promise.reject(new Error('fixture service worker did not start'))})
 assert.equal(await push.getPushState(),'error')
 assert.deepEqual(f.receipts,[])
})

test('changing notification permission during setup cannot enroll a device or set a late badge',async t=>{
 for(const [stage,permission,wanted] of [['config','denied','denied'],['subscribe','default','default']])await t.test(stage,async sub=>{
  const started=Promise.withResolvers(),reply=Promise.withResolvers()
  const hold=()=>{started.resolve();return reply.promise}
  const f=fixture(sub,stage==='config'?{holdBadgeConfig:hold}:{holdSubscribe:hold})
  const request=push.enablePushNotifications({requestPermission:false})
  await started.promise
  Notification.permission=permission
  reply.resolve()
  assert.equal(await request,wanted)
  assert.deepEqual(f.receipts,stage==='config'?[configCall]:[configCall,['subscribe',keyBytes,true],['unsubscribe',endpoint]])
 })
})

test('device detach stays retryable when the browser still shows the subscription',async t=>{
 const f=fixture(t,{current:[keyBytes],detachResult:'still-active',failDelete:true})
 t.mock.method(console,'error',()=>{})
 assert.equal(await push.disablePushNotifications(),'error')
 assert.equal(await push.getPushState(),'granted')
 assert.deepEqual(f.receipts,[['unsubscribe',endpoint],['DELETE',{endpoint}]])
})

test('notification setup never replaces an old subscription that the browser could not detach',async t=>{
 const previous='https://push.example.invalid/previous'
 const f=fixture(t,{current:[[1],previous],detachResult:'still-active'})
 t.mock.method(console,'error',()=>{})
 assert.equal(await push.enablePushNotifications(),'error')
 assert.deepEqual(f.receipts,[configCall,['unsubscribe',previous],['DELETE',{endpoint:previous}]])
})

test('an already detached device can disable even without a fresh browser receipt',async t=>{
 const f=fixture(t,{current:[keyBytes],detachResult:'already-detached',failDelete:true})
 assert.equal(await push.disablePushNotifications(),'default')
 assert.equal(await push.getPushState(),'default')
 assert.deepEqual(f.receipts,[['unsubscribe',endpoint],['DELETE',{endpoint}],['clear badge']])
})

test('confirmed zero removes a stale badge on clients offering set but not clear',async t=>{
 const f=fixture(t)
 delete f.navigator.clearAppBadge
 await push.syncAppBadgeCount(8)
 for(const unconfirmed of [null,NaN,Infinity,-1,1.5,Number.MAX_SAFE_INTEGER+1])
  await push.syncAppBadgeCount(unconfirmed)
 await push.syncAppBadgeCount(0)
 assert.deepEqual(f.receipts,[['set badge',8],['set badge',0]])
})

test('iOS shows installation guidance before the Home Screen-only push APIs become visible',async t=>{
 for(const device of ['iPhone','iPad'])await t.test(device,async sub=>{
  const f=fixture(sub,{device})
  delete window.PushManager
  delete window.Notification
  assert.equal(await push.getPushState(),'needs_install')
  assert.equal(await push.enablePushNotifications(),'needs_install')
  window.matchMedia=()=>({matches:true})
  assert.equal(await push.getPushState(),'unsupported')
  assert.equal(await push.enablePushNotifications(),'unsupported')
  assert.deepEqual(f.receipts,[],'installation guidance must not contact the server or prompt the user')
 })
})
