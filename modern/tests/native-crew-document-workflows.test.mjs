import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalCrewActionResponse} from '../src/api/native-final-crew-actions.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,doc]=Array.from({length:4},(_,i)=>key(i+1))
const origin='https://fixture.invalid'
const file=new File(['Drank,Bonnen\nCola,1\n'],' prijslijst.csv ',{type:'text/csv'})
function fixture({lead=false,missingReceipt=false,lookupFound=false,lookupChange={},uploadReply=path=>({data:{path,fullPath:'work-media/'+path,id:doc},error:null})}={}){
 const changes=[],reads=[]
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:(name,args)=>{
   if(name==='upt_current_session_context'){
    const role=lead?'responsible_lead':'admin'
    return {data:[{id:actor,approved:true,role,effective_role:role,is_owner:false,account_blocked:false}],error:null}
   }
   assert.equal(name,'upt_create_event_document')
   changes.push(['create',args])
   return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){assert.equal(signal.aborted,false);return Promise.resolve(missingReceipt?{data:null,error:new Error('unconfirmed fixture response')}:{data:doc,error:null})}}
  },
  storage:{from(bucket){
   assert.equal(bucket,'work-media')
   return {async upload(path,upload,options){
    changes.push(['upload',path,await upload.text(),options])
    return uploadReply(path)
   }}
  }},
  from(table){
   assert.equal(table,'event_documents')
   const filters=[]
   const q={
    select:()=>q,eq:(k,v)=>{filters.push([k,v]);return q},
    is:(k,v)=>{filters.push([k,v]);return q},
    retry:enabled=>{assert.equal(enabled,false);return q},
    abortSignal:signal=>{assert.equal(signal.aborted,false);return q},
    async maybeSingle(){
     reads.push(filters)
     const args=changes.at(-1)[1]
     return {data:lookupFound?{
      id:doc,event_id:event,workplace_id:args.p_workplace,uploaded_by:actor,storage_path:args.p_storage_path,
      kind:args.p_kind,audience:args.p_audience,title:args.p_title,file_name:args.p_file_name,file_size_bytes:args.p_file_size_bytes,is_active:true,
      description:args.p_description||null,mime_type:args.p_mime_type,offline_critical:args.p_offline_critical===true,...lookupChange,
     }:null,error:null}
    }
   };return q
  }
 }
 return {db,changes,reads}
}
async function run(f,action,fields,signal){
 const id='lib/actions/uptilldawn.ts#'+action,form=new FormData()
 for(const [k,v] of Object.entries(fields))form.set(k,v)
 const body=new FormData()
 body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
 return finalCrewActionResponse(new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Accept-Language':'fr'},body,signal}),f.db,id)
}
test('a price-list upload becomes a workplace document marked for offline use',async()=>{
 const f=fixture({lead:true})
 assert.equal((await run(f,'createPriceListDocument',{event_id:event,workplace_id:workplace,workplace_name:'Bar drank',document:file})).status,200)
 const [[action,path,text,options],[name,args]]=f.changes
 assert.deepEqual([action,name,text,options],['upload','create',await file.text(),{contentType:'text/csv',upsert:false}])
 assert.match(path,new RegExp('^'+actor+'/document/[0-9a-f-]{36}\\.csv$'))
 assert.deepEqual(args,{p_event:event,p_workplace:workplace,p_kind:'technical',p_audience:'employee',
  p_title:'Prijslijst · Bar drank',p_description:'Actuele prijslijst voor Bar drank.',p_storage_path:path,
  p_file_name:'prijslijst.csv',p_mime_type:'text/csv',p_file_size_bytes:file.size,p_offline_critical:true})
 assert.deepEqual(f.reads,[])
 const noWorkplace=fixture({lead:true})
 assert.equal((await run(noWorkplace,'createPriceListDocument',{event_id:event,workplace_name:'Bar drank',document:file})).status,422)
 assert.deepEqual(noWorkplace.changes,[])
})
test('unconfirmed document upload checks the exact stored document without deleting or submitting twice',async()=>{
 for(const lookupFound of [true,false]){
  const f=fixture({missingReceipt:true,lookupFound})
  const response=await run(f,'createEventDocument',{event_id:event,kind:'crew',audience:'employee',title:'Technische crew',document:file})
  assert.equal(response.status,lookupFound?200:409)
  if(!lookupFound)assert.match((await response.json()).error,/Actualisez les documents/)
  assert.deepEqual(f.changes.map(([action])=>action),['upload','create'])
  assert.deepEqual(f.reads,[[['event_id',event],['uploaded_by',actor],['storage_path',f.changes[0][1]],['workplace_id',null]]])
 }
})
test('uploaded price-list names remain valid at the workplace label limit',async()=>{
 const workplaceName='A'.repeat(187)+'🌙'+'B'.repeat(11)
 const f=fixture({lead:true})
 const response=await run(f,'createPriceListDocument',{event_id:event,workplace_id:workplace,workplace_name:workplaceName,document:file})
 assert.equal(response.status,200)
 const args=f.changes[1][1]
 assert.ok(args.p_title.startsWith('Prijslijst · '))
 assert.ok(args.p_title.length<=200&&args.p_title.isWellFormed())
 assert.equal(args.p_description,'Actuele prijslijst voor '+workplaceName+'.')
})

test('price-list metadata recovery requires a current, exact copy of the just-uploaded document',async()=>{
 for(const [label,lookupChange,status] of [
  ['correct workplace and copy',{},200],
  ['older archived entry',{is_active:false},409],
  ['earlier event-wide price-list revision',{workplace_id:null},409],
  ['earlier classification',{kind:'crew'},409],
  ['earlier audience',{audience:'responsible'},409],
  ['earlier title',{title:'Prijslijst · vorige editie'},409],
  ['earlier filename',{file_name:'vorige-edition.csv'},409],
  ['older file content length',{file_size_bytes:file.size-1},409],
  ['older file type',{mime_type:'text/plain'},409],
  ['stale multilingual document description',{description:'Vorige prijslijst'},409],
  ['file not available offline',{offline_critical:false},409],
  ['unconfirmed offline flag',{offline_critical:undefined},409],
 ]){
  const f=fixture({lead:true,missingReceipt:true,lookupFound:true,lookupChange})
  const response=await run(f,'createPriceListDocument',{event_id:event,workplace_id:workplace,workplace_name:'Bar drank',document:file})
  assert.equal(response.status,status,label)
  const result=await response.json()
  assert.equal(result.refresh,status===200?true:undefined)
  if(status===409)assert.equal(result.code,'document_unconfirmed')
  assert.deepEqual(f.changes.map(([action])=>action),['upload','create'],label)
  assert.deepEqual(f.reads,[[['event_id',event],['uploaded_by',actor],['storage_path',f.changes[0][1]],['workplace_id',workplace]]],label)
 }
})

test('interrupted document uploads do not create a metadata row and can be verified before an explicit retry',async()=>{
 const fields={event_id:event,kind:'crew',audience:'employee',title:'Technische crew',document:file}
 for(const uploadReply of [()=>({error:{message:'Offline'}}),()=>{throw new TypeError('Fixture connection lost')}]){
  const f=fixture({uploadReply})
  const result=await run(f,'createEventDocument',fields)
  assert.equal(result.status,409)
  assert.equal((await result.json()).code,'document_unconfirmed')
  assert.deepEqual(f.changes.map(([action])=>action),['upload'])
  assert.deepEqual(f.reads,[])
 }
 const controller=new AbortController()
 const started=Promise.withResolvers(),receipt=Promise.withResolvers()
 const f=fixture({uploadReply:()=>{started.resolve();return receipt.promise}})
 const pending=run(f,'createEventDocument',fields,controller.signal)
 await started.promise
 controller.abort()
 const result=await pending
 assert.equal(result.status,409)
 assert.equal((await result.json()).code,'document_unconfirmed')
 receipt.resolve({error:null})
 await Promise.resolve()
 assert.deepEqual(f.changes.map(([action])=>action),['upload'])
 assert.deepEqual(f.reads,[])
 const retry=fixture()
 assert.equal((await run(retry,'createEventDocument',fields)).status,200)
 assert.deepEqual(retry.changes.map(([action])=>action),['upload','create'])
})

test('the event document form requires an actual nonempty file and corrected details before an upload',async()=>{
 const context={event_id:event,kind:'crew',audience:'employee',title:'Technische crew'}
 for(const fields of [context,{...context,document:''},
  {...context,document:new File([],'empty.csv',{type:'text/csv'})},
  {...context,document:file,title:'   '}]){
  const f=fixture()
  assert.equal((await run(f,'createEventDocument',fields)).status,422)
  assert.deepEqual(f.changes,[])
  assert.deepEqual(f.reads,[])
 }
 const f=fixture()
 const result=await run(f,'createEventDocument',{...context,document:file,offline_critical:'on',description:'  Read at entry  '})
 assert.equal(result.status,200)
 assert.equal(f.changes[1][1].p_offline_critical,true)
 assert.equal(f.changes[1][1].p_description,'Read at entry')
})

test('Worker recovery requires a confirmed null for an intentionally blank document description',async()=>{
 for(const description of [null,'','Previous revision']){
  const f=fixture({missingReceipt:true,lookupFound:true,lookupChange:{description}})
  const result=await run(f,'createEventDocument',{event_id:event,kind:'crew',audience:'employee',
   title:'Fixture briefing',description:'   ',document:file})
  assert.equal(result.status,description===null?200:409)
  assert.deepEqual(f.changes.map(([action])=>action),['upload','create'])
  assert.equal(f.changes[1][1].p_description,'')
  assert.equal(f.reads.length,1)
  if(description===null)assert.equal((await result.json()).refresh,true)
  else assert.equal((await result.json()).code,'document_unconfirmed')
 }
})

test('an unconfirmed storage receipt cannot create an event document',async()=>{
 const fields={event_id:event,kind:'crew',audience:'employee',title:'Technische crew',document:file}
 for(const make of [()=>null,path=>({path}),path=>({path,fullPath:'work-media/'+path}),
  path=>({path,fullPath:'work-media/another-document.txt',id:doc}),
  path=>({path:'another-document.txt',fullPath:'work-media/'+path,id:doc}),
  path=>({path,fullPath:'work-media/'+path,id:''}),
 ]){
  const f=fixture({uploadReply:path=>({data:make(path),error:null})})
  const response=await run(f,'createEventDocument',fields)
  assert.equal(response.status,409)
  assert.equal((await response.json()).code,'document_unconfirmed')
  assert.deepEqual(f.changes.map(([action])=>action),['upload'])
  assert.deepEqual(f.reads,[])
 }
})

test('Worker preserves a supplementary character at the edge of a document description',async()=>{
 const prefix='é'.repeat(1999)+'🚚'
 const f=fixture()
 const result=await run(f,'createEventDocument',{event_id:event,kind:'crew',audience:'employee',
  title:'Technische crew',description:prefix+' Café à 12 €',document:file})
 assert.equal(result.status,200)
 assert.equal(f.changes[1][1].p_description,prefix)
 assert.equal(f.changes[1][1].p_file_size_bytes,file.size)
})
