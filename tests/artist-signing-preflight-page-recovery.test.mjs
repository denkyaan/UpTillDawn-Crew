import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'
import {createElement} from 'react'
import {eventArtistId,eventArtistWorkspacePath} from '../lib/events/event-artist-workspace.ts'
import {withRequestDeadline} from '../lib/request-deadline.ts'

const require=createRequire(import.meta.url)
const path='../app/(app)/portals/administration/modules/artists/[id]/agreement/signing-check/[versionId]/page.tsx'
const js=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{
 target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,
}}).outputText
const adminEvent='c38a8590-ab57-41d9-b307-83b11af591b8',id='778dff39-60e1-4dcc-bca5-ce56280d6409',versionId='28ff1c7d-15ae-4243-ace3-0a685f0595a1'
const fixtureScope={id,event_id:adminEvent}
const signing=eventArtistWorkspacePath(adminEvent,{view:'signing',bookingId:id,versionId})
const agreement=eventArtistWorkspacePath(adminEvent,{view:'agreement',bookingId:id})
const escaped=path=>path.replaceAll('&','&amp;')

function fixture({locale='en',scoped=true,user={approved:true,realIsAdmin:true},booking=()=>({data:fixtureScope,error:null}),preflight=()=>({ready:false,status:'draft',reasons:['dispatch_disabled','archive_verification_required']})}={}){
 const calls=[]
 const exports={}
 const stubs={
  'next/link':({href,children})=>createElement('a',{href},children),
  'next/navigation':{notFound(){throw new Error('NOT_FOUND')}},
  '@/lib/events/event-artist-workspace':{eventArtistId,eventArtistWorkspacePath},
  '@/lib/actions/auth':{getCurrentUser:async()=>user},
  '@/lib/request-deadline':{withRequestDeadline:(_,load)=>withRequestDeadline(35,load)},
  '@/lib/server-locale':{requestUiLocale:async()=>locale},
  '@/lib/supabase/crew-server':{createClient:async()=>({from(table){
   calls.push(table)
   let signal
   const q={select(){return q},eq(key,value){calls.push([key,value]);return q},
    retry(value){assert.equal(value,false);return q},abortSignal(value){signal=value;return q},
    async maybeSingle(){return booking(signal)}}
   return q
  }})},
  '@/lib/administration/contract-signing-operator-preflight':{getArtistSigningDispatchPreflight:async (input,signal)=>{calls.push(input);return preflight(input,signal)}}
 }
 new Function('exports','require',js)(exports,name=>Object.hasOwn(stubs,name)?stubs[name]:require(name))
 return {
  calls,render:async()=>renderToStaticMarkup(await exports.default({
   params:Promise.resolve({id,versionId,adminArtistEvent:scoped?adminEvent:undefined})
  }))
 }
}

for(const [locale,retry] of [['nl','Opnieuw proberen'],['fr','Réessayer'],['en','Try again'],['de','Erneut versuchen']]){
 test(`event signing handles a booking-read outage and recovers in the same scope (${locale})`,async()=>{
  let failed=true
  const page=fixture({locale,booking:()=>failed
   ?{data:null,error:{message:'private backend diagnostics'},status:503}
   :{data:fixtureScope,error:null,status:200}})
  const html=await page.render()
  assert.match(html,/role="alert"/)
  assert.ok(html.includes('href="'+escaped(signing)+'"'))
  assert.ok(html.includes('href="'+escaped(agreement)+'"'))
  assert.ok(html.includes(retry))
  assert.doesNotMatch(html,/role="status"|private backend diagnostics|\/portals\/administration/)
  assert.deepEqual(page.calls,['admin_artist_bookings',['id',id],['event_id',adminEvent]])
  failed=false
  assert.match(await page.render(),/role="status"/)
  assert.deepEqual(page.calls.at(-1),{bookingId:id,agreementVersionId:versionId})
 })
}

test('booking deadline aborts a pending read and never requests signing data',async()=>{
 let signal
 const page=fixture({booking:input=>{signal=input;return new Promise(()=>{})}})
 assert.match(await page.render(),/role="alert"/)
 assert.equal(signal.aborted,true)
 assert.equal(page.calls.length,3)
})

test('verified missing bookings, wrong scope and denied access remain not found',async()=>{
 for(const item of [{user:{approved:true,realIsAdmin:false}},
  {booking:()=>({data:null,error:null,status:200})},
  {booking:()=>({data:{...fixtureScope,event_id:versionId},error:null,status:200})},
  {booking:()=>({data:null,error:{code:'42501'},status:403})}]){
  const page=fixture(item)
  await assert.rejects(page.render(),/NOT_FOUND/)
  assert.equal(page.calls.some(x=>x?.agreementVersionId),false)
 }
})

test('incomplete signing replies preserve the local retry instead of crashing or promising success',async()=>{
 const expected='/portals/administration/modules/artists/'+id+'/agreement/signing-check/'+versionId
 for(const value of [[],{ready:false,status:'draft'},{ready:false,status:'draft',reasons:'unavailable'},{ready:true,status:'draft',reasons:[]},{ready:false,status:'unknown',reasons:[]}]){
  const page=fixture({scoped:false,preflight:()=>value})
  const html=await page.render()
  assert.match(html,/role="alert"/)
  assert.ok(html.includes('href="'+expected+'"'))
  assert.doesNotMatch(html,/role="status"/)
 }
})

test('a pending signing lookup finishes with the same-route retry',async()=>{
 let signal
 const page=fixture({preflight:(_,activeSignal)=>{signal=activeSignal;return new Promise(()=>{})}})
 const html=await page.render()
 assert.match(html,/role="alert"/)
 assert.ok(html.includes('href="'+escaped(signing)+'"'))
 assert.equal(signal.aborted,true)
 assert.deepEqual(page.calls.at(-1),{bookingId:id,agreementVersionId:versionId})
})
