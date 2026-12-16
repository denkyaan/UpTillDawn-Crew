import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {awaitMakerProposal,MakerProposalWaitError} from '../lib/maker-proposal-wait.ts'

const files=['../app/api/god/code-assistant/route.ts','../app/api/edit-assistant/route.ts']
 .map(path=>new URL(path,import.meta.url).href)
const stubs={
 '@opennextjs/cloudflare':'export const getCloudflareContext=()=>({env:{AI:globalThis.proposalFixture.ai}})',
 'next/headers':'export const cookies=async()=>({get:()=>undefined})',
 '@/lib/supabase/crew-server':'export const createClient=async()=>globalThis.proposalFixture.client',
 '@/lib/god-studio-server':`
  export const authorizeStudio=async()=>globalThis.proposalFixture.authorize()
  export class StudioError extends Error{constructor(message,status){super(message);this.status=status}}
  export function studioResponse(body,status=200){return Response.json(body,{status,headers:{'cache-control':'no-store'}})}
  export const studioFailure=e=>studioResponse({error:'unavailable'},e instanceof StudioError?e.status:500)
  export const studioBody=request=>request.json()
 `,
}
const hooks=registerHooks({resolve(id,context,next){
 if(files.includes(context.parentURL)){
  if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const routes=await Promise.all(files.map(file=>import(file))).finally(()=>hooks.deregister())
const origin='https://fixture.invalid'
const code={message:'Review the heading',files:[{path:'app/page.tsx',content:'export default function Page(){return null}'}]}
const rule={role:'admin',feature_key:'settings',label:'Settings',group_key:'general',visible:true,enabled:true,condition_key:'always',sort_order:10}
const edit={message:'Review the settings label',role:'admin',path:'/admin',rules:[rule]}
const path=['/api/god/code-assistant','/api/edit-assistant']
function request(i,signal,body=[code,edit][i]){
 return new Request(origin+path[i],{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body),signal})
}
function setup(ai,approved=true){
 const calls=[]
 globalThis.proposalFixture={ai,authorize:()=>calls.push('studio-authorized'),
  client:{auth:{getUser:async()=>({data:{user:approved?{id:'maker-fixture'}:null}})},
   rpc:async(name)=>{calls.push(name);assert.equal(name,'upt_current_is_owner');return {data:approved,error:null}}
  },
 }
 return calls
}
test('legacy code and editor routes ignore late replies and return a retryable result',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 for(let i=0;i<routes.length;i++){
  let finish,start,count=0
  const started=new Promise(resolve=>{start=resolve})
  setup({run:()=>{count++;start();return new Promise(resolve=>{finish=resolve})}})
  try{
   const pending=routes[i].POST(request(i))
   await started
   t.mock.timers.tick(18_000)
   const result=await pending
   assert.equal(result.status,504)
   assert.equal(result.headers.get('cache-control'),'no-store')
   assert.match((await result.json()).error,/niet op tijd/)
   finish({response:{answer:'Late answer',changes:[],patches:[]}})
   assert.equal(count,1)
  }finally{delete globalThis.proposalFixture}
 }
})

test('legacy routes still return structured read-only proposals and reject unusable results',async()=>{
 for(let i=0;i<routes.length;i++){
  const result=i?{answer:'Review',patches:[]}:{answer:'Review',changes:[]}
  const calls=setup({run:async()=>({response:JSON.stringify(result)})})
  try{
   const response=await routes[i].POST(request(i))
   assert.equal(response.status,200)
   assert.equal((await response.json()).answer,'Review')
   assert.deepEqual(calls,[i?'upt_current_is_owner':'studio-authorized'])
   globalThis.proposalFixture.ai={run:async()=>({response:'not JSON'})}
   assert.equal((await routes[i].POST(request(i))).status,502)
   assert.equal((await routes[i].POST(request(i,undefined,{message:''}))).status,400)
   globalThis.proposalFixture.ai=undefined
   assert.equal((await routes[i].POST(request(i))).status,503)
  }finally{delete globalThis.proposalFixture}
 }
})

test('disconnected requests never start a fresh provider operation or retry',async()=>{
 const cancel=new AbortController()
 cancel.abort()
 await assert.rejects(awaitMakerProposal({signal:cancel.signal},()=>assert.fail('provider invoked after abort')),
  failure=>failure instanceof MakerProposalWaitError&&failure.status===408)
 const stillActive=new AbortController()
 const rejection=Error('fixture invalid provider result')
 await assert.rejects(awaitMakerProposal({signal:stillActive.signal},async()=>{throw rejection}),{message:rejection.message})
})
