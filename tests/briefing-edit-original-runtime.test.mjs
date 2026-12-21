import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.briefingEditFixture'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async()=>{}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected lookup")}',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("no real provider")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected navigation")}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,s,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {createBriefing,createPersonalInstruction,updateBriefing,updatePersonalInstruction,updateEventEmergencyInformation}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())



const actor='10000000-0000-4000-8000-000000000001'
const event='10000000-0000-4000-8000-000000000002'
const id='10000000-0000-4000-8000-000000000003'
const ok=data=>({data,error:null})
const input=()=>{const f=new FormData();f.set('id',id);f.set('title',' Fixture title ');f.set('body',' Fixture body ');return f}
const changes={title:'Fixture title',body:'Fixture body'}
function fixture(t,receipt,lookup=ok({event_id:event,workplace_id:null})){
 const effects=[],writes=[]
 globalThis.briefingEditFixture={effects,db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc:async name=>{
   if(name==='upt_current_profile')return ok([{approved:true,account_blocked:false,role:'admin'}])
   if(name==='upt_current_effective_role')return ok('admin')
   assert.fail(name)
  },
  from(table){
   let fields,body
   const q={
    select(value){fields=value;return q},
    eq(key,value){assert.deepEqual([key,value],['id',id]);return q},
    single:async()=>{assert.equal(fields,'event_id,workplace_id');return lookup},
    update(value){body=value;return q},
    retry(value){assert.equal(value,false);return q},
    abortSignal(value){assert.ok(value instanceof AbortSignal);return q},
    async maybeSingle(){
     assert.equal(fields,'id,title,body')
     writes.push([table,body])
     if(receipt instanceof Error)throw receipt
     return receipt
    },
   }
   return q
  },
 }}
 t.after(()=>delete globalThis.briefingEditFixture)
 return {effects,writes}
}
test('original briefing and personal instruction forms confirm only the current saved text',async t=>{
 for(const [change,table] of [[updateBriefing,'briefings'],[updatePersonalInstruction,'personal_instructions']]){
  const f=fixture(t,ok({id,...changes}))
  await change(input())
  assert.deepEqual(f.writes,[[table,changes]])
  assert.deepEqual(f.effects,['/briefings'])
 }
})
test('original briefing edits do not refresh as saved on an empty, stale or interrupted acknowledgement',async t=>{
 for(const value of [ok(null),ok({id,...changes,body:'Earlier content'}),new Error('Temporary')]){
  const f=fixture(t,value)
  await assert.rejects(updateBriefing(input()),{name:'WorkAttachmentUnconfirmed'})
  assert.deepEqual(f.writes,[['briefings',changes]])
  assert.deepEqual(f.effects,[])
 }
})

const workplace='10000000-0000-4000-8000-000000000004'
const recipient='10000000-0000-4000-8000-000000000005'
function newForm(withWorkplace=false,photo=true){
 const f=input()
 f.set('event_id',event)
 f.set('user_id',recipient)
 if(withWorkplace)f.set('workplace_id',workplace)
 if(photo)f.set('briefing_document',new File(['synthetic instruction'],'fixture.txt',{type:'text/plain'}))
 return f
}
function creationFixture(t,opts={}){
 const effects=[],log=[]
 let parent,metadata,uploadCount=0
 const db={
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc:async(name,args)=>{
   if(name==='upt_current_profile')return ok([{approved:true,account_blocked:false,role:opts.role??'admin'}])
   if(name==='upt_current_effective_role')return ok(opts.role??'admin')
   if(name==='upt_feature_allowed'){log.push([name,args]);return ok(opts.feature??true)}
   assert.fail(name)
  },
  from(table){
   let fields,body,method,signal,noRetry
   const filters=[]
   const q={
    select(value){fields=value;return q},
    eq(key,value){filters.push([key,value]);return q},
    in(key,value){filters.push([key,value]);return q},
    then(resolve,reject){
     if(method==='delete'){
      if(table==='work_attachments'){
       assert.equal(fields,'storage_path')
       assert.equal(filters.length,1)
       assert.equal(filters[0][0],'storage_path')
       log.push(['metadata-delete',filters[0][1]])
       return Promise.resolve().then(()=>opts.rollback(filters[0][1],signal,noRetry)).then(resolve,reject)
      }
      assert.deepEqual(filters,[['id',parent]])
      return Promise.resolve(ok(null)).then(resolve,reject)
     }
     assert.equal(table,'work_attachments')
     assert.equal(fields,'id')
     assert.equal(method,undefined)
     assert.equal(filters.length,1)
     assert.equal(filters[0][1],parent)
     return Promise.resolve({count:0,error:null}).then(resolve,reject)
    },
    retry(value){assert.equal(value,false);noRetry=true;return q},
    abortSignal(value){assert.ok(value instanceof AbortSignal);signal=value;return q},
    insert(value){
     body=value;method='insert'
     if(table==='work_attachments'){
      metadata=value
      log.push(['link',value])
      return Promise.resolve(Object.hasOwn(opts,'link')?opts.link:{error:null})
     }
     return q
    },
    delete(){log.push(['delete',table]);method='delete';return q},
    async single(){
     if(table==='workplaces'){assert.deepEqual(filters,[['id',workplace]]);return opts.workplace??ok({event_id:event})}
     assert.equal(method,'insert');assert.equal(fields,'id');parent=body.id
     log.push(['parent',table,body])
     if(opts.parent instanceof Error)throw opts.parent
     return opts.parent??ok({id:parent})
    },
    async maybeSingle(){
     if(table==='event_members'){log.push(['membership',filters]);return opts.membershipReceipt??ok(opts.member===false?null:{event_id:event,user_id:recipient})}
     assert.equal(table,'work_attachments')
     log.push(['verify-link',filters])
     return opts.confirmLink?ok({id,...metadata}):ok(null)
    },
   }
   return q
  },
  storage:{from(bucket){
   assert.equal(bucket,'work-media')
   return {
    async upload(path,file,settings){assert.equal(file.name,'fixture.txt');assert.equal(settings.upsert,false);log.push(['upload',path]);return opts.uploads?.[uploadCount++]??opts.upload??ok({path})},
    async remove(paths){log.push(['storage-remove',paths]);return ok([])},
   }
  }},
 }
 globalThis.briefingEditFixture={db,effects}
 t.after(()=>delete globalThis.briefingEditFixture)
 return {effects,log}
}

for(const [type,action,table,field] of [
 ['briefing',createBriefing,'briefings','briefing_id'],['instruction',createPersonalInstruction,'personal_instructions','personal_instruction_id'],
]){
 test('original '+type+' attaches only after the generated parent was confirmed',async t=>{
  const f=creationFixture(t)
  await action(newForm(type==='instruction'))
  const writes=f.log.filter(([op])=>op!=='membership')
  assert.deepEqual(writes.map(([op])=>op),['parent','upload','link'])
  const parent=writes[0][2]
  assert.equal(writes[0][1],table)
  assert.equal(parent.event_id,event)
  assert.equal(parent.created_by,actor)
  assert.equal(parent.workplace_id,type==='instruction'?workplace:null)
  if(type==='instruction')assert.equal(parent.user_id,recipient)
  assert.ok(writes[1][1].startsWith(actor+'/'+type+'/'+parent.id+'/'))
  assert.equal(writes[2][1][field],parent.id)
  assert.deepEqual(f.effects,['/briefings'])
 })
 for(const [label,parent] of [['missing',ok(null)],['different',ok({id})],['interrupted',new Error('fixture transport')]]){
  test('original '+type+' never uploads, deletes or retries after '+label+' confirmation',async t=>{
   const f=creationFixture(t,{parent})
   await assert.rejects(action(newForm()),{name:'WorkAttachmentUnconfirmed'})
   assert.deepEqual(f.log.filter(([op])=>op!=='membership').map(([op])=>op),['parent'])
   assert.deepEqual(f.effects,[])
  })
 }
}
for(const [label,rollback,removed] of [
 ['missing status',([path])=>({data:[{storage_path:path}]}),false],
 ['undefined status',([path])=>({error:undefined,data:[{storage_path:path}]}),false],
 ['failed delete',([path])=>({error:{message:'fixture failure'},data:[{storage_path:path}]}),false],
 ['no receipt',()=>null,false],
 ['interrupted delete',()=>{throw new Error('fixture interrupted delete')},false],
 ['no removed metadata',()=>ok([]),false],
 ['unrelated result',()=>ok([{storage_path:'fixture-unrelated'}]),false],
 ['exact result',([path])=>ok([{storage_path:path}]),true],
 ['mixed results',([path])=>ok([null,{storage_path:'fixture-unrelated'},{storage_path:path},{storage_path:path}]),true],
]){
 test('attachment rollback removes only storage confirmed unlinked: '+label,async t=>{
  const f=creationFixture(t,{rollback,uploads:[undefined,{data:null,error:{message:'fixture upload failure'}}]})
  const form=newForm()
  form.append('photos',new File(['other synthetic instruction'],'fixture.txt',{type:'text/plain'}))
  await assert.rejects(createBriefing(form),removed?/Media uploaden mislukt/:{name:'WorkAttachmentUnconfirmed'})
  assert.equal(f.log.some(([op,table])=>op==='delete'&&table==='briefings'),removed)
  const uploads=f.log.filter(([op])=>op==='upload').map(([,path])=>path)
  assert.equal(uploads.length,2)
  assert.notEqual(uploads[0],uploads[1])
  assert.deepEqual(f.log.filter(([op])=>op==='metadata-delete'),[['metadata-delete',[uploads[0]]]])
  assert.deepEqual(f.log.filter(([op])=>op==='storage-remove'),removed?[['storage-remove',[uploads[0]]]]:[])
  assert.deepEqual(f.effects,[])
 })
}
test('Original briefing releases a stalled rollback without refreshing or deleting the parent',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const entered=Promise.withResolvers(),hold=Promise.withResolvers()
 let metadataSignal,records
 const f=creationFixture(t,{uploads:[undefined,{data:null,error:{message:'fixture failure'}}],rollback(paths,signal,noRetry){
  assert.equal(noRetry,true)
  metadataSignal=signal
  records=paths.map(path=>({storage_path:path}))
  entered.resolve()
  return hold.promise
 }})
 const form=newForm()
 form.append('photos',new File(['Fixture'],'fixture.txt',{type:'text/plain'}))
 const result=createBriefing(form)
 let observed
 result.catch(error=>{observed=error})
 try{
  await entered.promise
  t.mock.timers.tick(6000)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(observed?.name,'WorkAttachmentUnconfirmed')
  assert.equal(metadataSignal.aborted,true)
 }finally{hold.resolve(ok(records));await assert.rejects(result,{name:'WorkAttachmentUnconfirmed'})}
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(f.log.filter(([op])=>op==='metadata-delete').length,1)
 assert.equal(f.log.some(([op,table])=>op==='storage-remove'||op==='delete'&&table==='briefings'),false)
 assert.deepEqual(f.effects,[])
})

test('an unreadable attachment link receipt triggers a scoped read, not a false positive or cleanup',async t=>{
 const f=creationFixture(t,{link:{}})
 await assert.rejects(createBriefing(newForm()),{name:'WorkAttachmentUnconfirmed'})
 assert.deepEqual(f.log.map(([op])=>op),['parent','upload','link','verify-link'])
 assert.deepEqual(f.effects,[])
})
test('an exact attachment record can confirm a write after the response was lost',async t=>{
 const f=creationFixture(t,{link:{},confirmLink:true})
 await createPersonalInstruction(newForm(true))
 assert.deepEqual(f.log.map(([op])=>op),['membership','parent','upload','link','verify-link'])
 const expected=f.log[3][1]
 assert.deepEqual(f.log[4][1],[['personal_instruction_id',expected.personal_instruction_id],['storage_path',expected.storage_path],['uploaded_by',actor]])
 assert.deepEqual(f.effects,['/briefings'])
})
test('a missing crew member or disabled feature stops original instruction creation before any write',async t=>{
 const noMember=creationFixture(t,{member:false})
 await assert.rejects(createPersonalInstruction(newForm(true,false)),/personeel/)
 assert.deepEqual(noMember.log.map(([op])=>op),['membership'])
 const denied=creationFixture(t,{role:'responsible_lead',feature:false})
 await assert.rejects(createBriefing(newForm(true,false)),/niet beschikbaar/)
 assert.deepEqual(denied.log.map(([op])=>op),['membership','upt_feature_allowed'])
})

test('original emergency save refreshes exactly the three views only on an explicit void receipt',async t=>{
 const effects=[],calls=[]
 let receipt={data:null,error:null}
 globalThis.briefingEditFixture={effects,db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   if(name==='upt_is_approved'||name==='upt_is_admin')return Promise.resolve(ok(true))
   assert.equal(name,'upt_upsert_event_emergency_information')
   calls.push(args)
   return {retry(enabled){assert.equal(enabled,false);return this},abortSignal:async signal=>{assert.ok(signal instanceof AbortSignal);return receipt}}
  },
 }}
 t.after(()=>delete globalThis.briefingEditFixture)
 const fields=new FormData()
 fields.set('event_id',event)
 fields.set('emergency_number',' 112 ')
 fields.set('assembly_point',' Fixture gate ')
 await updateEventEmergencyInformation(fields)
 assert.deepEqual(effects,['/events','/incidents','/'])
 assert.deepEqual(calls,[{p_event:event,p_emergency_number:'112',p_assembly_point:'Fixture gate',p_first_aid_contact:undefined,p_security_contact:undefined,p_procedure:undefined}])
 effects.length=0
 for(const pending of [{error:null},{data:undefined,error:null},{data:null,error:{}},{data:false,error:null},null]){
  receipt=pending
  const before=calls.length
  await assert.rejects(updateEventEmergencyInformation(fields),{cause:'emergency_save_unconfirmed'})
  assert.equal(calls.length,before+1)
  assert.deepEqual(effects,[])
 }
 receipt={data:null,error:{code:'P0001',message:'fixture rejection'}}
 await assert.rejects(updateEventEmergencyInformation(fields),{cause:'emergency_save_rejected'})
 const before=calls.length
 const savedReceipt={data:null,error:null}
 receipt=savedReceipt
 fields.append('assembly_point','Wrong gate')
 await assert.rejects(updateEventEmergencyInformation(fields),/Controleer je invoer/)
 assert.equal(calls.length,before)
 fields.set('assembly_point','Correct gate')
 fields.set('first_aid_contact','')
 await updateEventEmergencyInformation(fields)
 assert.equal(calls.length,before+1)
 assert.equal(calls.at(-1).p_assembly_point,'Correct gate')
 assert.equal(calls.at(-1).p_first_aid_contact,undefined)
 effects.length=0
 fields.set('emergency_number','112 / 101')
 await assert.rejects(updateEventEmergencyInformation(fields),/geldig noodnummer/)
 assert.equal(calls.length,before+1)
 assert.deepEqual(effects,[])
})
test('lost emergency-save response times out without retry',async()=>{
 const {confirmEmergencySave}=await import('../lib/events/emergency-save-confirmation.ts')
 let reads=0,actual
 await assert.rejects(confirmEmergencySave(signal=>{
  reads++;actual=signal;return new Promise(()=>{})
 },{budget:15}),{cause:'emergency_save_unconfirmed'})
 assert.equal(reads,1)
 assert.equal(actual.aborted,true)
})

test('original briefing and instruction do not save into a different event from the one selected',async t=>{
 for(const action of [createBriefing,createPersonalInstruction]){
  const f=creationFixture(t),form=newForm(true)
  form.set('event_id',recipient)
  await assert.rejects(action(form),/gekozen werkplek hoort niet meer bij dit evenement/)
  assert.deepEqual(f.log,[])
  assert.deepEqual(f.effects,[])
 }
})

for(const [action,role,route,blocked] of [
 [createBriefing,'admin',true,'workplace'],
 [createPersonalInstruction,'admin',true,'workplace'],
 [createBriefing,'responsible_lead',false,'event-manager'],
 [createPersonalInstruction,'responsible_lead',false,'feature'],
 [createPersonalInstruction,'admin',false,'recipient'],
 [updateBriefing,'admin',false,'current'],
 [updatePersonalInstruction,'admin',false,'current'],
]){
 test(action.name+' stops at a stalled '+blocked+' read before writing or uploading',async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers(),effects=[],writes=[]
  let signal,retries,attempts=0
  const read=(stage,data)=>stage!==blocked?ok(data):{
   retry(value){retries=value;return this},
   abortSignal(value){signal=value;return this},
   then(resolve,reject){attempts++;started.resolve();return release.promise.then(()=>ok(data)).then(resolve,reject)}
  }
  globalThis.briefingEditFixture={effects,db:{
   auth:{getUser:async()=>ok({user:{id:actor}})},
   rpc(name,args){
    if(name==='upt_current_profile')return ok([{approved:true,role}])
    if(name==='upt_current_effective_role')return ok(role)
    assert.equal(name,'upt_feature_allowed')
    assert.equal(args.p_event,event)
    return read('feature',true)
   },
   from(table){
    let fields
    const q={
     select(value){fields=value;return q},eq(){return q},in(){return q},
     single(){return table==='workplaces'?read('workplace',{event_id:event}):read('current',{event_id:event,workplace_id:null})},
     maybeSingle(){assert.equal(table,'event_members');return fields==='event_id'?read('event-manager',{event_id:event}):read('recipient',{user_id:recipient})},
     insert(){writes.push(table);assert.fail('read must finish before insert')},
     update(){writes.push(table);assert.fail('read must finish before update')},
    }
    return q
   },
   storage:{from(){writes.push('storage');assert.fail('read must finish before upload')}},
  }}
  t.after(()=>delete globalThis.briefingEditFixture)
  t.mock.timers.enable({apis:['setTimeout']})
  const saving=action(newForm(route))
  await started.promise
  try{
   assert.equal(retries,false)
   assert.ok(signal instanceof AbortSignal)
   t.mock.timers.tick(3500)
   await assert.rejects(saving,/De aanvraag kon niet worden verwerkt/)
   assert.equal(signal.aborted,true)
  }finally{release.resolve();await saving.catch(()=>{});t.mock.timers.reset()}
  assert.equal(attempts,1)
  assert.deepEqual(writes,[])
  assert.deepEqual(effects,[])
 })
}


for(const [create,update,table,notFound] of [
 [createBriefing,updateBriefing,'briefings','Instructie niet gevonden.'],
 [createPersonalInstruction,updatePersonalInstruction,'personal_instructions','Persoonlijke instructie niet gevonden.'],
]){
 test(create.name+' can use the selected workplace without an explicit event field',async t=>{
  const f=creationFixture(t),form=newForm(true,false)
  form.delete('event_id')
  await create(form)
  const writes=f.log.filter(([op])=>op==='parent')
  assert.equal(writes.length,1)
  assert.equal(writes[0][1],table)
  assert.equal(writes[0][2].event_id,event)
  assert.equal(writes[0][2].workplace_id,workplace)
  assert.deepEqual(f.effects,['/briefings'])
 })
 test(create.name+' refuses an unavailable workplace before any save or attachment',async t=>{
  for(const [result,message] of [[ok(null),'Werkplek niet gevonden.'],[{data:null,error:{code:'PGRST116'}},'Opslaan mislukt. Controleer je invoer en probeer opnieuw.']]){
   const f=creationFixture(t,{workplace:result})
   await assert.rejects(create(newForm(true)),{message})
   assert.deepEqual(f.log,[])
   assert.deepEqual(f.effects,[])
  }
 })
 test(create.name+' removes a new parent when its first attachment was explicitly rejected',async t=>{
  const f=creationFixture(t,{upload:{data:null,error:{message:'fixture storage rejected the file'}}})
  await assert.rejects(create(newForm()),{message:'Media uploaden mislukt.'})
  assert.deepEqual(f.log.filter(([op])=>op!=='membership').map(([op])=>op),['parent','upload','delete'])
  assert.deepEqual(f.log.at(-1),['delete',table])
  assert.deepEqual(f.effects,[])
 })
 test(update.name+' stops if the existing form record has been removed',async t=>{
  const f=fixture(t,ok({id,...changes}),ok(null))
  await assert.rejects(update(input()),{message:notFound})
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.effects,[])
 })
}
test('original responsible lead sees a useful message when their event assignment was removed',async t=>{
 const f=creationFixture(t,{role:'responsible_lead',member:false})
 await assert.rejects(createBriefing(newForm(true,false)),{message:'Je bent niet als verantwoordelijke aan dit evenement toegewezen.'})
 assert.deepEqual(f.log,[['membership',[['event_id',event],['user_id',actor],['event_role',['responsible_lead','admin']]]]])
 assert.deepEqual(f.effects,[])
})

test('Original briefing forms reject an ambiguous draft before any event read, upload or text update',async t=>{
 const options={
  event_id:recipient,workplace_id:recipient,user_id:actor,id:recipient,title:'Alternate title',body:'Alternate instructions',
  briefing_document:new File(['Second attachment'],'second.txt',{type:'text/plain'}),
 }
 for(const [run,fields] of [
  [createBriefing,['event_id','workplace_id','title','body','briefing_document']],
  [createPersonalInstruction,['event_id','workplace_id','user_id','title','body','briefing_document']],
  [updateBriefing,['id','title','body','briefing_document']],
  [updatePersonalInstruction,['id','title','body','briefing_document']],
 ])for(const field of fields){
  const created=run===createBriefing||run===createPersonalInstruction
  const fixtureState=created?creationFixture(t):fixture(t,ok({id,...changes}))
  const form=newForm(true)
  form.append(field,options[field])
  const prior=[...form]
  await assert.rejects(run(form),/Opslaan mislukt/,run.name+' '+field)
  assert.deepEqual([...form],prior,run.name+' '+field)
  assert.deepEqual(created?fixtureState.log:fixtureState.writes,[],run.name+' '+field)
  assert.deepEqual(fixtureState.effects,[])
 }
})

test('Original briefing never saves from an unacknowledged workplace, instruction or selected recipient reply',async t=>{
 for(const error of [undefined,false,0,'']){
  const location=creationFixture(t,{workplace:{data:{event_id:event},error}})
  await assert.rejects(createBriefing(newForm(true,false)),/Opslaan mislukt/)
  assert.deepEqual(location.log,[])
  const member=creationFixture(t,{membershipReceipt:{data:{user_id:recipient},error}})
  await assert.rejects(createPersonalInstruction(newForm(true,false)),/Opslaan mislukt/)
  assert.deepEqual(member.log.map(([phase])=>phase),['membership'])
  for(const edit of [updateBriefing,updatePersonalInstruction]){
   const f=fixture(t,ok({id,...changes}),{data:{event_id:event,workplace_id:workplace},error})
   await assert.rejects(edit(input()),/Opslaan mislukt/)
   assert.deepEqual(f.writes,[])
   assert.deepEqual(f.effects,[])
  }
 }
 const wrong=creationFixture(t,{membershipReceipt:ok({user_id:actor})})
 await assert.rejects(createPersonalInstruction(newForm(true,false)),/personeel/)
 assert.deepEqual(wrong.log.map(([phase])=>phase),['membership'])
 const fresh=creationFixture(t)
 await createPersonalInstruction(newForm(true,false))
 assert.equal(fresh.log.at(-1)[2].user_id,recipient)
 assert.deepEqual(fresh.effects,['/briefings'])
})
