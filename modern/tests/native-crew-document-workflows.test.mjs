import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalCrewActionResponse} from '../src/api/native-final-crew-actions.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,doc]=Array.from({length:4},(_,i)=>key(i+1))
const origin='https://fixture.invalid'
const file=new File(['Drank,Bonnen\nCola,1\n'],' prijslijst.csv ',{type:'text/csv'})
function fixture({lead=false,missingReceipt=false,lookupFound=false}={}){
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
    return {error:null}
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
     }:null,error:null}
    }
   };return q
  }
 }
 return {db,changes,reads}
}
async function run(f,action,fields){
 const id='lib/actions/uptilldawn.ts#'+action,form=new FormData()
 for(const [k,v] of Object.entries(fields))form.set(k,v)
 const body=new FormData()
 body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
 return finalCrewActionResponse(new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Accept-Language':'fr'},body}),f.db,id)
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
