import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

export const productionOrigin='https://crew.uptilldawn.workers.dev'
export const productionMarkerPath='/uptilldawn-release.json'
const releaseShaPattern=/^[a-f0-9]{40}$/
const jobId=/^[1-9][0-9]{0,17}$/
const attemptId=/^[1-9][0-9]{0,3}$/
const fail=()=>Error('Production release marker does not prove the requested run, attempt and snapshot.')

export function productionMarker({releaseSha,runId,runAttempt}){
 if(!releaseShaPattern.test(releaseSha??'')||!jobId.test(runId??'')||!attemptId.test(runAttempt??'')||
    [releaseSha,runId,runAttempt].some(value=>typeof value!=='string'))throw fail()
 return {version:1,environment:'production',releaseSha,runId,runAttempt}
}

const canonicalMarker=marker=>Buffer.from(JSON.stringify(marker)+'\n')

export async function verifyServedProductionMarker(input,{read=fetch}={}){
 const expected=productionMarker(input)
 const url=new URL(productionMarkerPath,productionOrigin)
 // Each attempt has a separate cache key; a stale marker remains invalid
 // even on HTTP 200. No redirects, cookies, or provider credentials.
 url.searchParams.set('proof',expected.runId+'-'+expected.runAttempt)
 const reply=await read(url,{
  method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8_000),
  headers:{Accept:'application/json','Cache-Control':'no-cache, no-store'},
 })
 if(reply.status!==200||reply.redirected||
    reply.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||
    !reply.body)throw fail()
 const reader=reply.body.getReader()
 const bytes=[]
 let size=0
 try{
  while(true){
   const {done,value}=await reader.read()
   if(done)break
   size+=value.byteLength
   if(size>1024)throw fail()
   bytes.push(value)
  }
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 if(!Buffer.concat(bytes).equals(canonicalMarker(expected)))throw fail()
 return {...expected,origin:productionOrigin,publicMarkerVerified:true}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [operation]=process.argv.slice(2)
 if(process.argv.length!==3||!['--prepare','--verify-build','--verify'].includes(operation)||
    process.env.GITHUB_EVENT_NAME!=='workflow_dispatch'||process.env.GITHUB_REF!=='refs/heads/main'||
    process.env.GITHUB_REPOSITORY!=='denkyaan/UpTillDawn-Crew'||
    process.env.NEXT_PUBLIC_APP_URL!==productionOrigin)throw fail()
 const expected=productionMarker({releaseSha:process.env.RELEASE_SHA,runId:process.env.GITHUB_RUN_ID,runAttempt:process.env.GITHUB_RUN_ATTEMPT})
 const checkedOut=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
 if(checkedOut!==expected.releaseSha)throw fail()
 const marker=resolve('public'+productionMarkerPath)
 if(operation==='--prepare'){
  writeFileSync(marker,canonicalMarker(expected),{flag:'wx'})
 }else if(operation==='--verify-build'){
  if(!readFileSync(resolve('.open-next/assets'+productionMarkerPath)).equals(canonicalMarker(expected)))throw fail()
 }else{
  if(!readFileSync(marker).equals(canonicalMarker(expected))||
     !readFileSync(resolve('.open-next/assets'+productionMarkerPath)).equals(canonicalMarker(expected)))throw fail()
  let observed
  for(let i=0;i<4;i++){
   try{observed=await verifyServedProductionMarker(expected);break}
   catch{if(i<3)await new Promise(resolve=>setTimeout(resolve,2000))}
  }
  if(!observed)throw fail()
  const path=resolve('test-results/production-rollout/verified-release.json')
  mkdirSync(dirname(path),{recursive:true})
  writeFileSync(path,JSON.stringify({...observed,workflow:'deploy-cloudflare.yml',verifiedAt:new Date().toISOString()})+'\n',{flag:'wx',mode:0o600})
  console.log('Production alias confirmed the exact release and workflow attempt.')
 }
}
