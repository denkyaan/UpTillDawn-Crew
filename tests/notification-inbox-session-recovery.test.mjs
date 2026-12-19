import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {renderToStaticMarkup} from 'react-dom/server'

const hrefs={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
const user={id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'}
const named={
 'crew-confirmation-form':['CrewConfirmationForm'],'notification-dismiss-button':['NotificationDismissButton'],
 'pending-submit-button':['PendingSubmitButton'],'notification-badge-sync':['NotificationBadgeSync'],
 'notification-open-link':['NotificationOpenLink'],'notification-write-form':['NotificationWriteForm'],
}
const fixture={name:'inbox-session-fixture',setup(b){
 b.onResolve({filter:/^(next\/link|@\/lib\/(supabase\/crew-server|server-locale|actions\/uptilldawn)|@\/components\/.*)$/},args=>({path:args.path,namespace:'inbox-fixture'}))
 b.onLoad({filter:/.*/,namespace:'inbox-fixture'},({path})=>{
  const id=path.split('/').at(-1)
  if(id==='crew-server')return {contents:'export const createClient=async()=>globalThis.__inboxSession.db'}
  if(id==='server-locale')return {contents:'export const requestUiLocale=async()=>globalThis.__inboxSession.locale'}
  if(id==='uptilldawn')return {contents:'export function markNotificationRead(){};export function markAllNotificationsRead(){};'}
  if(id==='link')return {contents:'import {createElement} from "react";export default function Link({prefetch,...props}){return createElement("a",props)}',resolveDir:process.cwd()}
  assert.ok(named[id],id)
  return {contents:named[id].map(name=>'export function '+name+'(){return null}').join(';')}
 })
 b.onResolve({filter:/^@\//},a=>b.resolve(resolve(process.cwd(),a.path.slice(2)),{kind:a.kind,resolveDir:process.cwd()}))
}}
const {outputFiles}=await build({
 entryPoints:['app/(app)/notifications/page.tsx'],
 bundle:true,format:'cjs',platform:'node',jsx:'automatic',write:false,external:['react','react/jsx-runtime'],plugins:[fixture],
})
const mod={exports:{}}
new Function('module','exports','require',outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
const Page=mod.exports.default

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
