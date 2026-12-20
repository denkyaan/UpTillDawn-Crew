import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../lib/migration/wire.ts'
import {finalCrewActionResponse} from '../modern/src/api/native-final-crew-actions.ts'

const key=n=>'d6800000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,documentId]=[1,2,3,4].map(key)
const origin='https://crew.fixture.invalid'
const ok=data=>({data,error:null})
const offline=()=>{throw new Error('Temporary fixture transport failure')}
const pdf=new File(['%PDF-1.4\nFixture\n%%EOF'],'Safety plan.pdf',{type:'application/pdf'})
const list=new File(['Water 1 bon\nCola 2 bonnen'],'Softs.txt',{type:'text/plain'})
const fields={event_id:event,title:'  Safety plan  ',kind:'safety',audience:'employee',description:' East entrance ',document:pdf}
function fixture({role='admin',upload=path=>ok({path,fullPath:'work-media/'+path,id:documentId}),save=ok(documentId),observe}={}){
 const calls=[]
 const person={id:actor,approved:true,account_blocked:false,is_owner:false,role,effective_role:role}
 let saved
 return {calls,db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   if(name==='upt_current_session_context')return Promise.resolve(ok([person]))
   assert.equal(name,'upt_create_event_document')
   saved=args
   calls.push(['metadata',args])
   return {retry(flag){assert.equal(flag,false);return this},async abortSignal(signal){
    assert.equal(signal.aborted,false)
    return typeof save==='function'?save(signal):save
   }}
  },
  storage:{from(bucket){
   assert.equal(bucket,'work-media')
   return {async upload(path,file,options){
    calls.push(['upload',path,file.name,await file.text(),options])
    return typeof upload==='function'?upload(path):upload
   },remove(){assert.fail('an uncertain document must not be deleted')}}
  }},
  from(table){
   assert.equal(table,'event_documents')
   const filters=[]
   let active
   const query={
    select(){return query},eq(column,value){filters.push([column,value]);return query},
    is(column,value){assert.equal(value,null);filters.push([column,value]);return query},
    retry(flag){assert.equal(flag,false);return query},abortSignal(signal){active=signal;return query},
    async maybeSingle(){
     calls.push(['observe',filters])
     assert.equal(active.aborted,false)
     const {p_event:event_id,p_workplace:workplace_id,p_storage_path:storage_path,p_kind:kind,
      p_audience:audience,p_title:title,p_file_name:file_name,p_file_size_bytes:file_size_bytes}=saved
     const expected={id:documentId,event_id,workplace_id,storage_path,kind,audience,title,file_name,file_size_bytes,
      uploaded_by:actor,is_active:true,description:saved.p_description||null,
      mime_type:saved.p_mime_type,offline_critical:saved.p_offline_critical===true}
     return observe?observe(expected):ok(expected)
    },
   }
   return query
  },
 }}
}
async function submit(desk,name='createEventDocument',values=fields,locale='en',signal){
 const action='lib/actions/uptilldawn.ts#'+name
 const form=new FormData(),body=new FormData()
 for(const [field,value] of Object.entries(values))form.set(field,value)
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([form],body)))
 const result=await finalCrewActionResponse(new Request(origin+'/api/migration/actions',{
  method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Accept-Language':locale},body,signal,
 }),desk.db,action)
 assert.equal(result.headers.get('cache-control'),'private, no-store')
 return [result.status,await result.json()]
}
test('Original native crew publishes an event safety document or a typed, offline workplace price list exactly once',async()=>{
 for(const [name,values,role,extension,props] of [
  ['createEventDocument',fields,'admin','pdf',{p_workplace:null,p_kind:'safety',p_audience:'employee',
   p_title:'Safety plan',p_description:'East entrance',p_offline_critical:false}],
  ['createPriceListDocument',{...fields,document:list,workplace_id:workplace,workplace_name:'  Bar · Softs  '},'responsible_lead','txt',
   {p_workplace:workplace,p_kind:'technical',p_audience:'employee',p_title:'Prijslijst · Bar · Softs',
    p_description:'Actuele prijslijst voor Bar · Softs.',p_offline_critical:true}],
 ]){
  const desk=fixture({role})
  const [status,packet]=await submit(desk,name,values)
  assert.deepEqual([status,packet.refresh],[200,true])
  const file=values.document
  const path=desk.calls[0][1]
  assert.match(path,new RegExp('^'+actor+'/document/[0-9a-f-]{36}\\.'+extension+'$'))
  assert.deepEqual(desk.calls,[
   ['upload',path,file.name,await file.text(),{contentType:file.type,upsert:false}],
   ['metadata',{p_event:event,p_storage_path:path,p_file_name:file.name,p_mime_type:file.type,p_file_size_bytes:file.size,...props}],
  ])
 }
})

test('Original native crew rejects missing document inputs or unsupported video before starting storage',async()=>{
 const video=new File([Uint8Array.of(0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,105,115,111,109)],'clip.mp4',{type:'video/mp4'})
 for(const [role,name,patch] of [
  ['admin','createEventDocument',{document:''}],
  ['admin','createEventDocument',{document:new File([],'empty.pdf',{type:'application/pdf'})}],
  ['admin','createEventDocument',{document:video}],
  ['admin','createEventDocument',{document:new File(['ordinary text'],'notes.txt',{type:'application/octet-stream'})}],
  ['admin','createEventDocument',{title:' '}],
  ['admin','createEventDocument',{audience:'everyone'}],
  ['admin','createEventDocument',{kind:'general'}],
  ['admin','createPriceListDocument',{workplace_id:workplace,workplace_name:' '}],
  ['responsible_lead','createEventDocument',{}],
 ]){
  const desk=fixture({role})
  const [status,packet]=await submit(desk,name,{...fields,...patch})
  assert.deepEqual([status,packet.code,packet.refresh],[422,'action_failed',undefined])
  assert.deepEqual(desk.calls,[])
 }
})

test('Original native crew recovers a lost document receipt only after an exact scoped lookup, never by uploading or registering twice',async()=>{
 for(const workplaceId of [undefined,workplace]){
  for(const [observe,accepted] of [
   [row=>ok(row),true],[()=>ok(null),false],[row=>ok({...row,is_active:false}),false],
   [row=>ok({...row,title:'Previous plan'}),false],[row=>ok({...row,audience:'admin'}),false],
   [row=>ok({...row,file_size_bytes:row.file_size_bytes+1}),false],
   [row=>ok({...row,description:null}),false],[row=>ok({...row,mime_type:'text/plain'}),false],
   [row=>ok({...row,offline_critical:!row.offline_critical}),false],
   [row=>ok({...row,workplace_id:workplaceId?null:workplace}),false],[offline,false],
  ]){
   const f=fixture({save:offline,observe})
   const [status,packet]=await submit(f,'createEventDocument',workplaceId?{...fields,workplace_id:workplaceId}:fields,'fr')
   assert.deepEqual(f.calls.map(([operation])=>operation),['upload','metadata','observe'])
   assert.deepEqual(f.calls.at(-1),['observe',[['event_id',event],['uploaded_by',actor],
    ['storage_path',f.calls[0][1]],['workplace_id',workplaceId??null]]])
   assert.equal(status,accepted?200:409)
   if(accepted)assert.equal(packet.refresh,true)
   else{
    assert.equal(packet.code,'document_unconfirmed')
    assert.match(packet.error,/Actualisez les documents/)
    assert.equal(packet.refresh,undefined)
   }
  }
 }
 for(const upload of [offline,{error:{message:'unconfirmed'}}]){
  const f=fixture({upload})
  const [status,packet]=await submit(f)
  assert.deepEqual([status,packet.code],[409,'document_unconfirmed'])
  assert.deepEqual(f.calls.map(([operation])=>operation),['upload'])
 }
})

test('Original document recovery confirms SQL NULL for a blank description, never an old empty-string value',async()=>{
 for(const persisted of [null,'','Previously saved description']){
  const f=fixture({save:offline,observe:row=>ok({...row,description:persisted})})
  const [status,packet]=await submit(f,'createEventDocument',{...fields,description:'   '})
  assert.equal(f.calls[1][1].p_description,'')
  assert.deepEqual(f.calls.map(([operation])=>operation),['upload','metadata','observe'])
  assert.equal(status,persisted===null?200:409)
  if(persisted===null)assert.equal(packet.refresh,true)
  else assert.equal(packet.code,'document_unconfirmed')
 }
})
