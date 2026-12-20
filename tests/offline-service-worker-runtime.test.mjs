import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createContext,Script} from 'node:vm'

const swPath=fileURLToPath(new URL('../public/sw.js',import.meta.url))
const source=readFileSync(swPath,'utf8')
const origin='http://127.0.0.1:8000'
const assets=['/offline.html','/offline-public.html','/offline-content.js','/up-till-dawn-mark.webp']
function fixture(){
 const handlers=new Map(),history=[],cacheName=source.match(/const CACHE='([^']+)'/)?.[1]
 let network=async()=>{throw new Error('test network offline')},ocrCached=null,pushPaused=false
 const cache={addAll:async paths=>{history.push(['precache',Array.from(paths)])},
  match:async()=>ocrCached,put:async(request,response)=>{history.push(['put',request.url,response.status])}}
 const caches={
  open:async name=>{history.push(['open',name]);return cache},
  keys:async()=>['uptilldawn-public-v16','uptilldawn-ocr-v1',cacheName,'uptilldawn-push-preference-v1','unrelated'],
  delete:async key=>{history.push(['delete',key]);return true},
  match:async (input,options)=>options?.cacheName==='uptilldawn-push-preference-v1'?(pushPaused?new Response('1'):undefined):typeof input!=='string'?null:new Response(input==='/offline.html'?'<main>Private fixture</main></body>':'<main>Public fixture</main>',{headers:{'content-type':'text/html'}}),
 }
 let windows=[]
 const self={location:{origin},addEventListener:(type,fn)=>handlers.set(type,fn),skipWaiting:async()=>{history.push(['skip'])},
  clients:{claim:async()=>{history.push(['claim'])},matchAll:async()=>windows,
   openWindow:async url=>history.push(['window',url])},
  registration:{update:async()=>history.push(['update']),showNotification:async(title,options)=>history.push(['notification',title,options]),
   pushManager:{subscribe:async()=>({endpoint:'http://127.0.0.1:8000/local-subscription',toJSON:()=>({endpoint:'http://127.0.0.1:8000/local-subscription',keys:{p256dh:'fixture-a',auth:'fixture-b'}})})}},
  navigator:{setAppBadge:async n=>history.push(['badge',n]),clearAppBadge:async()=>history.push(['badge-cleared'])}}
 new Script(source,{filename:swPath}).runInContext(createContext({self,caches,URL,Response,atob,fetch:(...args)=>network(...args)}))
 const dispatch=(name,fields={})=>{
  const promises=[]
  let response
  handlers.get(name)({...fields,waitUntil:promise=>promises.push(promise),respondWith:value=>{response=value}})
  return {pending:Promise.all(promises),response}
 }
 return {cacheName,history,dispatch,navigator:self.navigator,setNetwork:handler=>{network=handler},setOcrCache:value=>{ocrCached=value},setWindows:value=>{windows=value},setPaused:value=>{pushPaused=value}}
}

test('offline Worker waits for activation and removes only replaced app cache',async()=>{
 const {cacheName,history,dispatch}=fixture()
 await dispatch('install').pending
 assert.deepEqual(history,[['open',cacheName],['precache',assets]])
 await dispatch('message',{data:{type:'other'}}).pending
 assert.equal(history.some(([action])=>action==='skip'),false)
 await dispatch('message',{data:{type:'UPT_ACTIVATE_UPDATE'}}).pending
 await dispatch('activate').pending
 assert.deepEqual(history.slice(2),[['skip'],['delete','uptilldawn-public-v16'],['claim']])
})

test('offline Worker keeps public fallback separate and injects operational content for private navigation',async()=>{
 const {dispatch}=fixture()
 const request=path=>({url:origin+path,method:'GET',mode:'navigate'})
 const open=path=>dispatch('fetch',{request:request(path)}).response
 for(const route of ['/login','/login/administration','/auth/reset']){
  const response=await open(route)
  assert.equal(await response.text(),'<main>Public fixture</main>')
 }
 const privatePage=await open('/events')
 assert.equal(privatePage.headers.get('cache-control'),'no-store')
 assert.equal(await privatePage.text(),'<main>Private fixture</main><script src="/offline-content.js"></script></body>')
 assert.equal(dispatch('fetch',{request:{...request('/events'),method:'POST'}}).response,undefined)
 assert.equal(dispatch('fetch',{request:{...request('/events'),url:'https://example.invalid/events'}}).response,undefined)
})

test('offline Worker serves OCR cache hits and stores only successful local responses',async()=>{
 const {dispatch,setNetwork,setOcrCache,history}=fixture()
 const request={url:origin+'/vendor/ocr/model',method:'GET',mode:'cors'}
 setOcrCache(new Response('cached'))
 assert.equal(await (await dispatch('fetch',{request}).response).text(),'cached')
 setOcrCache(null)
 setNetwork(async()=>new Response('no file',{status:404}))
 assert.equal((await dispatch('fetch',{request}).response).status,404)
 assert.equal(history.some(([action])=>action==='put'),false)
 setNetwork(async()=>new Response('updated'))
 assert.equal(await (await dispatch('fetch',{request}).response).text(),'updated')
 assert.deepEqual(history.at(-1),['put',request.url,200])
})

test('offline Worker shows a scoped notification and focuses or opens its same-origin page',async()=>{
 const {dispatch,history,setWindows}=fixture()
 setWindows([{url:origin+'/events',postMessage:message=>history.push(['refresh',message.type]),
  async navigate(url){history.push(['navigate',url]);return this},focus:async()=>history.push(['focus'])}])
 await dispatch('push',{data:{json:()=>({title:'Fixture',body:'Offline notice',link:'/tasks',notificationId:'n1',badgeCount:2})}}).pending
 const call=history.find(([action])=>action==='notification')
 assert.equal(call[1],'Fixture')
 assert.equal(call[2].tag,'uptilldawn-n1')
 assert.equal(call[2].data.url,'/tasks')
 assert.ok(history.some(([action,n])=>action==='badge'&&n===2))
 assert.ok(history.some(([action,value])=>action==='refresh'&&value==='UPT_PUSH_REFRESH'))
 const notification={data:{url:'/tasks'},close:()=>history.push(['close'])}
 await dispatch('notificationclick',{notification}).pending
 assert.deepEqual(history.slice(-3),[['close'],['navigate',origin+'/tasks'],['focus']])
 setWindows([])
 await dispatch('notificationclick',{notification:{data:{},close:()=>{}}}).pending
 assert.deepEqual(history.at(-1),['window',origin+'/notifications'])
})

test('offline Worker renews a synthetic subscription and falls back to refreshing open clients on failure',async()=>{
 const {dispatch,history,setNetwork,setWindows}=fixture()
 let saved
 setWindows([{url:origin,postMessage:message=>history.push(['refresh',message.type])}])
 setNetwork(async(path,options)=>{
  if(path==='/api/push/config')return new Response(JSON.stringify({publicKey:'AQ'}))
  assert.equal(path,'/api/push/subscription')
  assert.equal(options.method,'POST')
  saved=JSON.parse(options.body)
  return Response.json({ok:true,id:'1943397b-a8c0-496c-9e44-2051a3303341'})
 })
 await dispatch('pushsubscriptionchange').pending
 assert.equal(saved.endpoint,origin+'/local-subscription')
 assert.equal(history.some(([action])=>action==='refresh'),false)
 setNetwork(async(path)=>path==='/api/push/config'?Response.json({publicKey:'AQ'}):Response.json({ok:true,id:null}))
 await dispatch('pushsubscriptionchange').pending
 assert.deepEqual(history.at(-1),['refresh','UPT_PUSH_REFRESH'])
 setNetwork(async()=>new Response('{}',{status:503}))
 await dispatch('pushsubscriptionchange').pending
 assert.deepEqual(history.at(-1),['refresh','UPT_PUSH_REFRESH'])
})

test('only the configured periodic refresh tag checks the manifest and signals synthetic clients',async()=>{
 const {dispatch,history,setNetwork,setWindows}=fixture()
 setWindows([{url:origin,postMessage:message=>history.push(['refresh',message.type])}])
 setNetwork(async(path,options)=>{
  assert.equal(path,'/manifest.webmanifest')
  assert.equal(options.cache,'no-store')
  history.push(['manifest'])
  return new Response('{}')
 })
 await dispatch('periodicsync',{tag:'not-the-refresh-tag'}).pending
 assert.deepEqual(history,[])
 await dispatch('periodicsync',{tag:'uptilldawn-app-refresh'}).pending
 assert.deepEqual(history,[['update'],['manifest'],['refresh','UPT_PUSH_REFRESH']])
})

test('device opt-out stops delayed push display and worker re-enrollment without changing the app badge',async()=>{
 const {dispatch,history,setNetwork,setPaused}=fixture()
 setPaused(true)
 setNetwork(async()=>{history.push(['unexpected network']);throw Error('must not fetch')})
 await dispatch('pushsubscriptionchange').pending
 await dispatch('push',{data:{json:()=>({title:'No notification',badgeCount:8})}}).pending
 assert.deepEqual(history,[])
})

test('empty or invalid notification data still shows a generic notification and clears a zero badge',async()=>{
 for(const data of [undefined,{json:()=>null},{json:()=>{throw SyntaxError('Truncated fixture')}}]){
  const {dispatch,history}=fixture()
  await dispatch('push',{data}).pending
  const notification=history.find(([action])=>action==='notification')
  assert.equal(notification[1],'Up Till Dawn')
  assert.equal(notification[2].body,'Je hebt een nieuwe melding.')
  assert.equal(notification[2].data.url,'/notifications')
 }
 const {dispatch,history}=fixture()
 await dispatch('push',{data:{json:()=>({badgeCount:0})}}).pending
 assert.ok(history.some(([action])=>action==='badge-cleared'))
})

test('a notification click retries the next tab when a stale tab cannot navigate',async()=>{
 const {dispatch,history,setWindows}=fixture()
 const target=origin+'/tasks'
 setWindows([{url:origin+'/events',navigate:async()=>{history.push(['stale']);throw Error('Closed tab')}},
  {url:target,focus:async()=>history.push(['already there'])}])
 await dispatch('notificationclick',{notification:{data:{url:'/tasks'},close:()=>history.push(['close'])}}).pending
 assert.deepEqual(history,[['close'],['stale'],['already there']])
})

test('a notification click with no usable tab opens the requested page instead of focusing the wrong one',async()=>{
 const {dispatch,history,setWindows}=fixture()
 const target=origin+'/tasks'
 setWindows([{url:origin+'/events',focus:async()=>history.push(['wrong tab'])},
  {url:origin+'/office',navigate:async()=>null,focus:async()=>history.push(['lost tab'])},
  {url:target,focus:async()=>{throw Error('Tab closed during focus')}}])
 await dispatch('notificationclick',{notification:{data:{url:'/tasks'},close:()=>{}}}).pending
 assert.deepEqual(history,[['window',target]])
})

test('automatic notification renewals remain unconfirmed for a placeholder subscription receipt',async()=>{
 const {dispatch,history,setNetwork,setWindows}=fixture()
 const write=[]
 setWindows([{url:origin,postMessage:message=>history.push(['refresh',message.type])}])
 setNetwork(async(path,options)=>{
  if(path==='/api/push/config')return Response.json({publicKey:'AQ'})
  assert.equal(path,'/api/push/subscription')
  assert.equal(options.method,'POST')
  write.push(path)
  return Response.json({ok:true,id:'00000000-0000-0000-0000-000000000000'})
 })
 await dispatch('pushsubscriptionchange').pending
 assert.deepEqual(write,['/api/push/subscription'])
 assert.deepEqual(history,[['refresh','UPT_PUSH_REFRESH']])
})

test('service worker updates only numeric confirmed badge counts and preserves notifications if badges are unsupported',async()=>{
 for(const mode of ['native clear','set only','clear only','no methods','device refuses badges']){
  const {dispatch,history,navigator}=fixture()
  if(mode==='set only'||mode==='no methods')delete navigator.clearAppBadge
  if(mode==='clear only'||mode==='no methods')delete navigator.setAppBadge
  if(mode==='device refuses badges')navigator.setAppBadge=async()=>{throw Error('Badge permissions unavailable')}
  for(const badgeCount of [4,0,null,'4',1.25,Infinity,-1,Number.MAX_SAFE_INTEGER+1])
   await dispatch('push',{data:{json:()=>({title:'Run sheet changed',badgeCount})}}).pending
  const badges=history.filter(([kind])=>kind==='badge'||kind==='badge-cleared')
  assert.deepEqual(badges,{
   'native clear':[['badge',4],['badge-cleared']],
   'set only':[['badge',4],['badge',0]],
   'clear only':[['badge-cleared']],
   'no methods':[],
   'device refuses badges':[['badge-cleared']],
  }[mode],mode)
  assert.equal(history.filter(([kind])=>kind==='notification').length,8,mode)
 }
})
