import assert from 'node:assert/strict'
import test from 'node:test'
import {registerHooks} from 'node:module'
import {createHash} from 'node:crypto'
import {encode} from '../lib/migration/wire.ts'
import {finalOperationsActionResponse} from '../modern/src/api/native-final-operations-actions.ts'

const sources={
 evidence:'app/(app)/portals/promotion/tasks/page.tsx',
 reference:'app/(app)/portals/administration/promotion-discipline/page.tsx',
}
const paths=['app___app___portals__promotion__tasks__page','app___app___portals__administration__promotion-discipline__page']
 .map(p=>new URL('../lib/migration/generated/'+p+'.ts',import.meta.url).href)
const mocks={
 'server-only':'',
 'next/cache':'export const revalidatePath=value=>globalThis.promoMediaFixture.refresh.push(value)',
 'next/navigation':"export const redirect=path=>{throw Error('REDIRECT:'+path)}",
 '@/lib/actions/auth':'export const getCurrentUser=async()=>globalThis.promoMediaFixture.user',
 '@/lib/supabase/crew-server':'export const createClient=async()=>globalThis.promoMediaFixture.db',
}
const hook=registerHooks({resolve(id,context,next){
 if(paths.includes(context.parentURL)&&Object.hasOwn(mocks,id))
  return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const [evidence,reference]=await Promise.all(paths.map(p=>import(p))).finally(()=>hook.deregister())

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,subject,record,other]=[1,2,3,4].map(id)
const bytes=new Uint8Array([255,216,255,217])
const hash=createHash('sha256').update(bytes).digest('hex')
const ok=data=>({data,error:null})
function fixture({
 status='IN PROGRESS',blocked=false,readId=subject,scope='promotion',
 write='confirm',lookup='exact',admin=true,moderationResult=ok(null),uploadResult,cleanupResult,preflight,confirmedAt=null,
}={}){
 const sent=[],queries=[],refresh=[],uploads=[],removed=[]
 const user={id:actor,approved:true,account_blocked:false,isOwner:false,realIsAdmin:admin}
 function restrictionRead(){
  let signal
  const get=()=>preflight?preflight('restriction',signal,ok(blocked)):ok(blocked)
  const q={
   retry(enabled){assert.equal(enabled,false);return q},
   abortSignal(value){signal=value;return q},
   then(resolve,reject){return Promise.resolve().then(get).then(resolve,reject)},
  }
  return q
 }
 const db={
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   if(name==='upt_promotion_is_blocked')return restrictionRead()
   return (async()=>{
   if(name==='upt_current_session_context')return ok([{...user,role:admin?'admin':'staff',is_owner:false}])
   if(name==='upt_is_admin')return ok(admin)
   if(name==='upt_my_portal_assignments')return ok([{portal:'promotion',role:'promoter',approved:true,revoked_at:null}])
   sent.push([name,args])
   if(name==='upt_admin_unblock_promotion'||name==='upt_admin_review_promotion_evidence'){
    if(moderationResult instanceof Error)throw moderationResult
    return moderationResult
   }
   if(write==='denied')return {data:null,error:{code:'42501'}}
   if(write==='lost')return {data:null,error:{code:'FETCH_ERROR'}}
   if(write==='bad')return ok('false')
   return ok(name==='upt_start_promotion_task'?subject:record)
   })()
  },
  from(table){
   const filters=[]
   let readSignal
   const assignmentRead=()=>preflight?preflight('assignment',readSignal,ok({id:readId,status,confirmed_at:confirmedAt,portal_scope:scope})):ok({id:readId,status,confirmed_at:confirmedAt,portal_scope:scope})
   const q={select(){return q},eq(...args){filters.push(args);return q},
    retry(enabled){assert.equal(enabled,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);readSignal=signal;return q},
    maybeSingle(){return q},
    then(resolve,reject){return read().then(resolve,reject)},
   }
   async function read(){
    queries.push([table,Object.fromEntries(filters)])
    if(table==='task_assignments')return assignmentRead()
    if(lookup==='lost')return {data:null,error:{code:'FETCH_ERROR'}}
    if(lookup==='none')return ok(null)
    return ok({id:record,...Object.fromEntries(filters),...(lookup==='wrong'?{storage_path:'different'}:{})})
   }
   return q
  },
  storage:{from(bucket){
   assert.equal(bucket,'work-media')
   return {async upload(path,input,options){uploads.push([path,options,input instanceof File?input.size:input.byteLength]);return uploadResult?uploadResult():ok({path})},
    async remove(paths){removed.push(...paths);return cleanupResult??ok([])}}
  }},
 }
 return {db,user,sent,queries,refresh,uploads,removed}
}
async function execute(runtime,kind,f,outcome='confirmed',invalid=false,signal){
 const actions=kind==='registerReference'?reference:evidence
 const form=new FormData()
 for(const [name,value] of Object.entries({assignment_id:subject,task_id:subject,status:'IN PROGRESS'}))
  form.set(name,value)
 if(kind!=='changePromotionTaskStatus')
  form.set(kind==='registerReference'?'reference':'evidence',
   new File([invalid?new Uint8Array([1,2,3,4]):bytes],'fixture.jpg',{type:'image/jpeg'}))
 const install=()=>{
  const key=sources[kind==='registerReference'?'reference':'evidence']+'#'+kind
  const wire=new FormData()
  wire.set('_id',key);wire.set('_args',JSON.stringify(encode([form],wire)))
  return finalOperationsActionResponse(new Request('https://fixture.invalid/api/migration/actions',{
   method:'POST',headers:{origin:'https://fixture.invalid','accept-language':'en'},body:wire,signal
  }),f.db,key)
 }
 globalThis.promoMediaFixture=f
 try{
  if(runtime==='Next'){
   if(outcome==='confirmed')await actions[kind](form)
   else await assert.rejects(actions[kind](form),error=>error.name!=='AssertionError'&&
     (outcome!=='unknown'||/niet bevestigd/.test(error.message))&&
     (outcome!=='unavailable'||error instanceof Error&&/temporarily unavailable/.test(error.message)))
   return
  }
  const r=await install()
  assert.equal(r.status,outcome==='confirmed'?200:outcome==='unavailable'?503:outcome==='unknown'&&kind!=='changePromotionTaskStatus'?409:422)
  const json=await r.json()
  if(outcome==='confirmed')assert.equal(json.refresh,true)
  else assert.equal(json.refresh,undefined)
  if(outcome==='unavailable'){assert.equal(json.code,'promotion_task_read_unconfirmed');assert.equal(r.headers.get('cache-control'),'private, no-store')}
 }finally{delete globalThis.promoMediaFixture}
}

for(const runtime of ['Next','Main']){
 for(const kind of ['submitPromotionEvidence','registerReference']){
  const referenceKind=kind==='registerReference'
  test(runtime+' '+kind+' keeps potentially registered files and only accepts an exact recovered receipt',async()=>{
   for(const [write,lookup,outcome] of [
    ['confirm','none','confirmed'],['lost','exact','confirmed'],['bad','wrong','unknown'],
    ['lost','lost','unknown'],['lost','none','unknown'],['denied','none','denied'],
   ]){
    const f=fixture({write,lookup})
    await execute(runtime,kind,f,outcome)
    assert.equal(f.uploads.length,1)
    const [path,options,size]=f.uploads[0]
    assert.equal(path.startsWith(actor+'/'+(referenceKind?'promotion-reference':'promotion')+'/'),true)
    assert.equal(size,bytes.length)
    assert.deepEqual(options,{contentType:'image/jpeg',upsert:false})
    assert.deepEqual(f.sent,[[referenceKind?'upt_admin_register_promotion_reference':'upt_submit_promotion_evidence',
     {[referenceKind?'p_task':'p_assignment']:subject,[referenceKind?'p_path':'p_storage_path']:path,p_sha256:hash}]])
    if(write==='lost'||write==='bad')assert.deepEqual(f.queries.at(-1),[
     referenceKind?'promotion_reference_media':'promotion_evidence',
     {[referenceKind?'task_id':'assignment_id']:subject,[referenceKind?'created_by':'submitted_by']:actor,
      storage_path:path,[referenceKind?'sha256':'evidence_sha256']:hash},
    ])
    assert.deepEqual(f.removed,runtime==='Next'&&outcome==='denied'?[path]:[])
    assert.equal(f.refresh.length,runtime==='Next'&&outcome==='confirmed'?(referenceKind?2:1):0)
   }
  })
 }
 test(runtime+' promotion refuses to start a different, blocked, invalid or unconfirmed assignment',async()=>{
  for(const [options,outcome,writes] of [
   [{status:'NOT STARTED'},'confirmed',1],[{status:'NOT STARTED',write:'bad'},'unknown',1],
   [{readId:other},'denied',0],[{blocked:null},'unavailable',0],[{blocked:true},'denied',0],
   [{scope:'event_operations'},'denied',0],[{status:'DONE'},'denied',0],
  ]){
   const f=fixture(options)
   await execute(runtime,'changePromotionTaskStatus',f,outcome)
   assert.equal(f.sent.length,writes)
   assert.deepEqual(f.uploads,[])
  }
 })
 test(runtime+' invalid picture or blocked assignment never commits media',async()=>{
  for(const [kind,options,invalid] of [
   ['submitPromotionEvidence',{},true],['submitPromotionEvidence',{blocked:null},false],
   ['submitPromotionEvidence',{readId:other},false],['registerReference',{},true],
   ['registerReference',{admin:false},false],
  ]){
   const f=fixture(options)
   await execute(runtime,kind,f,options.blocked===null?'unavailable':'denied',invalid)
   assert.deepEqual(f.sent,[]);assert.deepEqual(f.uploads,[]);assert.deepEqual(f.removed,[])
  }
 })
}

for(const runtime of ['Next','Main'])for(const kind of ['changePromotionTaskStatus','submitPromotionEvidence'])for(const stalled of ['restriction','assignment']){
 test(runtime+' '+kind+' stops on stalled '+stalled+' without a late write and allows explicit retry',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let release,observe,signal
  const reads=[]
  const ready=new Promise(resolve=>{observe=resolve})
  const controller=runtime==='Main'?new AbortController():null
  const f=fixture({status:kind==='changePromotionTaskStatus'?'NOT STARTED':'IN PROGRESS',
   preflight(name,observed,result){
    reads.push(name)
    if(name!==stalled)return result
    signal=observed
    return new Promise(resolve=>{release=()=>resolve(result);observe()})
   },
  })
  const pending=execute(runtime,kind,f,'unavailable',false,controller?.signal)
  await ready
  assert.ok(signal instanceof AbortSignal)
  if(controller)controller.abort()
  else t.mock.timers.tick(3400)
  await pending
  assert.equal(signal.aborted,true)
  release()
  await Promise.resolve()
  assert.deepEqual(reads,stalled==='restriction'?['restriction']:['restriction','assignment'])
  assert.deepEqual(f.sent,[])
  assert.deepEqual(f.uploads,[])
  const next=fixture({status:kind==='changePromotionTaskStatus'?'NOT STARTED':'IN PROGRESS'})
  await execute(runtime,kind,next)
  assert.equal(next.sent.length,1)
  assert.equal(next.uploads.length,kind==='submitPromotionEvidence'?1:0)
 })
}

test('media receipt stops waiting for a stalled write and reads once without replaying',async t=>{
 const {promotionPhotoFields,promotionPhotoReceipt}=await import('../lib/promotion-action-receipt.ts')
 t.mock.timers.enable({apis:['setTimeout']})
 const expected=promotionPhotoFields(actor,subject,false,'scoped fixture',hash)
 let ready,waiting,reads=0,writes=0
 const started=new Promise(resolve=>{ready=resolve})
 const result=promotionPhotoReceipt(()=>({
  retry(enabled){assert.equal(enabled,false);return this},
  abortSignal(signal){writes++;waiting=signal;ready();return new Promise(()=>{})},
 }),()=>{reads++;return Promise.resolve(ok({id:record,...expected}))},expected)
 await started
 t.mock.timers.tick(8000)
 assert.equal(await result,'confirmed')
 assert.ok(waiting.aborted)
 assert.deepEqual([writes,reads],[1,1])
})

for(const [action,rpc,fields,args] of [
 ['unblock','upt_admin_unblock_promotion',{user:subject,reason:'Verified by administrator'},
  {p_user:subject,p_reason:'Verified by administrator'}],
 ['reviewEvidence','upt_admin_review_promotion_evidence',{evidence_id:subject,status:'verified',reason:'Verified by administrator'},
  {p_evidence:subject,p_status:'verified',p_details:'Verified by administrator'}],
]){
 test('Next '+action+' refreshes only the two portal views after an exact confirmed update',async()=>{
  for(const [moderationResult,confirmed] of [[ok(null),true],[ok(true),false],[{},false],
   [new Error('lost response'),false],[{data:null,error:{code:'22023'}},false]]){
   const f=fixture({moderationResult})
   const form=new FormData()
   for(const [key,value] of Object.entries(fields))form.set(key,value)
   globalThis.promoMediaFixture=f
   try{
    if(confirmed)assert.deepEqual(await reference[action](form),{saved:true})
    else await assert.rejects(reference[action](form),{cause:'promotion_moderation_unconfirmed'})
    assert.deepEqual(f.sent,[[rpc,args]])
    assert.deepEqual(f.refresh,confirmed?[
     '/portals/administration/promotion-discipline','/admin/management/promotion-discipline',
    ]:[])
   }finally{delete globalThis.promoMediaFixture}
  }
 })
}

test('a late promotion photo never registers or removes media after deadline or closing',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 for(const runtime of ['Next','Main'])for(const kind of ['submitPromotionEvidence','registerReference']){
  let begin,release
  const started=new Promise(resolve=>{begin=resolve})
  const f=fixture({uploadResult:()=>new Promise(resolve=>{release=resolve;begin()})})
  const controller=new AbortController()
  const operation=execute(runtime,kind,f,'unknown',false,controller.signal)
  await started
  if(runtime==='Main')controller.abort()
  else t.mock.timers.tick(22000)
  await operation
  release(ok({path:'late synthetic receipt'}))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.uploads.length,1)
  assert.deepEqual(f.sent,[])
  assert.deepEqual(f.removed,[])
  assert.deepEqual(f.refresh,[])
 }
})

test('an explicit storage refusal is not an unconfirmed promotion submission',async()=>{
 for(const runtime of ['Next','Main'])for(const kind of ['submitPromotionEvidence','registerReference']){
  const f=fixture({uploadResult:()=>({data:null,error:{code:'fixture_storage_refused'}})})
  await execute(runtime,kind,f,'denied')
  assert.equal(f.uploads.length,1)
  assert.deepEqual(f.sent,[])
  assert.deepEqual(f.removed,[])
 }
})

const moderationFields=(object)=>{
 const form=new FormData()
 for(const [key,value]of Object.entries(object))form.set(key,value)
 return form
}
for(const [name,form,args]of [
 ['unblock',{user:subject,reason:'Verified by administrator'},[{reason:'short'},{user:'unselected'},{user:undefined},{reason:undefined}]],
 ['reviewEvidence',{evidence_id:subject,status:'verified',reason:'Verified by administrator'},
  [{status:'pending'},{reason:'short'},{evidence_id:undefined},{status:undefined},{reason:undefined}]],
 ['registerReference',{task_id:subject},[{task_id:undefined},{reference:new File([],'empty.png',{type:'image/png'})},
  {reference:new File(['ordinary text'],'notes.txt',{type:'text/plain'})},{reference:undefined}]],
]){
 function input(overrides={}){
  return moderationFields(Object.fromEntries(Object.entries({...form,
   ...(name==='registerReference'?{reference:new File([bytes],'fixture.jpg',{type:'image/jpeg'})}:{}),...overrides,
  }).filter(([,v])=>v!==undefined)))
 }
 for(const [index,invalid]of args.entries())test('Next promotion '+name+' refuses incomplete operator form '+(index+1),async t=>{
  const f=fixture()
  globalThis.promoMediaFixture=f
  t.after(()=>delete globalThis.promoMediaFixture)
  await assert.rejects(reference[name](input(invalid)),/Invalid (unblock request|evidence review|reference)/)
  assert.deepEqual(f.uploads,[])
  assert.deepEqual(f.sent,[])
  assert.deepEqual(f.refresh,[])
 })
 test('Next promotion '+name+' does not start storage or moderation on an expired, pending, or blocked account',async t=>{
  const f=fixture()
  globalThis.promoMediaFixture=f
  t.after(()=>delete globalThis.promoMediaFixture)
  const admin={...f.user}
  for(const user of [null,{...admin,approved:false},{...admin,account_blocked:true}]){
   f.user=user
   await assert.rejects(reference[name](input()),/Admin required/)
   assert.deepEqual(f.uploads,[])
   assert.deepEqual(f.sent,[])
   assert.deepEqual(f.refresh,[])
  }
 })
}

const referenceAssets={
 png:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64'),
 webp:Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64'),
}
for(const [extension,image]of Object.entries(referenceAssets))test('Next reference stores the original '+extension+' bytes without conversion or extension confusion',async t=>{
 const f=fixture()
 globalThis.promoMediaFixture=f
 t.after(()=>delete globalThis.promoMediaFixture)
 const type='image/'+extension
 await reference.registerReference(moderationFields({task_id:subject,reference:new File([image],'reference.'+extension,{type})}))
 assert.equal(f.uploads.length,1)
 const [path,options,size]=f.uploads[0]
 assert.ok(path.startsWith(actor+'/promotion-reference/'))
 assert.ok(path.endsWith('.'+extension))
 assert.deepEqual(options,{contentType:type,upsert:false})
 assert.equal(size,image.length)
 assert.deepEqual(f.sent,[['upt_admin_register_promotion_reference',{
  p_task:subject,p_path:path,p_sha256:createHash('sha256').update(image).digest('hex'),
 }]])
 assert.deepEqual(f.removed,[])
 assert.equal(f.refresh.length,2)
})

function nativePromotion(f,kind,fields,headers={}){
 const area=['registerReference','unblock','reviewEvidence'].includes(kind)?'reference':'evidence'
 const key=sources[area]+'#'+kind, form=moderationFields(fields),wire=new FormData()
 wire.set('_id',key)
 wire.set('_args',JSON.stringify(encode([form],wire)))
 return finalOperationsActionResponse(new Request('https://fixture.invalid/api/migration/actions',{
  method:'POST',headers:{origin:'https://fixture.invalid',...headers},body:wire,
 }),f.db,key)
}
const languageSamples=[
 [{Cookie:'theme=dark; uptilldawn-language=fr-BE','Accept-Language':'nl'},/Impossible de vérifier votre accès/,/L’enregistrement de la photo/],
 [{Cookie:'theme=dark','Accept-Language':'de-DE'},/Dein Promotionzugriff/,/Das Speichern des Fotos/],
 [{Cookie:'uptilldawn-language=unavailable','Accept-Language':'en'},/Could not check your promotion access/,/Photo saving could not be confirmed/],
 [{},/Je promotietoegang/,/Opslag van de foto/],
]

test('native promotion keeps the current assignment and action confirmation across all four languages without replay',async()=>{
 for(const [headers,readCopy,photoCopy] of languageSamples){
  const readLost=fixture({preflight:(stage,signal,fallback)=>{
   assert.ok(signal instanceof AbortSignal)
   return stage==='restriction'?{data:null,error:{code:'Fixture interrupted'}}:fallback
  }})
  const status=await nativePromotion(readLost,'changePromotionTaskStatus',{assignment_id:subject,status:'IN PROGRESS'},headers)
  assert.equal(status.status,503)
  assert.equal(status.headers.get('cache-control'),'private, no-store')
  const error=await status.json()
  assert.equal(error.code,'promotion_task_read_unconfirmed')
  assert.match(error.error,readCopy)
  assert.deepEqual(readLost.sent,[])
  assert.deepEqual(readLost.queries,[])
  const uploadLost=fixture({uploadResult:()=>{throw Error('Fixture interrupted')}})
  const upload=await nativePromotion(uploadLost,'registerReference',{
   task_id:subject,reference:new File([bytes],'reference.jpg',{type:'image/jpeg'}),
  },headers)
  assert.equal(upload.status,409)
  const detail=await upload.json()
  assert.equal(detail.code,'promotion_photo_unconfirmed')
  assert.match(detail.error,photoCopy)
  assert.deepEqual(uploadLost.sent,[])
  assert.equal(uploadLost.uploads.length,1)
  assert.deepEqual(uploadLost.removed,[])
 }
})

test('native promotion review distinguishes verified, conflicting and unconfirmed evidence without duplicate writes',async()=>{
 for(const [kind,fields,mutation,args] of [
  ['unblock',{user:subject,reason:'Permission reviewed by Admin'},'upt_admin_unblock_promotion',
   {p_user:subject,p_reason:'Permission reviewed by Admin'}],
  ['reviewEvidence',{evidence_id:subject,status:'inconclusive',reason:'Await clearer poster image'},'upt_admin_review_promotion_evidence',
   {p_evidence:subject,p_status:'inconclusive',p_details:'Await clearer poster image'}],
 ]){
  for(const [moderationResult,expectedStatus,code] of [
   [ok(null),200,null],
   [ok(true),409,'promotion_moderation_unconfirmed'],
   [new Error('Local response lost'),409,'promotion_moderation_unconfirmed'],
   [{data:null,error:{code:'22023'}},422,'action_failed'],
  ]){
   const f=fixture({moderationResult})
   const result=await nativePromotion(f,kind,fields,{Cookie:'theme=dark; uptilldawn-language=en','Accept-Language':'nl'})
   assert.equal(result.status,expectedStatus)
   const data=await result.json()
   assert.equal(data.refresh,expectedStatus===200?true:undefined)
   if(code)assert.equal(data.code,code)
   assert.deepEqual(f.sent,[[mutation,args]])
   assert.deepEqual(f.uploads,[])
  }
 }
 for(const [kind,fields] of [
  ['unblock',{user:subject,reason:'Short'}],
  ['reviewEvidence',{evidence_id:subject,status:'unknown',reason:'Await clearer poster image'}],
  ['registerReference',{task_id:subject}],
  ['submitPromotionEvidence',{assignment_id:subject}],
 ]){
  const f=fixture()
  assert.equal((await nativePromotion(f,kind,fields)).status,422)
  assert.deepEqual(f.sent,[])
  assert.deepEqual(f.uploads,[])
 }
})

test('native promotion reference accepts normal PNG and WebP files without swapping names, data or casing',async()=>{
 for(const [extension,image] of Object.entries(referenceAssets)){
  const type='image/'+extension,f=fixture()
  const response=await nativePromotion(f,'registerReference',{
   task_id:subject,reference:new File([image],'Poster.'+extension.toUpperCase(),{type}),
  })
  assert.equal(response.status,200)
  assert.equal((await response.json()).refresh,true)
  const [[storage,options,size]]=f.uploads
  assert.ok(storage.startsWith(actor+'/promotion-reference/'))
  assert.ok(storage.endsWith('.'+extension))
  assert.deepEqual(options,{contentType:type,upsert:false})
  assert.equal(size,image.length)
  assert.equal(f.sent.length,1)
  assert.equal(f.sent[0][1].p_path,storage)
  assert.deepEqual(f.removed,[])
 }
})

test('Original promotion task start distinguishes cleared selection, recorded confirmation and explicit task refusal',async t=>{
 for(const [options,fields,error,writes] of [
  [{},{status:'IN PROGRESS'},'Invalid promotion task transition',0],
  [{},{assignment_id:subject},'Invalid promotion task transition',0],
  [{},{assignment_id:subject,status:'DONE'},'Invalid promotion task transition',0],
  [{confirmedAt:'2030-01-03T19:00:00Z'},{assignment_id:subject,status:'IN PROGRESS'},'Only your open assignment can be started or confirmed',0],
  [{write:'denied'},{assignment_id:subject,status:'IN PROGRESS'},'Task status update failed',1],
  [{status:'IN PROGRESS'},{assignment_id:subject,status:'IN PROGRESS'},null,1],
 ]){
  const f=fixture(options)
  globalThis.promoMediaFixture=f
  t.after(()=>delete globalThis.promoMediaFixture)
  if(error)await assert.rejects(evidence.changePromotionTaskStatus(moderationFields(fields)),{message:error})
  else await evidence.changePromotionTaskStatus(moderationFields(fields))
  assert.deepEqual(f.sent,writes?[['upt_start_promotion_task',{p_assignment:subject}]]:[])
  assert.deepEqual(f.refresh,error?[]:['/portals/promotion/tasks'])
 }
})

test('Original evidence handles visitor-facing file and assignment selection before reading or storing bytes',async t=>{
 for(const [fields,options,error,queries] of [
  [{evidence:new File([bytes],'fixture.jpg',{type:'image/jpeg'})},{},'Invalid promotion evidence submission',0],
  [{assignment_id:subject},{},'Invalid promotion evidence submission',0],
  [{assignment_id:subject,evidence:new File([],'empty.png',{type:'image/png'})},{},'Invalid image',0],
  [{assignment_id:subject,evidence:new File(['Broken export'],'notes.txt',{type:'text/plain'})},{},'Invalid image',0],
  [{assignment_id:subject,evidence:new File([bytes],'photo.jpg',{type:'image/jpeg'})},{blocked:true},'Promotion access blocked',0],
  [{assignment_id:subject,evidence:new File([bytes],'photo.jpg',{type:'image/jpeg'})},{status:'NOT STARTED'},'Assignment must be in progress to submit evidence',1],
  [{assignment_id:subject,evidence:new File([referenceAssets.png],'poster.webp',{type:'image/webp'})},{},'Image format does not match file contents',1],
 ]){
  const f=fixture(options)
  globalThis.promoMediaFixture=f
  t.after(()=>delete globalThis.promoMediaFixture)
  await assert.rejects(evidence.submitPromotionEvidence(moderationFields(fields)),{message:error})
  assert.equal(f.queries.length,queries)
  assert.deepEqual(f.uploads,[])
  assert.deepEqual(f.sent,[])
  assert.deepEqual(f.refresh,[])
 }
})

test('Original evidence accepts ordinary PNG and WebP files and only cleans up a definitively refused registration once',async t=>{
 for(const [extension,image] of Object.entries(referenceAssets)){
  const type='image/'+extension
  for(const [options,error] of [
   [{},null],
   [{write:'denied',cleanupResult:{data:null,error:{message:'Local fixture storage unavailable'}}},'Evidence registration failed; uploaded file cleanup also failed'],
  ]){
   const f=fixture(options)
   globalThis.promoMediaFixture=f
   t.after(()=>delete globalThis.promoMediaFixture)
   const submission=evidence.submitPromotionEvidence(moderationFields({
    assignment_id:subject,evidence:new File([image],'Poster.'+extension,{type}),
   }))
   if(error)await assert.rejects(submission,{message:error});else await submission
   assert.equal(f.uploads.length,1)
   const [[path,settings,size]]=f.uploads
   assert.ok(path.startsWith(actor+'/promotion/'))
   assert.ok(path.endsWith('.'+extension))
   assert.deepEqual(settings,{contentType:type,upsert:false})
   assert.equal(size,image.length)
   assert.equal(f.sent.length,1)
   assert.equal(f.sent[0][1].p_storage_path,path)
   assert.deepEqual(f.removed,error?[path]:[])
   assert.deepEqual(f.refresh,error?[]:['/portals/promotion/tasks'])
  }
 }
})
