import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {existsSync,readFileSync} from 'node:fs'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const hrefs={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
const user={id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'}
const named={
 'crew-confirmation-form':['CrewConfirmationForm'],'notification-dismiss-button':['NotificationDismissButton'],
 'pending-submit-button':['PendingSubmitButton'],'notification-badge-sync':['NotificationBadgeSync'],
 'notification-open-link':['NotificationOpenLink'],'notification-write-form':['NotificationWriteForm'],
}
const source=new URL('../app/(app)/notifications/page.tsx',import.meta.url)
const root=new URL('../',import.meta.url)
const fixtureSource=id=>{
 if(id==='crew-server')return 'export const createClient=async()=>globalThis.__inboxSession.open?.()??globalThis.__inboxSession.db'
 if(id==='server-locale')return 'export const requestUiLocale=async()=>globalThis.__inboxSession.locale'
 if(id==='uptilldawn')return 'export function markNotificationRead(){};export function markAllNotificationsRead(){};'
 if(id==='link')return 'import {createElement} from "react";export default function Link({prefetch,...props}){return createElement("a",props)}'
 const controls={
  'notification-write-form':'export function NotificationWriteForm({children}){return createElement("form",null,children)}',
  'notification-dismiss-button':'export function NotificationDismissButton({id}){return createElement("button",{"data-dismiss":id??"all"},"Dismiss")}',
  'pending-submit-button':'export function PendingSubmitButton({children}){return createElement("button",{type:"submit"},children)}',
  'notification-badge-sync':'export function NotificationBadgeSync({count}){return createElement("i",{"data-badge":count})}',
  'notification-open-link':'export function NotificationOpenLink({href,children}){return createElement("a",{href,"data-open":"yes"},children)}',
 }
 if(controls[id])return 'import {createElement} from "react";'+controls[id]
 assert.ok(named[id],id)
 return named[id].map(name=>'export function '+name+'(){return null}').join(';')
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===source.href&&/^(next\/link|@\/lib\/(supabase\/crew-server|server-locale|actions\/uptilldawn)|@\/components\/.*)$/.test(id)){
   const fixture=fixtureSource(id.split('/').at(-1)).replace('"react"',JSON.stringify(import.meta.resolve('react')))
   return {url:'data:text/javascript,'+encodeURIComponent(fixture),shortCircuit:true}
  }
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const url=new URL(id+'.ts',context.parentURL)
   if(existsSync(url))return next(url.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(url!==source.href)return next(url,context)
  const {outputText}=ts.transpileModule(readFileSync(source,'utf8'),{
   fileName:'page.tsx',compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,
    jsx:ts.JsxEmit.ReactJSX,inlineSourceMap:true,inlineSources:true},
  })
  return {format:'module',source:outputText,shortCircuit:true}
 },
})
const {default:Page}=await import(source.href).finally(()=>hook.deregister())

test('notification inbox reports a temporary identity outage and keeps in-portal retry available',async()=>{
 const timer=globalThis.setTimeout
 globalThis.setTimeout=(callback,ms,...args)=>timer(callback,ms===3400?12:ms,...args)
 try{
  for(const [locale,copy] of Object.entries(hrefs)){
   for(const failure of ['upstream','network','timeout']){
    const getUser=()=>{
     if(failure==='network')return Promise.reject(new Error('Internal fixture detail'))
     if(failure==='timeout')return new Promise(()=>{})
     return Promise.resolve({data:{user:null},error:{status:503,message:'Internal fixture detail'}})
    }
    const fail=()=>assert.fail('Unconfirmed identity must not query an inbox')
    globalThis.__inboxSession={locale,db:{auth:{getUser},from:fail,rpc:fail}}
    const result=await Page({searchParams:Promise.resolve({scope:'administration',page:'2',view:'all'})})
    const html=renderToStaticMarkup(result)
    assert.match(html,/role="alert"/,locale+' '+failure)
    assert.ok(html.includes('<a href=""'),locale+' '+failure)
    assert.ok(html.includes(copy),locale+' '+failure)
    assert.doesNotMatch(html,/Internal fixture detail|<form|<button/)
   }
  }
  for(const error of [null,{status:401}]){
   globalThis.__inboxSession={locale:'nl',db:{auth:{getUser:async()=>({data:{user:null},error})}}}
   assert.equal(await Page(),null)
  }
 }finally{globalThis.setTimeout=timer;delete globalThis.__inboxSession}
})

test('inbox list, badge and fallback sample make no hidden transport retries',async()=>{
 const calls=[]
 const query=(name,value)=>{
  let retries
  const q={select:()=>q,eq:()=>q,neq:()=>q,order:()=>q,is:()=>q,range:()=>q,limit:()=>q,maybeSingle:()=>q,
   retry(enabled){retries=enabled;return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);calls.push([name,retries]);return q},
   then(resolve){return Promise.resolve({data:value,error:null}).then(resolve)},
  }
  return q
 }
 let reads=0
 globalThis.__inboxSession={locale:'en',db:{
  auth:{getUser:async()=>({data:{user},error:null})},
  from:table=>{assert.equal(table,'crew_notifications');return reads++?query('sample',null):query('page',[])},
  rpc:name=>{assert.equal(name,'upt_notification_badge_count');return query('badge',0)},
 }}
 try{
  const result=renderToStaticMarkup(await Page())
  assert.match(result,/No unread notifications/)
  assert.deepEqual(calls,[['page',false],['badge',false],['sample',false]])
 }finally{delete globalThis.__inboxSession}
})

const instant='2030-01-03T19:00:00Z'
const notice=(index,change={})=>({
 id:'ec010000-0000-4000-8000-'+String(index).padStart(12,'0'),
 title:'Notification fixture '+index,kind:'shift',body:'Fixture briefing ready.',
 read_at:null,created_at:instant,link:'/shifts',...change,
})
function inbox(t,{locale='en',page=[],sample=null,badge=0,pageError=null,badgeError=null,sampleError=null,sessionError=null}={}){
 const reads=[],actions=[]
 const make=(key,data,error)=>{
  const query={}
  for(const name of ['select','eq','neq','order','is','range','limit','maybeSingle']){
   query[name]=(...args)=>{actions.push([key,name,...args]);return query}
  }
  query.retry=enabled=>{assert.equal(enabled,false);return query}
  query.abortSignal=signal=>{assert.ok(signal instanceof AbortSignal);return query}
  query.then=(resolve,reject)=>{
   reads.push(key)
   return (error instanceof Error?Promise.reject(error):Promise.resolve({data,error})).then(resolve,reject)
  }
  return query
 }
 let lists=0
 globalThis.__inboxSession={locale,db:{
  auth:{getUser:async()=>({data:{user:sessionError?null:user},error:sessionError})},
  from(table){assert.equal(table,'crew_notifications');return lists++?make('sample',sample,sampleError):make('page',page,pageError)},
  rpc(name){assert.equal(name,'upt_notification_badge_count');return make('badge',badge,badgeError)},
 }}
 t.after(()=>delete globalThis.__inboxSession)
 return {reads,actions}
}

test('confirmed inbox renders exact individual controls and pagination while staying in the selected workspace',async t=>{
 const rows=Array.from({length:51},(_,i)=>notice(i+1,i===1?{read_at:instant,body:null,link:null}:{}))
 for(const [scope,prefix,locale]of [
  [undefined,'/notifications','en'],
  ['administration','/portals/administration/modules/notifications','nl'],
  ['promotion','/portals/promotion/notifications','fr'],
  [undefined,'/notifications','de'],
 ]){
  const f=inbox(t,{locale,page:rows,badge:50})
  const html=renderToStaticMarkup(await Page({searchParams:Promise.resolve({scope,view:'all',page:'2'})}))
  assert.equal((html.match(/<article\b/g)??[]).length,50)
  assert.ok(html.includes('Notification fixture 50')&&!html.includes('Notification fixture 51'))
  assert.match(html,/data-badge="50"/)
  assert.ok(html.includes('href="'+prefix+'?page=1&amp;view=all'))
  assert.ok(html.includes('href="'+prefix+'?page=3&amp;view=all'))
  assert.ok(html.includes('data-dismiss="'+rows[1].id+'"'))
  assert.ok(html.includes('name="notification_id" value="'+rows[0].id+'"'))
  assert.ok(!html.includes('name="notification_id" value="'+rows[1].id+'"'))
  assert.match(html,/data-dismiss="all"/)
  if(!scope)assert.match(html,/href="\/shifts" data-open="yes"/)
  assert.deepEqual(f.reads,['page','badge'])
  assert.ok(f.actions.some(x=>x[0]==='page'&&x[1]==='range'&&x[2]===50&&x[3]===100))
  assert.ok(!f.actions.some(x=>x[0]==='page'&&x[1]==='is'))
 }
})

test('inbox refuses to present a stale Unread row or an unacknowledged count as confirmed',async t=>{
 const read=notice(1,{read_at:instant})
 let f=inbox(t,{page:[read]})
 let html=renderToStaticMarkup(await Page({searchParams:Promise.resolve({view:'unread',scope:'administration',page:'2'})}))
 assert.match(html,/role="alert"/)
 assert.match(html,/href=""/)
 assert.doesNotMatch(html,/Notification fixture 1|<article|data-dismiss=/)
 assert.match(html,/\/portals\/administration\/modules\/notifications\?page=1&amp;view=unread/)
 assert.deepEqual(f.reads,['page','badge'])

 f=inbox(t,{page:[notice(2)],pageError:false,badgeError:0})
 html=renderToStaticMarkup(await Page())
 assert.match(html,/role="alert"/)
 assert.doesNotMatch(html,/Notification fixture 2|No unread notifications|data-badge=/)
 assert.deepEqual(f.reads,['page','badge'])

 f=inbox(t,{page:[],sample:{read_at:instant},sampleError:false})
 html=renderToStaticMarkup(await Page())
 assert.match(html,/Could not check the status of your entire inbox/)
 assert.doesNotMatch(html,/data-dismiss="all"/)
 assert.deepEqual(f.reads,['page','badge','sample'])
})

test('inbox distinguishes a failed page, failed badge, and an empty current page with prior notifications',async t=>{
 const confirmed=notice(1,{read_at:instant,link:'/notifications'})
 const shown=async(params={})=>renderToStaticMarkup(await Page({searchParams:Promise.resolve(params)}))
 const loadFailed=inbox(t,{page:[confirmed],pageError:{code:'57014'},badge:1})
 const hidden=await shown()
 assert.match(hidden,/role="alert"/)
 assert.doesNotMatch(hidden,/Notification fixture|data-dismiss/)
 assert.deepEqual(loadFailed.reads,['page','badge'])
 const missingBadge=inbox(t,{page:[confirmed],badgeError:{code:'57014'},sample:{read_at:null}})
 const alert=await shown({view:'all'})
 assert.match(alert,/role="alert"/)
 assert.match(alert,/notification/i)
 assert.match(alert,/data-dismiss="all"/)
 assert.doesNotMatch(alert,/data-badge=/)
 assert.deepEqual(missingBadge.reads,['page','badge','sample'])
 const emptyPage=inbox(t,{sample:{read_at:instant}})
 const offPage=await shown({page:'5',scope:'administration'})
 assert.match(offPage,/No notifications on this page/)
 assert.match(offPage,/data-dismiss="all"/)
 assert.doesNotMatch(offPage,/<form/)
 assert.deepEqual(emptyPage.reads,['page','badge','sample'])
})

test('inbox bounds a dropped list request and translates the real date in each locale',async t=>{
 const unavailable=inbox(t,{pageError:new Error('Synthetic transport disconnected')})
 const message=renderToStaticMarkup(await Page({}))
 assert.match(message,/role="alert"/)
 assert.doesNotMatch(message,/Synthetic transport disconnected|data-dismiss/)
 assert.deepEqual(unavailable.reads,['page','badge'])
 const escaped=value=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#x27;'}[char]))
 for(const [language,format]of [
  ['nl','nl-BE'],['en','en-BE'],['fr','fr-BE'],['de','de-BE'],
 ]){
  inbox(t,{locale:language,page:[notice(2,{link:'/notifications'})]})
  const html=renderToStaticMarkup(await Page({}))
  assert.ok(html.includes(escaped(new Date(instant).toLocaleString(format))))
  assert.match(html,/href="\/notifications" data-open="yes"/)
 }
})

test('inbox keeps localized in-place recovery if the data client fails to initialize or gives an incomplete reply',async t=>{
 const never=()=>assert.fail('an unconfirmed session cannot read an inbox or its badge')
 const db={auth:{getUser:async()=>({data:null,error:null})},from:never,rpc:never}
 t.after(()=>delete globalThis.__inboxSession)
 for(const [locale,copy] of Object.entries(hrefs)){
  for(const mode of ['unavailable client','incomplete session']){
   globalThis.__inboxSession={locale,db,...(mode==='unavailable client'?{open:async()=>{throw new Error('fixture start unavailable')}}:{})}
   const markup=renderToStaticMarkup(await Page({searchParams:Promise.resolve({scope:'administration',page:'2',view:'all'})}))
   assert.match(markup,/role="alert"/,mode)
   assert.match(markup,/<a href=""/,mode)
   assert.ok(markup.includes(copy),locale)
   assert.doesNotMatch(markup,/data-open|data-badge|fixture start unavailable|<form/,mode)
  }
 }
})

test('inbox returns retry on stalled client initialization and ignores the late client completely',async t=>{
 const fixtureReady=Promise.withResolvers(),clientReply=Promise.withResolvers()
 const never=()=>assert.fail('a late client cannot begin any authentication or inquiry')
 globalThis.__inboxSession={locale:'nl',open:()=>{fixtureReady.resolve();return clientReply.promise}}
 t.after(()=>delete globalThis.__inboxSession)
 t.mock.timers.enable({apis:['setTimeout']})
 const opened=Page({searchParams:Promise.resolve({scope:'promotion',view:'all'})})
 try{
  await fixtureReady.promise
  t.mock.timers.tick(3400)
  assert.match(renderToStaticMarkup(await opened),/Opnieuw proberen/)
 }finally{
  clientReply.resolve({auth:{getUser:never},from:never,rpc:never})
  await new Promise(setImmediate)
 }
})

test('inbox requires explicit session acknowledgement before loading or altering displayed account state',async t=>{
 const never=()=>assert.fail('an unacknowledged session must not load inbox content or update the badge')
 t.after(()=>delete globalThis.__inboxSession)
 for(const [locale,copy] of Object.entries(hrefs)){
  for(const session of [
   {data:{user}},{data:{user},error:false},{data:{user},error:0},{data:{user},error:''},
   {data:{user:{id:''}},error:null},{data:{},error:null},
  ]){
   globalThis.__inboxSession={locale,db:{auth:{getUser:async()=>session},from:never,rpc:never}}
   const html=renderToStaticMarkup(await Page({searchParams:Promise.resolve({scope:'administration',page:'2',view:'all'})}))
   assert.match(html,/role="alert"/,locale)
   assert.ok(html.includes(copy))
   assert.doesNotMatch(html,/data-open|data-badge|<form/,locale)
  }
  for(const session of [
   {data:{user:null},error:null},
   {data:null,error:{status:401}},
   {data:null,error:{status:403}},
   {data:null,error:{name:'AuthSessionMissingError'}},
  ]){
   globalThis.__inboxSession={locale,db:{auth:{getUser:async()=>session},from:never,rpc:never}}
   assert.equal(await Page(),null)
  }
 }
})

test('inbox does not call the first page empty when a later read observes a matching notification',async t=>{
 const show=async(view,page='1')=>renderToStaticMarkup(await Page({searchParams:Promise.resolve({view,page,scope:'administration'})}))
 for(const [view,sample] of [['unread',{read_at:null}],['all',{read_at:instant}],['all',{read_at:null}]]){
  const conflicting=inbox(t,{page:[],sample})
  const html=await show(view)
  assert.match(html,/Could not check the status of your entire inbox/)
  assert.match(html,/href=""/)
  assert.match(html,/data-dismiss="all"/,'the confirmed sample still proves an existing notification')
  assert.doesNotMatch(html,/No unread notifications|No notifications\./)
  assert.deepEqual(conflicting.reads,['page','badge','sample'])
 }
 for(const [view,page,sample,label] of [
  ['unread','1',{read_at:instant},/No unread notifications/],
  ['unread','1',null,/No unread notifications/],
  ['all','1',null,/No notifications\./],
  ['all','5',{read_at:null},/No notifications on this page/],
 ]){
  const ready=inbox(t,{page:[],sample})
  const html=await show(view,page)
  assert.match(html,label)
  assert.doesNotMatch(html,/role="alert"/)
  assert.deepEqual(ready.reads,['page','badge','sample'])
 }
})

test('inbox keeps confirmed entries and bulk actions when a separate badge snapshot reports too few unread entries',async t=>{
 const summary={nl:'De status van je volledige inbox kon niet worden gecontroleerd.',en:'Could not check the status of your entire inbox.',
  fr:'Impossible de vérifier l’état complet de votre boîte de réception.',de:'Der Status deines gesamten Posteingangs konnte nicht geprüft werden.'}
 for(const [locale,scope] of [['nl','administration'],['fr','promotion'],['en',undefined],['de','administration']]){
  for(const badge of [0,1,2,3]){
   const f=inbox(t,{locale,page:[notice(2),notice(1)],badge})
   const html=renderToStaticMarkup(await Page({searchParams:Promise.resolve({scope,view:'unread'})}))
   assert.match(html,/Notification fixture 1/)
   assert.match(html,/Notification fixture 2/)
   assert.match(html,/data-dismiss="all"/)
   if(badge<2){
    assert.ok(html.includes(summary[locale]),locale+' must say the global inbox state is unknown')
    assert.doesNotMatch(html,/data-badge=/,'A smaller count must not overwrite the device badge')
    assert.match(html,/href=""/,'The user can refresh without leaving their workspace')
   }else{
    assert.match(html,new RegExp('data-badge="'+badge+'"'))
    assert.ok(!html.includes(summary[locale]))
   }
   assert.deepEqual(f.reads,['page','badge'])
  }
 }
})

test('older attendance notices remain actionable without counting against the SQL badge vintage window',async t=>{
 const oldAttendance=['check_ins','check_outs','break_warning'].map((kind,i)=>notice(i+1,{kind,created_at:'2025-01-03T19:00:00Z'}))
 const f=inbox(t,{page:oldAttendance,badge:0})
 const html=renderToStaticMarkup(await Page({searchParams:Promise.resolve({view:'unread'})}))
 assert.match(html,/data-badge="0"/)
 assert.doesNotMatch(html,/Could not check the status of your entire inbox/)
 assert.match(html,/data-dismiss="all"/)
 assert.match(html,/Mark all as read/)
 assert.deepEqual(f.reads,['page','badge'])
})
