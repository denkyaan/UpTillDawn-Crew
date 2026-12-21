import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalCrewActionResponse} from '../src/api/native-final-crew-actions.ts'

const key=n=>'91000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,parent,person,record]=[1,2,3,4,5].map(key)
const origin='https://fixture.invalid'
function fixture({reported='lost',observed={},commit=true,updateError=null,updateReceipt="exact",creationReceipt="exact",removeMetadata="confirmed",beforeCleanup=async()=>{},beforeStorageRemoval=async()=>{},beforeRead=async()=>{},attachmentCount=()=>({count:0,error:null}),uploadReply}={}){
 const changes=[],reads=[],counts=[],objects=new Set()
 let attachment=null
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  async rpc(name){
   if(name==='upt_current_session_context')return {data:[{id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}],error:null}
   if(name==='upt_create_assigned_task'){changes.push(['insert','tasks']);return {data:parent,error:null}}
   assert.fail('Unexpected RPC '+name)
  },
  from(table){
   let mode='read',filters=[],columns,value,aborted=false,noRetry=false,readSignal,selectOptions
   const q={
    select(arg,options){columns=arg;selectOptions=options;return q},
    eq(k,v){filters.push([k,v]);return q},
    in(k,v){filters.push([k,v]);return q},
    insert(v){mode='insert';value=v;return q},
    delete(){mode='delete';return q},
    update(v){mode='update';value=v;return q},
    retry(flag){noRetry=flag===false;return q},
    abortSignal(signal){aborted=signal instanceof AbortSignal;readSignal=signal;return q},
    async single(){
     if(mode==='insert'){
      changes.push([mode,table,value.id]);assert.equal(noRetry&&aborted,true)
      if(creationReceipt==='interrupted')throw Error('Fixture connection interrupted')
      return {data:creationReceipt==='exact'?{id:value.id}:creationReceipt,error:null}
     }
     return {data:{id:parent,event_id:event,workplace_id:null},error:null}
    },
    maybeSingle(){
     if(table==='event_members'){mode='maybeSingle';return q}
     if(mode==='read'&&['briefings','personal_instructions'].includes(table)){
      assert.equal(columns,'event_id,workplace_id')
      assert.deepEqual(filters,[['id',parent]])
      return Promise.resolve({data:{event_id:event,workplace_id:null},error:null})
     }
     if(mode==='update'){
      changes.push([mode,table])
      assert.equal(noRetry,true)
      assert.equal(aborted,true)
      assert.equal(columns,'id,title,body')
      assert.deepEqual(filters,[['id',parent]])
      return Promise.resolve({data:updateReceipt==='exact'?{id:parent,...value}:updateReceipt,error:updateError})
     }
     assert.equal(table,'work_attachments')
     reads.push({filters,columns,aborted,noRetry})
     return Promise.resolve({data:attachment?{...attachment,...observed}:null,error:null})
    },
    then(resolve,reject){
     async function answer(){
      if(mode==='insert'&&table==='work_attachments'){
       changes.push([mode,table])
       if(commit)attachment={id:record,...value}
       if(reported==='throw')throw new Error('Temporary fixture transport failure')
       return {error:reported==='lost'?{code:'502'}:reported==='reject'?{code:'42501'}:null}
      }
      if(mode==='update'){changes.push([mode,table]);return {error:updateError}}
      if(mode==='delete'){
       changes.push([mode,table])
       if(table==='work_attachments'){
        assert.equal(columns,'storage_path')
        assert.deepEqual(filters,[['storage_path',[attachment.storage_path]]])
        await beforeCleanup(readSignal,noRetry)
        if(removeMetadata==='unavailable')throw Error('Temporary cleanup failure')
        if(removeMetadata==='unconfirmed')return {data:[],error:{code:'502'}}
        const other=key(9)+'/briefing/'+key(8)+'/unrelated.txt'
        objects.add(other)
        return {data:removeMetadata==='other'?[{storage_path:other}]:
         [{storage_path:attachment.storage_path},{storage_path:other}],error:null}
       }
       return {data:[],error:null}
      }
      if(table==='event_members'||table==='event_availability'){
       await beforeRead(table,columns,readSignal,noRetry)
       return {data:mode==='maybeSingle'?{user_id:person}:[{user_id:person}],error:null}
      }
      if(table==='work_attachments'&&selectOptions?.head===true){
       counts.push({filters,columns,selectOptions,noRetry,readSignal})
       return attachmentCount()
      }
      return {data:[],count:0,error:null}
     }
     return answer().then(resolve,reject)
    }
   }
   return q
  },
  storage:{from(bucket){
   assert.equal(bucket,'work-media')
   return {async upload(path){objects.add(path);changes.push(['upload',bucket]);return uploadReply?.(path)??{data:{path,fullPath:'work-media/'+path,id:record},error:null}},
    async remove(paths){await beforeStorageRemoval(paths);for(const path of paths)objects.delete(path);changes.push(['remove',bucket]);return {error:null}}}
  }},
 }
 return {db,reads,objects,changes,counts}
}
async function post(f,name,locale='nl',signal,selection={}){
 const id='lib/actions/uptilldawn.ts#'+name
 const data=new FormData()
 for(const [k,v] of Object.entries({id:parent,event_id:event,user_id:person,title:'Synthetic briefing',body:'Synthetic dependency'}))data.set(k,v)
 if(selection.document!==null)data.set('briefing_document',selection.document??new File(['Test only'],'fixture.txt',{type:'text/plain'}))
 for(const photo of selection.photos??[])data.append('photos',photo)
 const body=new FormData()
 body.set('_id',id);body.set('_args',JSON.stringify(encode([data],body)))
 return finalCrewActionResponse(new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Accept-Language':locale,...(selection.cookie?{Cookie:selection.cookie}:{})},body,signal}),f.db,id)
}
test('lost attachment acknowledgements recover an exact existing signed link without deleting or replaying',async()=>{
 for(const [name,type,k,reported] of [
  ['createBriefing','briefing','briefing_id','lost'],
  ['createPersonalInstruction','instruction','personal_instruction_id','throw'],
  ['createTask','task','task_id','lost'],
  ['updateBriefing','briefing','briefing_id','lost'],
 ]){
  const f=fixture({reported})
  const result=await post(f,name)
  assert.equal(result.status,200,name)
  assert.equal((await result.json()).refresh,true,name)
  assert.equal(f.changes.filter(([verb,table])=>verb==='insert'&&table==='work_attachments').length,1)
  assert.equal(f.changes.some(([verb])=>verb==='remove'||verb==='delete'),false)
  const [path]=f.objects
  const savedParent=name==='createBriefing'||name==='createPersonalInstruction'?f.changes[0][2]:parent
  assert.ok(path.startsWith(actor+'/'+type+'/'+savedParent+'/'))
  assert.deepEqual(f.reads[0].filters,[[k,savedParent],['storage_path',path],['uploaded_by',actor]])
  assert.equal(f.reads[0].noRetry,true)
  assert.equal(f.reads[0].aborted,true)
 }
})
test('unverified attachment leaves both the item and its uploaded file alone, with same-page recovery text',async()=>{
 const expected={nl:/niet bevestigd/,fr:/pas confirm/,en:/not be confirmed/,de:/nicht bestätigt/}
 for(const [locale,pattern] of Object.entries(expected)){
  const f=fixture({observed:{mime_type:'image/png'}})
  const result=await post(f,'createTask',locale)
  assert.equal(result.status,409)
  const answer=await result.json()
  assert.equal(answer.code,'work_attachment_unconfirmed')
  assert.match(answer.error,pattern)
  assert.equal(f.objects.size,1)
  assert.equal(f.changes.some(([verb])=>verb==='remove'||verb==='delete'),false)
 }
})
test('a later unconfirmed briefing edit cannot delete an acknowledged attachment',async()=>{
 const f=fixture({reported:'success',updateError:{code:'502'}})
 const result=await post(f,'updateBriefing')
 assert.equal(result.status,409)
 assert.equal((await result.json()).code,'work_attachment_unconfirmed')
 assert.equal(f.objects.size,1)
 assert.equal(f.changes.some(([verb])=>verb==='remove'||verb==='delete'),false)
})

test('definite rejection rolls back only the new unlinked file and fresh briefing',async()=>{
 const f=fixture({commit:false,reported:'reject'})
 const result=await post(f,'createBriefing')
 assert.equal(result.status,422)
 assert.deepEqual(f.changes.map(x=>x.slice(0,2)),[['insert','briefings'],['upload','work-media'],['insert','work_attachments'],
  ['remove','work-media'],['delete','briefings']])
 assert.deepEqual(f.reads,[])
 assert.equal(f.objects.size,0)
})

test('briefing and personal instruction edits reject empty or mismatched saved rows without deleting attachments',async()=>{
 for(const name of ['updateBriefing','updatePersonalInstruction'])for(const updateReceipt of [
  null,{id:person,title:'Synthetic briefing',body:'Synthetic dependency'},
  {id:parent,title:'Synthetic briefing',body:'Previous content'},
 ]){
  const f=fixture({reported:'success',updateReceipt})
  const result=await post(f,name)
  assert.equal(result.status,409,name)
  assert.equal((await result.json()).code,'work_attachment_unconfirmed')
  assert.equal(f.objects.size,1)
  assert.equal(f.changes.filter(([verb])=>verb==='update').length,1)
  assert.equal(f.changes.some(([verb])=>verb==='remove'||verb==='delete'),false)
 }
})


test('unknown briefing creation leaves the selected scope alone and never uploads or rolls back',async()=>{
 for(const name of ['createBriefing','createPersonalInstruction'])for(const creationReceipt of [null,{id:record},'interrupted']){
  const f=fixture({creationReceipt})
  const reply=await post(f,name)
  assert.equal(reply.status,409)
  assert.equal((await reply.json()).code,'work_attachment_unconfirmed')
  assert.equal(f.changes.length,1,name)
  assert.match(f.changes[0][2],/^[0-9a-f-]{36}$/)
  assert.equal(f.objects.size,0)
 }
})

for(const [cleanup,files,removed] of [
 ['confirmed',1,true],['other',2,false],['unconfirmed',1,false],['unavailable',1,false],
]){
 test('a rejected briefing edit only removes files whose metadata removal is confirmed: '+cleanup,async()=>{
  const f=fixture({reported:'success',updateError:{code:'23514'},removeMetadata:cleanup})
  const response=await post(f,'updateBriefing')
  assert.equal(response.status,removed?422:409)
  if(!removed)assert.equal((await response.json()).code,'work_attachment_unconfirmed')
  assert.deepEqual(f.changes,[['upload','work-media'],['insert','work_attachments'],
   ['update','briefings'],['delete','work_attachments'],...(removed?[['remove','work-media']]:[])])
  assert.equal(f.objects.size,files)
  if(cleanup==='confirmed'||cleanup==='other')assert.ok([...f.objects].some(path=>path.endsWith('/unrelated.txt')))
  assert.equal([...f.objects].some(path=>path.startsWith(actor+'/briefing/'+parent+'/')),!removed)
 })
}

for(const stage of ['metadata','storage']){
 test('a rejected briefing edit releases a stalled attachment rollback at '+stage,async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const entered=Promise.withResolvers(),hold=Promise.withResolvers()
  let setup
  const pause=(...args)=>{setup=args;entered.resolve();return hold.promise}
  const f=fixture({reported:'success',updateError:{code:'23514'},...(
   stage==='metadata'?{beforeCleanup:pause}:{beforeStorageRemoval:pause}
  )})
  let settled=false
  const result=post(f,'updateBriefing').then(response=>{settled=true;return response})
  try{
   await entered.promise
   t.mock.timers.tick(6000)
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(settled,true,'The form must not wait on a stalled rollback')
   const response=await result
   assert.equal(response.status,409)
   assert.equal((await response.json()).code,'work_attachment_unconfirmed')
   if(stage==='metadata'){
    assert.equal(setup[0]?.aborted,true)
    assert.equal(setup[1],true)
   }else assert.equal(setup[0].length,1)
  }finally{hold.resolve();await result}
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.changes.filter(([verb,table])=>verb==='delete'&&table==='work_attachments').length,1)
  assert.equal(f.changes.filter(([verb])=>verb==='remove').length,stage==='metadata'?0:1)
 })
}

for(const [action,relation] of [['createPersonalInstruction','event_members'],['createTask','event_availability']]){
 for(const stop of ['view closed','deadline reached']){
  test(action+' cancels an outstanding eligibility read when the '+stop,async t=>{
   if(stop==='deadline reached')t.mock.timers.enable({apis:['setTimeout']})
   const abort=new AbortController()
   let signalRead,release,attempts=0
   const started=new Promise(resolve=>{signalRead=resolve})
   const pending=new Promise(resolve=>{release=resolve})
   const f=fixture({beforeRead:async (table,columns,signal,noRetry)=>{
    if(table===relation){
     attempts++
     signalRead({signal,noRetry})
     await pending
    }
   }})
   const response=post(f,action,'nl',abort.signal)
   try{
    const read=await started
    assert.ok(read.signal instanceof AbortSignal)
    assert.equal(read.noRetry,true)
    if(stop==='view closed')abort.abort(new DOMException('Fixture view closed','AbortError'))
    else t.mock.timers.tick(6500)
    const terminal=await response
    assert.equal(terminal.status,503,'the preflight must end before the delayed response is released')
    assert.equal(read.signal.aborted,true,'transport receives the same cancellation')
    assert.deepEqual(f.changes,[])
   }finally{release()}
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(f.changes,[],'no task, instruction, or upload can start after cancellation')
   assert.equal(attempts,1)
  })
 }
}

test('briefing edits require a confirmed count before adding attachments but text-only edits need no count',async()=>{
 for(const [count,status,error] of [
  [{count:null,error:null},503,'work_attachment_count_unavailable'],
  [{count:1.5,error:null},503,'work_attachment_count_unavailable'],
  [{count:-1,error:null},503,'work_attachment_count_unavailable'],
  [{count:8,error:{message:'Offline'}},503,'work_attachment_count_unavailable'],
  [{count:10,error:null},422,'action_failed'],
  [{count:9,error:null},200,null],
 ]){
  const f=fixture({reported:'success',attachmentCount:()=>count})
  const response=await post(f,'updateBriefing','de',undefined,{cookie:'theme=dark; uptilldawn-language=fr'})
  assert.equal(response.status,status,JSON.stringify(count))
  const result=await response.json()
  if(error)assert.equal(result.code,error)
  if(status===503)assert.match(result.error,/nombre de pièces jointes/)
  assert.equal(result.refresh===true,status===200)
  assert.equal(f.counts.length,1)
  const [detail]=f.counts
  assert.deepEqual(detail.filters,[['briefing_id',parent]])
  assert.deepEqual(detail.selectOptions,{count:'exact',head:true})
  assert.equal(detail.noRetry,true)
  assert.ok(detail.readSignal instanceof AbortSignal)
  assert.deepEqual(f.changes,status===200?[
   ['upload','work-media'],['insert','work_attachments'],['update','briefings'],
  ]:[])
 }
 const f=fixture({attachmentCount:()=>assert.fail('an edit with no new attachment does not need a capacity read')})
 const empty=new File([], 'empty.txt',{type:'text/plain'})
 const response=await post(f,'updatePersonalInstruction','nl',undefined,{document:empty})
 assert.equal(response.status,200)
 assert.equal((await response.json()).refresh,true)
 assert.deepEqual(f.changes,[['update','personal_instructions']])
 assert.deepEqual(f.counts,[])
})

test('personal briefing rejects seven selected attachments, while a corrected selection exactly fits remaining slots',async()=>{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9lzzkAAAAASUVORK5CYII=','base64')
 const photos=Array.from({length:6},(_,i)=>new File([png],'fixture-'+i+'.png',{type:'image/png'}))
 const f=fixture({reported:'success',attachmentCount:()=>({count:4,error:null})})
 const excess=await post(f,'updatePersonalInstruction','nl',undefined,{photos})
 assert.equal(excess.status,422,'six photos plus a document exceeds the per-submit limit')
 assert.deepEqual(f.changes,[])
 assert.deepEqual(f.counts,[])
 const corrected=await post(f,'updatePersonalInstruction','nl',undefined,{photos,document:null})
 assert.equal(corrected.status,200)
 assert.equal((await corrected.json()).refresh,true)
 assert.equal(f.counts.length,1)
 assert.deepEqual(f.counts[0].filters,[['personal_instruction_id',parent]])
 assert.equal(f.changes.filter(([verb])=>verb==='upload').length,6)
 assert.equal(f.changes.filter(([verb,table])=>verb==='insert'&&table==='work_attachments').length,6)
 assert.deepEqual(f.changes.at(-1),['update','personal_instructions'])
 assert.equal(f.objects.size,6)
})

for(const action of ['createTask','createBriefing','updateBriefing'])test('Worker '+action+' links only the exact saved attachment and leaves uncertain uploads for same-page verification',async()=>{
 for(const mode of ['exact','unsupported-receipt','missing-error','wrong-path','wrong-bucket','empty-id']){
  const f=fixture({reported:'success',uploadReply:path=>{
   const data={path,fullPath:'work-media/'+path,id:record}
   if(mode==='unsupported-receipt')return {data:null,error:null}
   if(mode==='missing-error')return {data}
   if(mode==='wrong-path')return {data:{...data,path:'other-file.txt'},error:null}
   if(mode==='wrong-bucket')return {data:{...data,fullPath:'other-bucket/'+path},error:null}
   if(mode==='empty-id')return {data:{...data,id:''},error:null}
   return {data,error:null}
  }})
  const result=await post(f,action,'en')
  assert.equal(result.status,mode==='exact'?200:409,mode)
  assert.equal(f.changes.filter(([verb])=>verb==='upload').length,1)
  assert.equal(f.changes.filter(([verb,table])=>verb==='insert'&&table==='work_attachments').length,mode==='exact'?1:0)
  assert.equal(f.changes.some(([verb])=>verb==='delete'||verb==='remove'),false)
  assert.equal(f.objects.size,1)
  assert.deepEqual(f.reads,[])
 }
})
