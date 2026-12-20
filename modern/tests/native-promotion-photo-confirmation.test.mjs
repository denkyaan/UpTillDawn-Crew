import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalOperationsActionIds,finalOperationsActionResponse} from '../src/api/native-final-operations-actions.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const actor='aaaabbbb-cccc-4ddd-8eee-000000000001'
const subject='aaaabbbb-cccc-4ddd-8eee-000000000002'
const receipt='aaaabbbb-cccc-4ddd-8eee-000000000003'
for(const reference of [false,true])for(const mode of ['accepted','png','lost','mismatch','no-read','rejected','upload-rejected','upload-lost','upload-incomplete','video-not-photo','truncated-png','receipt-minimal-query']){
 test((reference?'Reference photo ':'Proof photo ')+mode,async()=>{
  const action=finalOperationsActionIds.find(x=>x.endsWith(reference?'#registerReference':'#submitPromotionEvidence'))
  const rpc=reference?'upt_admin_register_promotion_reference':'upt_submit_promotion_evidence'
  const table=reference?'promotion_reference_media':'promotion_evidence'
  const key=reference?'task_id':'assignment_id',actorKey=reference?'created_by':'submitted_by'
  const hashKey=reference?'sha256':'evidence_sha256'
  const f=new FormData()
  f.set(key,subject)
  const png=mode==='png'||mode==='truncated-png'
  const image=mode==='video-not-photo'?Uint8Array.of(0x1a,0x45,0xdf,0xa3):mode==='truncated-png'?Uint8Array.of(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a):png?Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0JsAAAAASUVORK5CYII=','base64'):new Uint8Array([0xff,0xd8,0xff,0xd9])
  f.set(reference?'reference':'evidence',new File([image],mode==='video-not-photo'?'fixture.webm':png?'fixture.png':'fixture.jpg',{type:mode==='video-not-photo'?'video/webm':png?'image/png':'image/jpeg'}))
  const body=new FormData()
  body.set('_id',action)
  body.set('_args',JSON.stringify(encode([f],body)))
  const language={mismatch:'fr','no-read':'en',rejected:reference?'de':'nl'}[mode]??'fr'
  const cookie=mode==='upload-lost'?'session=valid; uptilldawn-language=de':mode==='upload-incomplete'?'theme=dark; badge=1':null
  const request=new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','Accept-Language':mode==='upload-incomplete'?'it':language,...(cookie?{Cookie:cookie}:{})},body})
  const kept=new Set(), calls=[], where={}
  let expected
  const db={
   auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
   rpc:async(name,args)=>{
    if(name==='upt_current_session_context')return {data:[{id:actor,approved:true,role:reference?'admin':'staff',effective_role:reference?'admin':'staff',is_owner:false,account_blocked:false}],error:null}
    if(name==='upt_is_admin')return {data:reference,error:null}
    if(name==='upt_my_portal_assignments')return {data:[{portal:'promotion',role:'promoter',approved:true,revoked_at:null}],error:null}
    if(name==='upt_promotion_is_blocked')return {data:false,error:null}
    assert.equal(name,rpc)
    calls.push(name)
    const path=args.p_storage_path??args.p_path
    assert.ok(kept.has(path))
    expected={[key]:subject,[actorKey]:actor,storage_path:path,[hashKey]:args.p_sha256}
    if(mode==='accepted'||mode==='png')return {data:receipt,error:null}
    if(mode==='rejected')return {error:{code:'42501'}}
    if(mode==='lost'||mode==='receipt-minimal-query')return {data:null,error:{message:'gateway lost the response'}}
    throw Error('connection closed')
   },
   from(name){
    if(name==='task_assignments'){
     const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{id:subject,status:'IN PROGRESS',confirmed_at:'2026-12-13T10:00:00Z',portal_scope:'promotion'},error:null})}
     return q
    }
    assert.equal(name,table)
    calls.push('lookup')
    const q={select:()=>q,eq:(key,value)=>{where[key]=value;return q},retry:()=>q,abortSignal:()=>q,
     maybeSingle:async()=>{
      if(mode==='no-read')throw Error('offline')
      return {data:mode==='lost'||mode==='receipt-minimal-query'?{id:receipt,...expected}:mode==='mismatch'?{id:receipt,...expected,[hashKey]:'0'.repeat(64)}:null,error:null}
     }}
    return q
   },
   storage:{from:bucket=>{
    assert.equal(bucket,'work-media')
    return {upload:async(path)=>{
      calls.push('upload')
      if(mode==='upload-rejected')return {error:{message:'Storage refused the file'}}
      kept.add(path)
      if(mode==='upload-lost')throw Error('Storage reply lost')
      if(mode==='upload-incomplete')return {}
      return {error:null}
     },
     remove:async paths=>{calls.push('remove');paths.forEach(p=>kept.delete(p));return {error:null}}}
   }}
  }
  const response=await finalOperationsActionResponse(request,db,action)
  if(mode==='video-not-photo'||mode==='truncated-png'){
   assert.deepEqual(calls,[],'selecting the wrong type or an incomplete photo must not upload it')
   assert.equal(response.status,422)
   assert.equal(kept.size,0)
   return
  }
  if(mode.startsWith('upload-')){
   assert.deepEqual(calls,['upload'],'a non-confirmed upload cannot start registration or cleanup')
   const rejected=mode==='upload-rejected'
   assert.equal(response.status,rejected?422:409)
   assert.equal(kept.size,rejected?0:1)
   const result=await response.json()
   assert.equal(result.code,rejected?'action_failed':'promotion_photo_unconfirmed')
   if(!rejected)assert.match(result.error,mode==='upload-lost'?/vor einem weiteren Upload/i:/voordat je opnieuw uploadt/i)
   return
  }
  assert.equal(kept.size,1,'never remove potentially registered media')
  const lookedUp=!['accepted','png','rejected'].includes(mode)
  assert.deepEqual(calls,lookedUp?['upload',rpc,'lookup']:['upload',rpc])
  if(lookedUp)assert.deepEqual(where,expected)
  const ok=mode==='accepted'||mode==='png'||mode==='lost'||mode==='receipt-minimal-query'
  assert.equal(response.status,ok?200:mode==='rejected'?422:409)
  const result=await response.json()
  if(ok)assert.equal(result.refresh,true)
  else if(mode==='rejected')assert.equal(result.code,'action_failed')
  else{
   assert.equal(result.code,'promotion_photo_unconfirmed')
   assert.match(result.error,{fr:/avant de/i,en:/before uploading again/i,de:/vor einem weiteren Upload/i,nl:/voordat je opnieuw uploadt/i}[language])
   assert.equal(response.headers.get('cache-control'),'private, no-store')
  }
 })
}
