const CACHE='uptilldawn-public-v19'
const LOCAL_OCR_CACHE='uptilldawn-ocr-v1'
const PUSH_PREFERENCE_CACHE='uptilldawn-push-preference-v1'
function pushPaused(){return caches.match('/__local_push_paused',{cacheName:PUSH_PREFERENCE_CACHE}).then(Boolean,()=>true)}
const PUBLIC_ASSETS=['/offline.html','/offline-public.html','/offline-content.js','/up-till-dawn-mark.webp']

self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(PUBLIC_ASSETS)))})
self.addEventListener('message',event=>{if(event.data?.type==='UPT_ACTIVATE_UPDATE')event.waitUntil(self.skipWaiting())})
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('uptilldawn-')&&key!==CACHE&&key!==LOCAL_OCR_CACHE&&key!==PUSH_PREFERENCE_CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()))})

async function privateOfflineResponse(){
 const cached=await caches.match('/offline.html')
 if(!cached)return cached
 const html=await cached.text()
 return new Response(html.replace('</body>','<script src="/offline-content.js"></script></body>'),{status:200,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})
}

self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return
 const url=new URL(event.request.url)
 if(url.origin!==self.location.origin)return
 if(event.request.mode==='navigate'){
  const publicRoute=url.pathname==='/login'||url.pathname.startsWith('/login/')||url.pathname==='/signup'||url.pathname==='/forgot-password'||url.pathname==='/verify-email'||url.pathname==='/disabled'||url.pathname==='/unauthorized'||url.pathname.startsWith('/auth/')
  event.respondWith(fetch(event.request).catch(()=>publicRoute?caches.match('/offline-public.html'):privateOfflineResponse()))
 }else if(url.pathname.startsWith('/vendor/ocr/')){
  event.respondWith(caches.open(LOCAL_OCR_CACHE).then(async cache=>{
   const hit=await cache.match(event.request)
   if(hit)return hit
   const response=await fetch(event.request)
   if(response.ok)event.waitUntil(cache.put(event.request,response.clone()).catch(()=>{}))
   return response
  }))
 }else if(PUBLIC_ASSETS.includes(url.pathname))event.respondWith(caches.match(event.request).then(hit=>hit||fetch(event.request)))
})

function safeLocalPath(value){return typeof value==='string'&&value.startsWith('/')&&!value.startsWith('//')&&!value.includes('\\')?value:'/notifications'}
async function notifyOpenClients(){const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windows)client.postMessage({type:'UPT_PUSH_REFRESH'})}
function readPushPayload(event){
 try{
  const payload=event.data?.json()
  return payload&&typeof payload==='object'&&!Array.isArray(payload)?payload:{}
 }catch{return {}}
}
async function updateAppBadge(count){
 if(!Number.isSafeInteger(count)||count<0)return
 try{
  if(count===0&&self.navigator.clearAppBadge)await self.navigator.clearAppBadge()
  else await self.navigator.setAppBadge?.(count)
 }catch{/* An unavailable badge never replaces delivery of the notification. */}
}
self.addEventListener('push',event=>{event.waitUntil((async()=>{
 if(await pushPaused())return
 const payload=readPushPayload(event)
 const title=payload.title||'Up Till Dawn',body=payload.body||'Je hebt een nieuwe melding.'
 const link=safeLocalPath(payload.link)
 const tag=payload.notificationId?'uptilldawn-'+payload.notificationId:'uptilldawn-notification'
 const promises=[self.registration.showNotification(title,{body,icon:'/up-till-dawn-mark.webp',badge:'/up-till-dawn-mark.webp',tag,renotify:true,data:{url:link,notificationId:payload.notificationId||null}}),notifyOpenClients(),self.registration.update().catch(()=>{}),updateAppBadge(payload.badgeCount)]
 await Promise.all(promises)
})())})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 const link=safeLocalPath(event.notification.data?.url),target=new URL(link,self.location.origin).href
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
  for(const client of windows){
   if(new URL(client.url).origin!==self.location.origin)continue
   try{
    const selected=client.url===target?client:await client.navigate?.(target)
    if(!selected)continue
    await selected.focus()
    return
   }catch{/* A window may have disappeared while the push click was running. */}
  }
  return self.clients.openWindow(target)
 })())
})
function decodeApplicationServerKey(value){const padding='='.repeat((4-(value.length%4))%4),base64=(value+padding).replace(/-/g,'+').replace(/_/g,'/'),raw=atob(base64);return Uint8Array.from(raw,char=>char.charCodeAt(0))}
async function renewPushSubscription(){if(await pushPaused())return false;const configResponse=await fetch('/api/push/config',{credentials:'include',cache:'no-store'});if(!configResponse.ok)return false;const config=await configResponse.json();if(await pushPaused())return false;const subscription=await self.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeApplicationServerKey(config.publicKey)});if(await pushPaused()){await subscription.unsubscribe();return false}const json=subscription.toJSON();if(!json.keys?.p256dh||!json.keys?.auth)return false;const saveResponse=await fetch('/api/push/subscription',{method:'POST',credentials:'include',headers:{'content-type':'application/json'},body:JSON.stringify({endpoint:subscription.endpoint,keys:json.keys})});if(!saveResponse.ok)return false;const receipt=await saveResponse.json();return receipt?.ok===true&&typeof receipt.id==='string'&&receipt.id.length===36&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(receipt.id)&&/[1-9a-f]/i.test(receipt.id)}
self.addEventListener('pushsubscriptionchange',event=>{event.waitUntil((async()=>{const renewed=await renewPushSubscription().catch(()=>false);if(!renewed)await notifyOpenClients()})())})
self.addEventListener('periodicsync',event=>{if(event.tag!=='uptilldawn-app-refresh')return;event.waitUntil(Promise.all([self.registration.update().catch(()=>{}),fetch('/manifest.webmanifest',{cache:'no-store'}).catch(()=>null),notifyOpenClients()]))})
