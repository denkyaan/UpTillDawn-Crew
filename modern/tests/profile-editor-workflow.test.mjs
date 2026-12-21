import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const seam='globalThis.__crewProfileFixture'
const locationId='10000000-0000-4000-8000-000000000001'
const uid='10000000-0000-4000-8000-000000000002'
const fixtureId='10000000-0000-4000-8000-000000000003'
const hooks=registerHooks({resolve(specifier,ctx,next){
 if(/\/profile-editor\.ts(?:\?read-only)?$/.test(ctx.parentURL??'')){
  if(specifier==='./supabase')return {url:'data:text/javascript,export const supabase=()=>'+seam+'.db',shortCircuit:true}
  if(specifier==='./operational-writes')return {url:'data:text/javascript,export const MIGRATION_WRITES_ENABLED='+!ctx.parentURL.endsWith('?read-only')+';export const verifyOwnSession=()=>'+seam+'.verify()',shortCircuit:true}
  if(specifier==='../shared/profile-validation')return next(new URL('../shared/profile-validation.ts',ctx.parentURL).href,ctx)
 }
 return next(specifier,ctx)
}})
const profile=await import('../src/lib/profile-editor.ts')
const readOnly=await import('../src/lib/profile-editor.ts?read-only')
hooks.deregister()

const staff={fullName:'  Test   Profiel ',phone:' +32000000000 ',dateOfBirth:'2000-02-29',
 address:' Testadres ',nationalRegister:'synthetic-fixture',iban:'BE68 5390 0754 7034',
 preferredWorkplace:locationId,preferredOptions:[{id:locationId,name:'Bar'}],isAdmin:false}
const admin={...staff,isAdmin:true,preferredOptions:[]}
const png=new File([Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,0,0,0,0,0)],'fixture.png',{type:'image/png'})
const jpeg=new File([Uint8Array.of(255,216,255)],'fixture.jpg',{type:'image/jpeg'})
const webp=new File([Uint8Array.of(82,73,70,70,0,0,0,0,87,69,66,80,0,0,0,0)],'fixture.webp',{type:'image/webp'})
const update='upt_update_own_profile', preference='upt_set_own_workplace_preference'
const completion='upt_current_profile_completion', mark='upt_mark_own_profile_complete'
const okay={data:null,error:null}
function setup(t){
 const calls=[]
 const state={owner:uid,replies:{[completion]:{data:[{required:true,completed:false}],error:null},[mark]:{data:true,error:null}},upload:okay,
  remove:okay,photo:{data:{signedUrl:'https://fixture.invalid/photo'},error:null}}
 const rpc=(name,args)=>{
  const call={name,args};calls.push(call)
  const result=async()=>{
   const value=state.replies[name]??okay
   if(value instanceof Error)throw value
   return typeof value==='function'?value(call.signal):value
  }
  const query={then:(resolve,reject)=>result().then(resolve,reject),
   retry:enabled=>{assert.ok([update,preference,completion,mark,'upt_own_workplace_preference','upt_profile_workplace_options'].includes(name));assert.equal(enabled,false);return query},
   abortSignal:signal=>{call.signal=signal;return result()}}
  return query
 }
 globalThis.__crewProfileFixture={
  verify:async()=>{calls.push({name:'verify'});return state.owner},
  db:{rpc,storage:{from:bucket=>{
   assert.equal(bucket,'profile-photos')
   return {
    upload:async(path,file,options)=>{calls.push({name:'upload',path,file,options});if(state.upload instanceof Error)throw state.upload;return state.upload===okay?{data:{path,fullPath:'profile-photos/'+path,id:fixtureId},error:null}:typeof state.upload==='function'?state.upload(path):state.upload},
    remove:async paths=>{calls.push({name:'remove',paths});if(state.remove instanceof Error)throw state.remove;return typeof state.remove==='function'?state.remove(paths):state.remove},
    createSignedUrl:async(path,ttl)=>{calls.push({name:'sign',path,ttl});return typeof state.photo==='function'?state.photo():state.photo},
   }
  }}}
 }
 t.after(()=>delete globalThis.__crewProfileFixture)
 return {state,calls,names:()=>calls.map(x=>x.name)}
}

test('staff profile persists normalized input, workplace and completion in that order',async t=>{
 const x=setup(t)
 await profile.saveOwnProfile(uid,staff,null,true)
 assert.deepEqual(x.names(),['verify',update,preference,completion,mark])
 assert.deepEqual(x.calls[1].args,{p_full_name:'Test Profiel',p_phone_number:'+32000000000',p_date_of_birth:'2000-02-29',p_home_address:'Testadres',p_national_register_number:'synthetic-fixture',p_iban:'BE68539007547034',p_profile_photo_path:undefined})
 assert.deepEqual(x.calls[2].args,{p_workplace:locationId})
})
for(const [format,photo] of [['png',png],['jpg',jpeg],['webp',webp]])test('admin may add '+format+' without sending staff fields or removing the old photo',async t=>{
 const x=setup(t)
 x.state.replies[completion]={data:[{required:true,completed:true}],error:null}
 await profile.saveOwnProfile(uid,admin,photo,false)
 assert.deepEqual(x.names(),['verify','upload',update,completion])
 const u=x.calls[1], r=x.calls[2].args
 assert.ok(u.path.startsWith(uid+'/')&&u.path.endsWith('.'+format))
 assert.equal(u.file,photo)
 assert.deepEqual(u.options,{contentType:photo.type,upsert:false})
 assert.deepEqual(r,{p_full_name:'Test Profiel',p_phone_number:'+32000000000',p_date_of_birth:'2000-02-29',p_home_address:undefined,p_national_register_number:undefined,p_iban:undefined,p_profile_photo_path:u.path})
})
test('unavailable editing or invalid local inputs do not start a profile write',async t=>{
 const x=setup(t)
 await assert.rejects(readOnly.saveOwnProfile(uid,staff,png,false),{message:'migration_writes_not_enabled'})
 for(const [photo,code] of [
  [new File([],'empty.png',{type:'image/png'}),'photo_too_large'],
  [new File([new Uint8Array(5*1024*1024+1)],'large.png',{type:'image/png'}),'photo_too_large'],
  [new File(['fixture'],'notes.txt',{type:'text/plain'}),'invalid_photo_type'],
  [new File(['plain text'],'wrong.png',{type:'image/png'}),'invalid_photo_signature'],
  [null,'profile_photo_required'],
 ])await assert.rejects(profile.saveOwnProfile(uid,staff,photo,false),{message:code})
 await assert.rejects(profile.saveOwnProfile(uid,{...staff,preferredOptions:[]},png,false),{message:'invalid_workplace_preference'})
 assert.deepEqual(x.calls,[])
 x.state.owner=fixtureId
 await assert.rejects(profile.saveOwnProfile(uid,staff,png,false),{message:'profile_identity_changed'})
 assert.deepEqual(x.names(),['verify'])
})
test('upload failure stops before profile write, with one attempted cleanup',async t=>{
 const x=setup(t)
 x.state.upload={error:{message:'unavailable'}}
 x.state.remove=Error('also unavailable')
 await assert.rejects(profile.saveOwnProfile(uid,staff,png,false),{message:'photo_upload_failed'})
 assert.deepEqual(x.names(),['verify','upload','remove'])
 assert.deepEqual(x.calls[2].paths,[x.calls[1].path])
})
for(const failure of [Error('connection interrupted'),{data:null,error:{message:'unconfirmed'}}])test('an unconfirmed profile write preserves the uploaded photo and does not replay the update',async t=>{
 const x=setup(t)
 x.state.replies[update]=failure
 await assert.rejects(profile.saveOwnProfile(uid,staff,png,false),{message:'profile_write_uncertain'})
 assert.deepEqual(x.names(),['verify','upload',update])
})
for(const [stage,status,expected] of [
 [preference,{error:{message:'readiness lost'}},['verify','upload',update,preference]],
 [completion,{data:[],error:null},['verify','upload',update,preference,completion]],
 [completion,{data:[null],error:null},['verify','upload',update,preference,completion]],
 [completion,{data:[{}],error:null},['verify','upload',update,preference,completion]],
 [completion,{data:[{required:true,completed:'false'}],error:null},['verify','upload',update,preference,completion]],
 [completion,{data:[{required:false,completed:false}],error:null},['verify','upload',update,preference,completion]],
 [completion,{data:[{required:true,completed:false}],error:{message:'service failed'}},['verify','upload',update,preference,completion]],
 [mark,{data:false,error:null},['verify','upload',update,preference,completion,mark]],
 [mark,{data:true,error:{message:'unconfirmed'}},['verify','upload',update,preference,completion,mark]],
])test('partial save preserves the uploaded photo: '+stage,async t=>{
 const x=setup(t)
 x.state.replies[stage]=status
 await assert.rejects(profile.saveOwnProfile(uid,staff,png,false),{message:'profile_partially_saved'})
 assert.deepEqual(x.names(),expected)
})
test('profile options preserve a confirmed preference and filter invalid rows independently',async t=>{
 const x=setup(t), sig=new AbortController().signal
 const pc='upt_own_workplace_preference', oc='upt_profile_workplace_options'
 x.state.replies[pc]={data:locationId,error:null}
 const option={id:locationId,name:'Bar'}
 x.state.replies[oc]={data:[null,2,{id:'wrong',name:'Bad'},{id:fixtureId,name:false},option],error:null}
 assert.deepEqual(await profile.ownWorkplacePreferences(sig),{preferred:locationId,options:[option]})
 assert.ok(x.calls.every(c=>c.signal instanceof AbortSignal && !c.signal.aborted))
 x.state.replies[pc]={data:null,error:null}
 x.state.replies[oc]={data:[...Array(200).fill(null),option],error:null}
 assert.deepEqual(await profile.ownWorkplacePreferences(sig),{preferred:null,options:[option]})
 x.state.replies[oc]={data:Array(205).fill(null),error:null}
 await assert.rejects(profile.ownWorkplacePreferences(sig),{message:'workplace_preference_unavailable'})
 x.state.replies[oc]={data:[],error:null}
 assert.deepEqual(await profile.ownWorkplacePreferences(sig),{preferred:null,options:[]})
 x.state.replies[oc]={data:null,error:null}
 await assert.rejects(profile.ownWorkplacePreferences(sig),{message:'workplace_preference_unavailable'})
 x.state.replies[oc]={data:[],error:{message:'failed'}}
 await assert.rejects(profile.ownWorkplacePreferences(sig),{message:'workplace_preference_unavailable'})
 x.state.replies[oc]={data:[],error:null}
 x.state.replies[pc]={data:null,error:{message:'failed'}}
 await assert.rejects(profile.ownWorkplacePreferences(sig),{message:'workplace_preference_unavailable'})
})
test('workplace options never show blank or duplicate choices or retain a workplace absent from the returned list',async t=>{
 const x=setup(t),signal=new AbortController().signal
 const pref='upt_own_workplace_preference',options='upt_profile_workplace_options'
 const id='abcdef00-0000-4000-8000-000000000001'
 x.state.replies[pref]={data:id.toUpperCase(),error:null}
 x.state.replies[options]={data:[
  {id:locationId,name:' '},{id:id.toUpperCase(),name:'  Inkom  '},
  {id,name:'Duplicate'}, {id:fixtureId,name:'Bar'},
 ],error:null}
 const filtered=[{id,name:'Inkom'},{id:fixtureId,name:'Bar'}]
 assert.deepEqual(await profile.ownWorkplacePreferences(signal),{preferred:id,options:filtered})
 x.state.replies[pref]={data:locationId,error:null}
 assert.deepEqual(await profile.ownWorkplacePreferences(signal),{preferred:null,options:filtered})
})

test('photo link is short-lived; a signing error or absent photo is not shown as a link',async t=>{
 const x=setup(t), path=uid+'/photo.png'
 assert.equal(await profile.signedOwnPhoto(''),null)
 assert.deepEqual(x.calls,[])
 assert.equal(await profile.signedOwnPhoto(path),'https://fixture.invalid/photo')
 assert.deepEqual(x.calls,[{name:'sign',path,ttl:180}])
 x.state.photo={data:{signedUrl:'https://fixture.invalid/stale'},error:{message:'not available'}}
 assert.equal(await profile.signedOwnPhoto(path),null)
 x.state.photo=okay
 assert.equal(await profile.signedOwnPhoto(path),null)
})

test('profile save reports partial success when the completion check stalls, with no repeat write or photo removal',async t=>{
 const x=setup(t),started=Promise.withResolvers(),late=Promise.withResolvers()
 x.state.replies[completion]=signal=>{started.resolve(signal);return late.promise}
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=profile.saveOwnProfile(uid,staff,png,false)
  const signal=await started.promise
  t.mock.timers.tick(5000)
  await assert.rejects(result,{message:'profile_partially_saved'})
  assert.equal(signal.aborted,true)
  late.resolve({data:[{required:true,completed:false}],error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(x.names(),['verify','upload',update,preference,completion])
 }finally{late.resolve();t.mock.timers.reset()}
})

for(const [stage,deadline,code,expected] of [
 [update,7000,'profile_write_uncertain',['verify','upload',update]],
 [preference,5000,'profile_partially_saved',['verify','upload',update,preference]],
 [mark,5000,'profile_partially_saved',['verify','upload',update,preference,completion,mark]],
])test('an interrupted profile write releases the form and does not repeat '+stage,async t=>{
 const x=setup(t),started=Promise.withResolvers(),reply=Promise.withResolvers()
 x.state.replies[stage]=signal=>{started.resolve(signal);return reply.promise}
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=profile.saveOwnProfile(uid,staff,png,false)
  const signal=await started.promise
  assert.ok(signal instanceof AbortSignal)
  t.mock.timers.tick(deadline)
  await assert.rejects(result,{message:code})
  assert.equal(signal.aborted,true)
  reply.resolve({data:true,error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(x.names(),expected)
 }finally{reply.resolve();t.mock.timers.reset()}
})

for(const mode of ['timeout','leaving']){
 test('workplace load stops on '+mode+' without applying incomplete preferences',async t=>{
  const x=setup(t),started=Promise.withResolvers(),late=Promise.withResolvers()
  const controller=new AbortController(),pc='upt_own_workplace_preference',oc='upt_profile_workplace_options'
  const value={data:[{id:locationId,name:'Bar'}],error:null}
  x.state.replies[oc]=signal=>{started.resolve(signal);return late.promise}
  x.state.replies[pc]={data:locationId,error:null}
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const first=assert.rejects(profile.ownWorkplacePreferences(controller.signal),{name:mode==='timeout'?'TimeoutError':'AbortError'})
   const transport=await started.promise
   if(mode==='timeout')t.mock.timers.tick(5000)
   else controller.abort()
   await first
   assert.equal(transport.aborted,true)
   assert.deepEqual(x.names(),[pc,oc])
   late.resolve(value)
   x.state.replies[oc]=value
   assert.deepEqual(await profile.ownWorkplacePreferences(new AbortController().signal),{preferred:locationId,options:value.data})
   assert.deepEqual(x.names(),[pc,oc,pc,oc])
  }finally{late.resolve(value)}
 })
}
test('a stalled profile attachment read never starts an update; an explicit retry can use the same file',async t=>{
 const x=setup(t),started=Promise.withResolvers(),late=Promise.withResolvers()
 const photo=new File([await png.arrayBuffer()],'fixture.png',{type:'image/png'})
 const slice=photo.slice.bind(photo)
 t.mock.method(photo,'slice',()=>{started.resolve();return {arrayBuffer:()=>late.promise}})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const first=assert.rejects(profile.saveOwnProfile(uid,staff,photo,false),{name:'TimeoutError'})
  await started.promise
  t.mock.timers.tick(4000)
  await first
  late.resolve(await slice(0,24).arrayBuffer())
  await new Promise(setImmediate)
  assert.deepEqual(x.calls,[])
  photo.slice.mock.restore()
  await profile.saveOwnProfile(uid,staff,photo,false)
  assert.deepEqual(x.names(),['verify','upload',update,preference,completion,mark])
 }finally{late.resolve()}
})
test('photo link falls back after a stalled signing request and can be requested again',async t=>{
 const x=setup(t),started=Promise.withResolvers(),late=Promise.withResolvers()
 const expected=x.state.photo
 x.state.photo=()=>{started.resolve();return late.promise}
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const first=assert.rejects(profile.signedOwnPhoto(uid+'/fixture.png'),{name:'TimeoutError'})
  await started.promise
  t.mock.timers.tick(5000)
  await first
  late.resolve(expected)
  x.state.photo=expected
  assert.equal(await profile.signedOwnPhoto(uid+'/fixture.png'),expected.data.signedUrl)
  assert.deepEqual(x.names(),['sign','sign'])
 }finally{late.resolve(expected)}
})

test('after reloading a saved profile, completion already confirmed by the server is never marked again',async t=>{
 const x=setup(t)
 const started=Promise.withResolvers(),pending=Promise.withResolvers()
 x.state.replies[mark]=signal=>{started.resolve(signal);return pending.promise}
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const first=profile.saveOwnProfile(uid,staff,png,false)
  const signal=await started.promise
  t.mock.timers.tick(5000)
  await assert.rejects(first,{message:'profile_partially_saved'})
  assert.equal(signal.aborted,true)
  assert.deepEqual(x.names(),['verify','upload',update,preference,completion,mark])
  pending.resolve({data:true,error:null})
  await new Promise(setImmediate)
  x.state.replies[completion]={data:[{required:false,completed:true}],error:null}
  const edited={...staff,fullName:'Updated fictional profile'}
  await profile.saveOwnProfile(uid,edited,null,true)
  assert.deepEqual(x.names(),['verify','upload',update,preference,completion,mark,'verify',update,preference,completion])
  assert.equal(x.calls.filter(call=>call.name===update).at(-1).args.p_full_name,'Updated fictional profile')
  assert.equal(x.calls.filter(call=>call.name===update).at(-1).args.p_profile_photo_path,undefined)
 }finally{pending.resolve();t.mock.timers.reset()}
})

test('personal workplace lookup distinguishes incomplete reads from a confirmed empty list and a refreshed choice',async t=>{
 const x=setup(t)
 const pref='upt_own_workplace_preference',options='upt_profile_workplace_options'
 const preferred={data:locationId,error:null}
 const available={data:[{id:locationId,name:'Bar'}],error:null}
 for(const [a,b] of [
  [{data:null,error:{message:'Preference lookup unavailable'}},available],
  [preferred,{data:[],error:{message:'Workplaces lookup unavailable'}}],
  [preferred,{data:null,error:null}],
  [{data:locationId},available],
  [{data:null},available],
  [{error:null},available],
  [{data:'not selected',error:null},available],
  [{data:{id:locationId},error:null},available],
  [preferred,{data:[]}],
  [preferred,{data:available.data}],
 ]){
  x.state.replies[pref]=a
  x.state.replies[options]=b
  await assert.rejects(profile.ownWorkplacePreferences(new AbortController().signal),{message:'workplace_preference_unavailable'})
 }
 x.state.replies[pref]={data:null,error:null}
 x.state.replies[options]={data:[],error:null}
 assert.deepEqual(await profile.ownWorkplacePreferences(new AbortController().signal),{preferred:null,options:[]})
 x.state.replies[pref]=preferred
 x.state.replies[options]=available
 assert.deepEqual(await profile.ownWorkplacePreferences(new AbortController().signal),{preferred:locationId,options:available.data})
 assert.deepEqual(x.names(),Array.from({length:12},()=>[pref,options]).flat())
})

test('a late photo upload releases the profile form without using or prematurely deleting the photo',async t=>{
 const x=setup(t),started=Promise.withResolvers(),reply=Promise.withResolvers()
 x.state.upload=path=>{started.resolve(path);return reply.promise}
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const request=profile.saveOwnProfile(uid,staff,png,false)
  const outcome=request.then(()=>null,error=>error.message)
  const path=await started.promise
  t.mock.timers.tick(12_000)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(await Promise.race([outcome,Promise.resolve('still waiting')]),'photo_upload_failed')
  assert.deepEqual(x.names(),['verify','upload'])
  reply.resolve({data:{path},error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(x.names(),['verify','upload','remove'])
  assert.deepEqual(x.calls[2].paths,[path])
 }finally{reply.resolve({data:null,error:{message:'fixture teardown'}});t.mock.timers.reset()}
})

test('an upload without the exact photo path stops before any profile change even if cleanup stalls',async t=>{
 const x=setup(t),removing=Promise.withResolvers(),removed=Promise.withResolvers()
 x.state.upload=path=>({data:{path,fullPath:'profile-photos/'+uid+'/unrelated.png',id:fixtureId},error:null})
 x.state.remove=paths=>{removing.resolve(paths);return removed.promise}
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const request=profile.saveOwnProfile(uid,staff,png,false)
  const outcome=request.then(()=>null,error=>error.message)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(await Promise.race([removing.promise,Promise.resolve('not removing')]),[x.calls[1].path])
  t.mock.timers.tick(3000)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(await Promise.race([outcome,Promise.resolve('still waiting')]),'photo_upload_failed')
  assert.deepEqual(x.names(),['verify','upload','remove'])
 }finally{removed.resolve();t.mock.timers.reset()}
})

test('Worker profile never advances on an incomplete or contradictory save receipt',async t=>{
 const x=setup(t)
 const stages=[
  [update,'profile_write_uncertain',['verify','upload',update],[{data:null},{error:null},{data:true,error:null}]],
  [preference,'profile_partially_saved',['verify','upload',update,preference],[{data:null},{error:null},{data:true,error:null}]],
  [completion,'profile_partially_saved',['verify','upload',update,preference,completion],[{data:[{required:true,completed:true}]}]],
  [mark,'profile_partially_saved',['verify','upload',update,preference,completion,mark],[{data:true}]],
 ]
 for(const [stage,status,calls,replies] of stages){
  const confirmed=x.state.replies[stage]
  for(const reply of replies){
   x.calls.length=0
   x.state.replies[stage]=reply
   await assert.rejects(profile.saveOwnProfile(uid,staff,png,false),{message:status})
   assert.deepEqual(x.names(),calls)
  }
  x.state.replies[stage]=confirmed
 }
 x.calls.length=0
 await profile.saveOwnProfile(uid,staff,null,true)
 assert.deepEqual(x.names(),['verify',update,preference,completion,mark])
})

test('Worker profile preview requires an explicit signed URL instead of an incomplete photo response',async t=>{
 const x=setup(t), path=uid+'/photo.png'
 for(const photo of [
  {data:{signedUrl:'https://fixture.invalid/photo'}},
  {data:{signedUrl:2},error:null},{data:{signedUrl:'not ready'},error:null},
  {data:{signedUrl:'https://'},error:null},{data:{signedUrl:'http://'},error:null},
 ]){
  x.state.photo=photo
  assert.equal(await profile.signedOwnPhoto(path),null)
 }
 for(const signedUrl of ['https://fixture.invalid/photo','http://localhost:3000/photo?token=fixture-only']){
  x.state.photo={data:{signedUrl},error:null}
  assert.equal(await profile.signedOwnPhoto(path),signedUrl)
 }
})

test('a saved active workplace remains selected even beyond the profile display limit',async t=>{
 const x=setup(t)
 const selected='a0000000-0000-4000-8000-000000000abc'
 const options=Array.from({length:200},(_,i)=>({id:'10000000-0000-4000-8000-'+String(i+10).padStart(12,'0'),name:'Fixture '+i}))
 const first=options[0]
 const selectedOption={id:selected,name:'Backstage'}
 const loads=()=>profile.ownWorkplacePreferences(new AbortController().signal)
 for(const [pref,tail,expected] of [
  [selected.toUpperCase(),[{id:selected.toUpperCase(),name:'  Backstage  '}],{preferred:selected,options:[...options.slice(0,199),selectedOption]}],
  [selected,[{id:selected,name:' '},{id:selected,name:'Backstage'}],{preferred:selected,options:[...options.slice(0,199),selectedOption]}],
  [selected,[{id:selected,name:' '}],{preferred:null,options}],
  [first.id,[selectedOption],{preferred:first.id,options}],
  [null,[selectedOption],{preferred:null,options}],
 ]){
  x.state.replies.upt_own_workplace_preference={data:pref,error:null}
  x.state.replies.upt_profile_workplace_options={data:[...options,...tail],error:null}
  assert.deepEqual(await loads(),expected)
 }
 assert.deepEqual(x.names(),Array.from({length:5},()=>['upt_own_workplace_preference','upt_profile_workplace_options']).flat())
 x.state.replies.upt_own_workplace_preference={data:selected,error:null}
 const choices=await loads()
 await profile.saveOwnProfile(uid,{...staff,preferredOptions:choices.options,preferredWorkplace:choices.preferred},null,true)
 assert.deepEqual(x.calls.find(call=>call.name===preference).args,{p_workplace:selected})
})

test('profile workplace limit counts selectable choices rather than duplicate, blank and invalid rows',async t=>{
 const x=setup(t)
 const signal=new AbortController().signal
 const valid=Array.from({length:220},(_,i)=>({id:'cafe0000-0000-4000-8000-'+String(i+10).padStart(12,'0'),name:'Workplace '+i}))
 const shadowed=valid.flatMap(option=>[null,{id:option.id,name:' '},option,{id:option.id.toUpperCase(),name:'duplicate'}])
 const load=()=>profile.ownWorkplacePreferences(signal)
 x.state.replies.upt_profile_workplace_options={data:shadowed,error:null}
 for(const [preferred,expected] of [
  [null,{preferred:null,options:valid.slice(0,200)}],
  [valid[127].id,{preferred:valid[127].id,options:valid.slice(0,200)}],
  [valid[219].id,{preferred:valid[219].id,options:[...valid.slice(0,199),valid[219]]}],
  ['cafe0000-0000-4000-8000-000000000999',{preferred:null,options:valid.slice(0,200)}],
 ]){
  x.state.replies.upt_own_workplace_preference={data:preferred,error:null}
  const actual=await load()
  assert.equal(actual.preferred,expected.preferred)
  assert.equal(actual.options.length,200)
  assert.deepEqual(actual.options,expected.options)
 }
 assert.ok(x.calls.every(c=>c.signal instanceof AbortSignal))
})

test('incomplete storage receipts never replace an existing profile photo',async t=>{
 const x=setup(t)
 for(const makeReceipt of [
  target=>({data:{path:target,fullPath:'profile-photos/'+target,id:fixtureId}}),
  ()=>({data:null,error:null}),
  target=>({data:{path:target+'/other',fullPath:'profile-photos/'+target,id:fixtureId},error:null}),
  target=>({data:{path:target,fullPath:'profile-photos/'+target},error:null}),
  target=>({data:{path:target,fullPath:'profile-photos/'+target,id:'  '},error:null}),
 ]){
  x.calls.length=0
  x.state.upload=makeReceipt
  await assert.rejects(profile.saveOwnProfile(uid,staff,png,true),{message:'photo_upload_failed'})
  assert.deepEqual(x.names(),['verify','upload','remove'])
  assert.deepEqual(x.calls[2].paths,[x.calls[1].path])
 }
 x.calls.length=0
 x.state.upload=okay
 await profile.saveOwnProfile(uid,staff,png,true)
 assert.deepEqual(x.names(),['verify','upload',update,preference,completion,mark])
 assert.equal(x.calls[2].args.p_profile_photo_path,x.calls[1].path)
})

test('an upload rejected after its deadline cannot start a second save or leave another photo referenced',async t=>{
 const x=setup(t),started=Promise.withResolvers(),reply=Promise.withResolvers()
 x.state.upload=path=>{started.resolve(path);return reply.promise}
 x.state.remove=Error('fixture storage temporarily unavailable')
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=assert.rejects(profile.saveOwnProfile(uid,staff,png,true),{message:'photo_upload_failed'})
  const path=await started.promise
  t.mock.timers.tick(12_000)
  await result
  assert.deepEqual(x.names(),['verify','upload'])
  reply.reject(Error('connection interrupted'))
  await new Promise(setImmediate)
  assert.deepEqual(x.names(),['verify','upload','remove'])
  assert.deepEqual(x.calls[2].paths,[path])
 }finally{reply.resolve();t.mock.timers.reset()}
})

test('personal workplace lookup handles all incomplete individual options and then recovers on the same form',async t=>{
 const x=setup(t)
 const names=['upt_own_workplace_preference','upt_profile_workplace_options']
 const pc=x.state.replies
 const signal=new AbortController().signal
 pc[names[0]]={data:locationId,error:null}
 const malformed=[null,'Bar',{}, {id:locationId}, {name:'Bar'},
  {id:32,name:'Bar'}, {id:'temporary key',name:'Bar'}, {id:locationId,name:0}, {id:locationId,name:'\t'}]
 pc[names[1]]={data:malformed,error:null}
 await assert.rejects(profile.ownWorkplacePreferences(signal),{message:'workplace_preference_unavailable'})
 assert.deepEqual(x.names(),names)
 pc[names[1]]={data:[...malformed,{id:locationId,name:'  Bar  '}],error:null}
 assert.deepEqual(await profile.ownWorkplacePreferences(signal),{preferred:locationId,options:[{id:locationId,name:'Bar'}]})
 assert.deepEqual(x.names(),[...names,...names])
})

test('personal photo preview can remain unavailable without starting an update or blocking a later read',async t=>{
 const x=setup(t)
 assert.equal(await profile.signedOwnPhoto(''),null)
 assert.deepEqual(x.names(),[])
 const path=uid+'/fixture.png'
 for(const photo of [
  {data:null,error:null},{data:null,error:{message:'photo unavailable for now'}},
  {data:{},error:null},{data:{signedUrl:null},error:null},
  {data:{signedUrl:'https://fixture.invalid/photo'},error:{message:'signing failed'}}
 ]){
  x.state.photo=photo
  assert.equal(await profile.signedOwnPhoto(path),null)
 }
 x.state.photo={data:{signedUrl:'https://fixture.invalid/photo'},error:null}
 assert.equal(await profile.signedOwnPhoto(path),x.state.photo.data.signedUrl)
 assert.deepEqual(x.calls,Array.from({length:6},()=>({name:'sign',path,ttl:180})))
})

test('admin profile can confirm required completion without loading or overwriting staff workplace preferences',async t=>{
 const x=setup(t)
 await profile.saveOwnProfile(uid,admin,null,true)
 assert.deepEqual(x.names(),['verify',update,completion,mark])
 assert.equal(x.calls[1].args.p_profile_photo_path,undefined)
 assert.equal(x.calls[1].args.p_home_address,undefined)
 x.calls.length=0
 x.state.replies[mark]={data:true,error:{message:'temporary completion failure'}}
 await assert.rejects(profile.saveOwnProfile(uid,admin,null,true),{message:'profile_partially_saved'})
 assert.deepEqual(x.names(),['verify',update,completion,mark])
})
