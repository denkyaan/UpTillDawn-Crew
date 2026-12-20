import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {encode} from '../../lib/migration/wire.ts'
import {finalFinanceResponse} from '../src/api/native-final-finance-actions.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,id,document]=[key(1),key(2),key(3)]
const origin='https://fixture.invalid'
const action='app/(app)/portals/administration/finance/page.tsx#uploadFinancialAttachment'
const payload='%PDF-1.7\nSynthetic invoice.\n%%EOF'
const sha=createHash('sha256').update(payload).digest('hex')
function fixture({commit=true,reply='lost',observed={},documentRow={id:document,status:'draft'},documentError=null,duplicateRow=null,duplicateError=null,throwOnLookup=false,abortLookup,storageReply,removeReply}={}){
 const changes=[],reads=[],objects=new Set()
 let row=null
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async(name)=>{
   if(name==='upt_current_session_context')return {data:[{id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}],error:null}
   if(name==='upt_is_admin')return {data:true,error:null}
   assert.fail('Unexpected RPC: '+name)
  },
  from(table){
   let columns,filtered=[],deadline=false,retryDisabled=false,readSignal
   const q={
    select(value){columns=value;return q},
    eq(k,v){filtered.push([k,v]);return q},
    limit:()=>q,
    retry(value){retryDisabled=value===false;return q},
    abortSignal(signal){readSignal=signal;deadline=signal instanceof AbortSignal;return q},
    async maybeSingle(){
     if(table==='admin_financial_documents')return {data:documentRow,error:documentError}
     assert.equal(table,'admin_financial_attachments')
     reads.push({columns,filtered,retryDisabled,deadline})
     if(columns==='id'||columns==='id,document_id,sha256'){
      if(abortLookup){abortLookup.abort();return new Promise(()=>{})}
      if(throwOnLookup)throw new Error('Synthetic interrupted duplicate check')
      assert.equal(readSignal?.aborted??false,false)
      return {data:duplicateRow,error:duplicateError}
     }
     return {data:row?{...row,...observed}:null,error:null}
    },
    async insert(value){
     assert.equal(table,'admin_financial_attachments');changes.push('link')
     if(commit)row={id,...value}
     assert.equal(value.sha256,sha)
     if(reply==='throw')throw new Error('Synthetic transport disconnected after insert')
     if(reply==='lost')return {error:{code:'502'}}
     if(reply==='duplicate')return {error:{code:'23505'}}
     if(reply==='empty')return {}
     return {error:null}
    }
   };return q
  },
  storage:{from(bucket){
   assert.equal(bucket,'admin-financial-attachments')
   return {async upload(path,bytes){
    assert.equal(Buffer.from(bytes).toString(),payload);objects.add(path);changes.push('upload');return storageReply?storageReply():{error:null}
   },async remove(paths){
    changes.push('remove')
    if(removeReply)return removeReply(paths)
    for(const path of paths)objects.delete(path)
    return {error:null}
   }}
  }},
 }
 return {db,reads,changes,objects}
}
async function post(f,admin=false,signal,file=new File([payload],'invoice.pdf',{type:'application/pdf'})){
 const fd=new FormData()
 fd.set('document_id',document)
 if(file!==null)fd.set('file',file)
 if(admin)fd.set('admin_finance_workspace','admin')
 const body=new FormData()
 body.set('_id',action);body.set('_args',JSON.stringify(encode([fd],body)))
 const result=await finalFinanceResponse(new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body,signal}),f.db,action)
 assert.equal(result.status,200)
 return result.json()
}
test('a committed finance attachment survives a lost acknowledgement and its exact link is recovered',async()=>{
 for(const [admin,reply] of [[false,'lost'],[true,'throw']]){
  const f=fixture({reply})
  const destination=admin?'/admin/management/finance':'/portals/administration/finance'
  assert.deepEqual(await post(f,admin),{redirect:destination})
  assert.deepEqual(f.changes,['upload','link'])
  const [path]=f.objects
  assert.ok(path.startsWith(actor+'/'))
  assert.deepEqual(f.reads[1].filtered,[['document_id',document],['sha256',sha],['storage_path',path],['uploaded_by',actor]])
  assert.equal(f.reads[1].retryDisabled,true)
  assert.equal(f.reads[1].deadline,true)
 }
})
test('unverified finance attachment reports uncertainty and never deletes possibly linked media',async()=>{
 for(const options of [{commit:false},{observed:{size_bytes:1}},{observed:{storage_path:'different'}}]){
  const f=fixture(options)
  assert.deepEqual(await post(f),{redirect:'/portals/administration/finance?attachmentUnconfirmed=1'})
  assert.deepEqual(f.changes,['upload','link'])
  assert.equal(f.objects.size,1)
 }
})
test('confirmed success needs no extra read and a definite concurrent duplicate still removes only its own new file',async()=>{
 const saved=fixture({reply:'success'})
 assert.deepEqual(await post(saved),{redirect:'/portals/administration/finance'})
 assert.equal(saved.reads.length,1)
 const duplicate=fixture({commit:false,reply:'duplicate'})
 assert.deepEqual(await post(duplicate,true),{redirect:'/admin/management/finance?duplicate=1'})
 assert.deepEqual(duplicate.changes,['upload','link','remove'])
 assert.equal(duplicate.objects.size,0)
})

test('finance upload requires the exact editable document and a bounded authoritative document read',async()=>{
 for(const admin of [false,true])for(const options of [
  {documentRow:{id:key(80),status:'draft'}},{documentRow:null},
  {documentRow:{id:document,status:'approved'}},{documentError:{code:'502'}},
 ]){
  const f=fixture(options)
  const target=admin?'/admin/management/finance':'/portals/administration/finance'
  assert.deepEqual(await post(f,admin),{redirect:target+'?error=1'})
  assert.deepEqual(f.changes,[])
  assert.equal(f.objects.size,0)
 }
})
test('an empty attachment insert response triggers one exact signed read, never unverified success',async()=>{
 for(const commit of [true,false]){
  const f=fixture({commit,reply:'empty'})
  const result=await post(f)
  assert.equal(result.redirect,'/portals/administration/finance'+(commit?'':'?attachmentUnconfirmed=1'))
  assert.deepEqual(f.changes,['upload','link'])
  assert.equal(f.reads.length,2)
  assert.equal(f.objects.size,1)
 }
})

test('finance attachment preflight requires exact document and checksum and performs no upload on uncertainty',async()=>{
 const expected={id,document_id:document,sha256:sha}
 for(const admin of [false,true])for(const [options,result] of [
  [{duplicateRow:{...expected,document_id:key(30)}},'attachmentUnconfirmed'],
  [{duplicateRow:expected},'duplicate'],
  [{duplicateRow:{...expected,sha256:'c'.repeat(64)}},'attachmentUnconfirmed'],
  [{duplicateRow:{...expected,id:null}},'attachmentUnconfirmed'],
  [{duplicateRow:[]},'attachmentUnconfirmed'],
  [{duplicateError:{code:'502'}},'attachmentUnconfirmed'],
  [{throwOnLookup:true},'attachmentUnconfirmed'],
 ]){
  const f=fixture(options),destination=admin?'/admin/management/finance':'/portals/administration/finance'
  assert.deepEqual(await post(f,admin),{redirect:destination+'?'+result+'=1'})
  assert.deepEqual(f.changes,[])
  assert.deepEqual(f.reads,[{columns:'id,document_id,sha256',filtered:[['document_id',document],['sha256',sha]],deadline:true,retryDisabled:true}])
 }
})

test('cancelling while the duplicate check hangs cannot upload an attachment',async()=>{
 const abortLookup=new AbortController(),f=fixture({abortLookup})
 assert.deepEqual(await post(f,false,abortLookup.signal),{redirect:'/portals/administration/finance?attachmentUnconfirmed=1'})
 assert.equal(f.reads.length,1)
 assert.deepEqual(f.changes,[])
})

test('finance attachment does not link, delete or retry an unconfirmed storage upload',async t=>{
 for(const mode of ['timeout','cancelled','incomplete','rejected'])await t.test(mode,async t=>{
  const started=Promise.withResolvers(),late=Promise.withResolvers(),parent=new AbortController()
  const f=fixture({storageReply:()=>{
   started.resolve()
   if(mode==='incomplete')return {}
   if(mode==='rejected')return {error:{statusCode:'403'}}
   return late.promise
  }})
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const result=post(f,true,parent.signal)
   await started.promise
   if(mode==='timeout')t.mock.timers.tick(20_000)
   if(mode==='cancelled')parent.abort()
   assert.deepEqual(await result,{redirect:'/admin/management/finance?'+(mode==='rejected'?'error=1':'attachmentUnconfirmed=1')})
   late.resolve({error:null})
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(f.changes,['upload'])
   assert.equal(f.objects.size,1)
  }finally{late.resolve();t.mock.timers.reset()}
 })
})

test('missing or ordinary unsupported invoice attachments never create a link or object',async()=>{
 for(const file of [
  null,'invoice.pdf',new File(['Fixture invoice'],'notes.txt',{type:'text/plain'}),
  new File([], 'empty.pdf',{type:'application/pdf'}),
 ]){
  const f=fixture({documentRow:{id:document,status:'review'}})
  assert.deepEqual(await post(f,false,undefined,file),{redirect:'/portals/administration/finance?error=1'})
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.changes,[])
  assert.equal(f.objects.size,0)
 }
 const fixed=fixture({reply:'success',documentRow:{id:document,status:'review'}})
 assert.deepEqual(await post(fixed),{redirect:'/portals/administration/finance'})
 assert.deepEqual(fixed.changes,['upload','link'])
})

test('temporary cleanup failure still reports the confirmed concurrent duplicate without another attach attempt',async()=>{
 let attempted
 const f=fixture({commit:false,reply:'duplicate',removeReply(paths){
  attempted=paths;throw Error('Temporary synthetic cleanup outage')
 }})
 assert.deepEqual(await post(f,true),{redirect:'/admin/management/finance?duplicate=1'})
 assert.deepEqual(f.changes,['upload','link','remove'])
 assert.equal(attempted.length,1)
 assert.deepEqual(attempted,[...f.objects])
 assert.equal(f.reads.length,1)
})
