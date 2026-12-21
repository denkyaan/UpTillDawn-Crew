import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createHash} from 'node:crypto'

const party='71000000-0000-4000-8000-000000000022'
const other='71000000-0000-4000-8000-000000000023'
const admin='/admin/management/finance'
const office='/portals/administration/finance'
const mocks={
 'server-only':'',
 'next/navigation':"export function redirect(location){throw Object.assign(Error('fixture redirect'),{location})}",
 'next/cache':"export const revalidatePath=path=>globalThis.__additionalFinanceDraftFixture?.push(path)",
 '@/lib/actions/auth':"export const getCurrentUser=async()=>globalThis.__financeAccessFixture ? globalThis.__financeAccessFixture.user : ({id:'71000000-0000-4000-8000-000000000022',approved:true,realIsAdmin:true,role:'admin',isAdmin:true})",
 '@/lib/portal-access-server':"export async function currentPortalAssignments(){if(globalThis.__financeAccessFixture)return globalThis.__financeAccessFixture.assignments();throw Error('fixture: unexpected role lookup')}",
 '@/lib/supabase/crew-server':"export const createClient=async()=>globalThis.__financeContactFixture",
}
const hooks=registerHooks({resolve(id,context,next){
 if(Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const handlers=await import('../lib/migration/generated/app___app___portals__administration__finance__page.ts')
 .finally(()=>hooks.deregister())

test('Both original Finance workspaces confirm exact contact receipts before redirecting as saved',async()=>{
 for(const operation of ['createCounterparty','updateCounterparty'])for(const [workspace,base] of [['admin',admin],['office',office]])
 for(const mode of ['ok','unknown','wrong','rejected','transport']){
  let write,selected
  const filter=[],calls=[]
  const q={
   insert:(value)=>{calls.push('insert');write=value;return q},
   update:(value)=>{calls.push('update');write=value;return q},
   eq:(key,v)=>{filter.push([key,v]);return q},
   select:(fields)=>{selected=fields;return q},
   then:(ok,bad)=>Promise.resolve().then(()=>{
    if(mode==='transport')throw Error('fixture request interrupted')
    if(mode==='unknown')return {data:null,error:null}
    if(mode==='wrong')return {data:[{id:other}],error:null}
    if(mode==='rejected')return {data:null,error:{code:'23514'}}
    return {data:[{id:write.id??party}],error:null}
   }).then(ok,bad),
  }
  globalThis.__financeContactFixture={from(table){assert.equal(table,'admin_counterparties');return q}}
  const fd=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:workspace,counterparty_id:party,name:'Fictieve leverancier',kind:'supplier'}))fd.set(key,value)
  try{
   const expected=base+(mode==='ok'?'':mode==='rejected'?'?error=1':'?contactUnconfirmed=1')
   await assert.rejects(handlers[operation](fd),{location:expected})
   const create=operation==='createCounterparty'
   assert.deepEqual(calls,create?['insert']:['update'])
   if(create)assert.match(write.id,/^[a-f0-9-]{36}$/i)
   assert.deepEqual(filter,create?[]:[['id',party]])
   assert.equal(selected,'id')
  }finally{delete globalThis.__financeContactFixture}
 }
})


test('original reminder actions require the exact saved row and stay in the selected workspace',async()=>{
 const email='fixture@example.invalid'
 const operations=[
  ['createPaymentReminder',{document_id:party,recipient_email:email,subject:'Synthetic reminder',body:'Fixture only'}],
  ['editPaymentReminderDraft',{reminder_id:other,expected_revision:'2',recipient_email:email,subject:'Synthetic reminder',body:'Fixture only'}],
  ['updatePaymentReminder',{reminder_id:other,expected_revision:'2',status:'cancelled'}],
 ]
 for(const [operation,fields] of operations)for(const [workspace,base] of [['admin',admin],['office',office]])
 for(const outcome of ['saved','unknown','wrong','rejected','transport']){
  const writes=[]
  const create=operation==='createPaymentReminder'
  globalThis.__financeContactFixture={
   auth:{getUser:async()=>({data:{user:{id:party}}})},
   from(table){
    let payload,selected
    const filters=[]
    const q={select:(name)=>{selected=name;return q},eq:(k,v)=>{filters.push([k,v]);return q},
     order:()=>q,limit:()=>q,in:()=>q,
     retry(value){assert.equal(value,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     insert:(value)=>{payload=value;return q},
     update:(value)=>{payload=value;return q},
     maybeSingle:async()=>({data:{id:party,kind:'sales_invoice',status:'issued',due_date:'2020-01-01',gross_amount:'20.00'},error:null}),
     then:(ok,bad)=>Promise.resolve().then(()=>{
      if(!payload)return {data:[],count:0,error:null}
      assert.equal(table,'admin_payment_reminders')
      assert.equal(selected,'id')
      writes.push({payload,filters})
      if(outcome==='transport')throw Error('fixture connection lost')
      if(outcome==='unknown')return {data:null,error:null}
      if(outcome==='wrong')return {data:[{id:party}],error:null}
      if(outcome==='rejected')return {data:null,error:{code:'23514'}}
      return {data:[{id:create?payload.id:other}],error:null}
     }).then(ok,bad),
    }
    return q
   },
  }
  const fd=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:workspace,...fields}))fd.set(key,value)
  try{
   const expected=base+(outcome==='saved'?'':outcome==='rejected'?'?error=1':'?reminderUnconfirmed=1')
   await assert.rejects(handlers[operation](fd),{location:expected})
   assert.equal(writes.length,1)
   if(create)assert.equal(writes[0].payload.status,'draft')
   else assert.deepEqual(writes[0].filters,[['id',other],['status','draft'],['revision',2]])
  }finally{delete globalThis.__financeContactFixture}
 }
})


test('the original draft action validates source identities, terms and the saved record',async()=>{
 const forms=[
  [{kind:'credit_note',original_invoice_id:other},{}],
  [{kind:'sales_invoice',event_id:other,counterparty_id:other,issue_date:'2028-02-28'},{due_date:'2028-03-29'}],
  [{kind:'purchase_invoice',counterparty_id:other},{counterparty_id:other,due_date:null}],
  [{kind:'sales_invoice',counterparty_id:other,issue_date:'2028-02-28',due_date:'2028-03-01'},{due_date:'2028-03-01'}],
  [{kind:'quote',counterparty_id:other,issue_date:'2028-02-28'},{due_date:null}],
  [{kind:'quote'},{kind:'quote'}],
  [{kind:'expense'},{kind:'expense'}],
 ]
 for(const [workspace,base] of [['admin',admin],['office',office]])for(const [fields,expectedFields] of forms)
 for(const outcome of ['saved','noReceipt','wrongReceipt','badSource','preflightUnavailable','knownRejection']){
  if(['badSource','preflightUnavailable'].includes(outcome)&&!fields.original_invoice_id&&!fields.event_id&&!fields.counterparty_id)continue
  const inserts=[]
  globalThis.__financeContactFixture={from(table){
   let id,data
   const response=()=>({data:table==='events'?{id}:
    table==='admin_counterparties'?{id,kind:'both',payment_terms_days:30}:
    {id,kind:'sales_invoice',status:'issued',currency:'EUR'},error:outcome==='preflightUnavailable'?{code:'fixture_read_unavailable'}:null})
   const q={select:()=>q,eq:(_key,value)=>{id=outcome==='badSource'?party:value;return q},
    retry(value){assert.equal(value,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    maybeSingle:async()=>response(),
    insert:(row)=>{assert.equal(table,'admin_financial_documents');inserts.push(row);data=row;return q},
    then:(ok,bad)=>Promise.resolve({
     error:outcome==='knownRejection'?{code:'23514'}:null,
     data:outcome==='saved'?[{id:data.id}]:outcome==='wrongReceipt'?[{id:party}]:null,
    }).then(ok,bad),
   }
   return q
  }}
  const fd=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:workspace,net_amount:'10.00',tax_amount:'0',...fields}))fd.set(key,value)
  try {
   const expected=base+(outcome==='saved'?'':['noReceipt','wrongReceipt','preflightUnavailable'].includes(outcome)?'?draftUnconfirmed=1':'?error=1')
   await assert.rejects(handlers.createDraft(fd),{location:expected})
   assert.equal(inserts.length,['badSource','preflightUnavailable'].includes(outcome)?0:1)
   if(inserts.length)for(const [k,v] of Object.entries(expectedFields))assert.equal(inserts[0][k],v)
  } finally {delete globalThis.__financeContactFixture}
 }
})


test('original invoice editing uses the exact draft and exact one-write receipt in both workspaces',async()=>{
 const basics={description:'Fixture line',quantity:'2',unit_price:'5.00',vat_rate:'21'}
 const modes=[
  ['addInvoiceLine',basics,'admin_financial_lines'],
  ['updateInvoiceLine',{...basics,line_id:other},'admin_financial_lines'],
  ['removeInvoiceLine',{line_id:other},'admin_financial_lines'],
  ['updateDraftCounterparty',{counterparty_id:other,use_payment_terms:'on'},'admin_financial_documents'],
  ['updateDraftNotes',{notes:'Fixture notes'},'admin_financial_documents'],
  ['updateDraftDocumentNumber',{document_number:'TEST001'},'admin_financial_documents'],
  ['updateInvoiceDates',{issue_date:'2028-02-28',use_payment_terms:'on'},'admin_financial_documents'],
 ]
 for(const [workspace,base] of [['admin',admin],['office',office]])for(const [action,form,expectedTable] of modes)
 for(const outcome of ['saved','unknown','wrong','rejected','transport']){
  let writes=0
  globalThis.__financeContactFixture={from(table){
   let id,data,actionKind
   const response=()=>({data:table==='admin_counterparties'?{id,kind:'both',payment_terms_days:30}:
    {id,kind:'sales_invoice',status:'draft',issue_date:'2028-02-28',counterparty_id:other},error:null})
   const q={select:()=>q,eq:(key,v)=>{if(key==='id')id=v;return q},
    retry:enabled=>{assert.equal(enabled,false);return q},
    abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);return q},
    single:async()=>response(),maybeSingle:async()=>response(),
    insert:(row)=>{data=row;actionKind='insert';return q},
    update:(row)=>{data=row;actionKind='update';return q},
    delete:()=>{actionKind='delete';return q},
    then:(ok,bad)=>Promise.resolve().then(()=>{
     assert.equal(table,expectedTable)
     assert.ok(actionKind)
     writes++
     if(outcome==='transport')throw Error('Fixture interrupted')
     return {data:outcome==='saved'?[{id:data?.id??id}]:outcome==='wrong'?[{id:'wrong-fixture-row'}]:null,
      error:outcome==='rejected'?{code:'23514'}:null}
    }).then(ok,bad),
   }
   return q
  }}
  const fd=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:workspace,document_id:party,...form}))fd.set(key,value)
  try {
   const expected=base+(outcome==='saved'?'':outcome==='rejected'?'?error=1':'?draftUnconfirmed=1')
   await assert.rejects(handlers[action](fd),{location:expected})
   assert.equal(writes,1)
  } finally {delete globalThis.__financeContactFixture}
 }
})

for(const [code,status] of [[null,'?paymentUnconfirmed=1'],['23514','?error=1']])test('original ledger does not replay a payment without a matching receipt after '+(code??'a lost confirmation'),async()=>{
 const writes=[],reads=[]
 globalThis.__financeContactFixture={from(table){
  let fields,lookup,inserted=false,countRequested=false,retryEnabled
  const q={
   select(columns,options){fields=columns;countRequested=options?.count==='exact';return q},
   eq(key,id){if(key==='id')lookup=id;return q},
   in(){return q},limit(){return q},retry(value){assert.equal(value,false);retryEnabled=value;return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
   insert(payload){inserted=true;writes.push(payload);return q},
   maybeSingle:async()=>{
    reads.push([table,lookup])
    if(table==='admin_financial_documents')return {data:{id:party,kind:'sales_invoice',status:'issued',gross_amount:'20.00'},error:null}
    assert.equal(retryEnabled,false,'exact receipt reads must not retry in the transport')
    return {data:null,error:null}
   },
   then(resolve,reject){
    if(inserted)assert.equal(retryEnabled,false)
    const value=inserted?{data:null,error:code===null?null:{code}}:countRequested?{data:[],count:0,error:null}:null
    assert.ok(fields||inserted)
    return Promise.resolve(value).then(resolve,reject)
   },
  }
  return q
 }}
 const fd=new FormData()
 for(const [key,value] of Object.entries({admin_finance_workspace:'office',document_id:party,payment_id:other,amount:'12.00',paid_on:'2026-12-01'}))fd.set(key,value)
 try{
  await assert.rejects(handlers.recordFinancialPayment(fd),{location:office+status})
  assert.equal(writes.length,1,'never replay a write without knowing what happened')
  assert.deepEqual(reads.filter(row=>row[0]==='admin_financial_payments'),[
   ['admin_financial_payments',other],['admin_financial_payments',other],
  ])
 }finally{delete globalThis.__financeContactFixture}
})

test('original Finance does not round invalid payment amounts into ledger entries',async()=>{
 globalThis.__financeContactFixture={from:()=>assert.fail('Invalid amount must not read or write the ledger')}
 try{
  for(const [workspace,path] of [['admin',admin],['office',office]])for(const amount of ['3.015','0.001','3e1','3,15','0.00','999999999.01']){
   const fields=new FormData()
   for(const [key,value] of Object.entries({admin_finance_workspace:workspace,document_id:party,payment_id:other,amount,paid_on:'2026-12-01'}))fields.set(key,value)
   await assert.rejects(handlers.recordFinancialPayment(fields),{location:path+'?error=1'})
  }
 }finally{delete globalThis.__financeContactFixture}
})

test('original status updates require the selected document and the new status, with one guarded write',async()=>{
 for(const [workspace,base] of [['admin',admin],['office',office]])for(const mode of ['ok','otherDocument','readError','stale','wrongReceipt','wrongStatus','unknown','rejected']){
  const writes=[],reads=[]
  const q=(write)=>{const eq=[]
   const chain={
    eq(key,value){eq.push([key,value]);return chain},
    select(fields){assert.equal(fields,'id,status');return chain},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return chain},
    retry(value){assert.equal(value,false);return chain},
    async maybeSingle(){
     reads.push(eq)
     if(mode==='readError')return {data:null,error:{message:'unavailable'}}
     return {data:{id:mode==='otherDocument'?other:party,status:mode==='stale'?'issued':'draft'},error:null}
    },
    then(resolve,reject){
     writes.push([write,eq])
     const data=mode==='unknown'?null:[{id:mode==='wrongReceipt'?other:party,status:mode==='wrongStatus'?'draft':'review'}]
     return Promise.resolve({data,error:mode==='rejected'?{code:'23514'}:null}).then(resolve,reject)
    }
   };return chain
  }
  globalThis.__financeContactFixture={auth:{getUser:async()=>({data:{user:{id:other}}})},from(table){
   assert.equal(table,'admin_financial_documents')
   return {select:fields=>q().select(fields),update:patch=>q(patch)}
  }}
  const fd=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:workspace,document_id:party,status:'review'}))fd.set(key,value)
  const suffix={ok:'',otherDocument:'?error=1',readError:'?error=1',stale:'?conflict=1',wrongReceipt:'?draftUnconfirmed=1',wrongStatus:'?draftUnconfirmed=1',unknown:'?draftUnconfirmed=1',rejected:'?error=1'}[mode]
  await assert.rejects(handlers.updateFinancialStatus(fd),{location:base+suffix})
  assert.deepEqual(reads,[[['id',party]]])
  assert.deepEqual(writes,['otherDocument','readError','stale'].includes(mode)?[]:[[{status:'review'},[['id',party],['status','draft']]]])
 }
 delete globalThis.__financeContactFixture
})

test('original Finance attachment reads the exact editable document and keeps ambiguous files intact',async()=>{
 const content='%PDF-1.7\nSynthetic finance attachment.\n%%EOF'
 const sha=createHash('sha256').update(content).digest('hex')
 for(const [workspace,base] of [['admin',admin],['office',office]])
 for(const mode of ['saved','wrong-target','read-error','not-editable','no-file','missing-document','not-an-attachment','upload-refused','unknown','recovered','duplicate','cleanup-refused','existing','foreign-duplicate','wrong-checksum','duplicate-lookup-failed']){
  const changes=[],reads=[]
  let metadata,current
  globalThis.__financeContactFixture={
   auth:{getUser:async()=>({data:{user:{id:other}},error:null})},
   from(table){
    let columns,filters=[],bounded=false,unretried=false
    const q={select(value){columns=value;return q},eq(k,v){filters.push([k,v]);return q},limit:()=>q,
     retry(value){unretried=value===false;return q},abortSignal(signal){bounded=signal instanceof AbortSignal;return q},
     async maybeSingle(){
      reads.push({columns,filters,bounded,unretried})
      if(table==='admin_financial_documents')return {data:{id:mode==='wrong-target'?other:party,
       status:mode==='not-editable'?'approved':'draft'},error:mode==='read-error'?{code:'502'}:null}
      assert.equal(table,'admin_financial_attachments')
      if(columns==='id'||columns==='id,document_id,sha256'){
       const existing={id:other,document_id:mode==='foreign-duplicate'?other:party,sha256:mode==='wrong-checksum'?'c'.repeat(64):sha}
       return {data:['existing','foreign-duplicate','wrong-checksum'].includes(mode)?existing:null,
        error:mode==='duplicate-lookup-failed'?{code:'502'}:null}
      }
      return {data:mode==='recovered'?{id:other,...metadata}:null,error:null}
     },
     async insert(row){
      assert.equal(table,'admin_financial_attachments')
      metadata=row;changes.push('link')
      if(mode==='duplicate'||mode==='cleanup-refused')return {error:{code:'23505'}}
      if(mode==='unknown'||mode==='recovered')return {}
      return {error:null}
     },
    }
    return q
   },
   storage:{from(bucket){
    assert.equal(bucket,'admin-financial-attachments')
    return {async upload(path,bytes,options){
     assert.ok(path.startsWith(other+'/'))
     assert.equal(Buffer.from(bytes).toString(),content)
     assert.equal(options.upsert,false)
     current=path;changes.push('upload');return {error:mode==='upload-refused'?{code:'fixture_storage_refusal'}:null}
    },async remove(paths){assert.deepEqual(paths,[current]);changes.push('remove');if(mode==='cleanup-refused')throw Error('Fixture object removal failed');return {error:null}}}
   }},
  }
  const fd=new FormData()
  fd.set('admin_finance_workspace',workspace)
  if(mode!=='missing-document')fd.set('document_id',party)
  if(mode!=='no-file')fd.set('file',mode==='not-an-attachment'
   ?new File(['Fixture scheduling note'],'fixture.txt',{type:'text/plain'})
   :new File([content],'synthetic.pdf',{type:'application/pdf'}))
  try{
   const raced=['duplicate','cleanup-refused'].includes(mode)
   const linked=['saved','unknown','recovered'].includes(mode)||raced
   const suffix=['unknown','foreign-duplicate','wrong-checksum','duplicate-lookup-failed'].includes(mode)?'?attachmentUnconfirmed=1':
    mode==='existing'||raced?'?duplicate=1':linked?'':'?error=1'
   await assert.rejects(handlers.uploadFinancialAttachment(fd),{location:base+suffix})
   assert.deepEqual(changes,linked?['upload','link',...(raced?['remove']:[])]:mode==='upload-refused'?['upload']:[])
   if(!['no-file','missing-document'].includes(mode))assert.deepEqual(reads[0],{columns:'id,status',filters:[['id',party]],bounded:true,unretried:true})
   if(reads.length>1)assert.deepEqual(reads[1],{columns:'id,document_id,sha256',
    filters:[['document_id',party],['sha256',sha]],bounded:true,unretried:true})
   if(mode==='unknown'||mode==='recovered'){
    assert.equal(reads.length,3)
    assert.deepEqual(reads[2].filters,[['document_id',party],['sha256',metadata.sha256],
     ['storage_path',metadata.storage_path],['uploaded_by',other]])
   }
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('original signed finance form only reconfirms the identical saved draft',async()=>{
 const attempt='34faaede-e4db-48ad-95df-5f6319657d72'
 for(const workspace of ['admin','office']){
  let row,commits=0,submissions=0,reads=0,hideRead=true
  globalThis.__financeContactFixture={from(table){
   assert.equal(table,'admin_financial_documents')
   let values
   const filters=[]
   const q={insert(payload){values=payload;return q},select(){return q},
    eq(key,value){filters.push([key,value]);return q},
    retry(value){assert.equal(value,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    maybeSingle:async()=>{
     reads++
     assert.deepEqual(filters,[['id',attempt],['created_by',party]])
     return {data:hideRead?null:row,error:null}
    },
    then(ok,bad){
     submissions++
     assert.equal(values.id,attempt)
     if(!row){
      row={...values,created_by:party}
      commits++
      return Promise.resolve({data:null,error:null}).then(ok,bad)
     }
     return Promise.resolve({data:null,error:{code:'23505'}}).then(ok,bad)
    },
   }
   return q
  }}
  const form=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:workspace,finance_draft_attempt:attempt,notes:'Fixture text',kind:'quote',net_amount:'10',tax_amount:'2'}))form.set(key,value)
  try{
   assert.equal(await handlers.createDraft(form),'unconfirmed')
   hideRead=false
   assert.equal(await handlers.createDraft(form),'saved')
   form.set('notes','Different fixture')
   assert.equal(await handlers.createDraft(form),'unconfirmed')
   form.set('finance_draft_attempt','invalid')
   assert.equal(await handlers.createDraft(form),'rejected')
   assert.deepEqual({commits,submissions,reads},{commits:1,submissions:3,reads:3})
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('Original waits at most six seconds for each reminder approval lookup without writing or replaying',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 for(const blocked of ['admin_payment_reminders','admin_financial_documents']){
  let entered,detached
  const started=new Promise(resolve=>{entered=resolve})
  const reads=[]
  globalThis.__financeContactFixture={
   auth:{getUser:()=>assert.fail('Unconfirmed approval must not reach the writer')},
   from(table){
    const q={select:()=>q,eq:()=>q,
     retry(active){assert.equal(active,false);return q},
     abortSignal(signal){if(table===blocked)detached=signal;return q},
     maybeSingle(){
      reads.push(table)
      if(table===blocked){entered();return new Promise(()=>{})}
      return Promise.resolve({data:{document_id:party},error:null})
     },
     update:()=>assert.fail('Unconfirmed approval must not mutate')
    }
    return q
   }
  }
  const form=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:'admin',reminder_id:other,expected_revision:'2',status:'approved'}))form.set(key,value)
  try{
   const promise=assert.rejects(handlers.updatePaymentReminder(form),{location:admin+'?error=1'})
   await started
   t.mock.timers.tick(6000)
   await promise
   assert.equal(detached.aborted,true)
   assert.deepEqual(reads,blocked==='admin_payment_reminders'?[blocked]:['admin_payment_reminders',blocked])
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('Original approval distinguishes an unavailable draft, a replaced draft and an eligible overdue invoice',async()=>{
 for(const [mode,target] of [['no-draft','?conflict=1'],['wrong-kind','?error=1'],['settled','?error=1'],['eligible','']]){
  const writes=[]
  globalThis.__financeContactFixture={
   auth:{getUser:async()=>({data:{user:{id:party}}})},
   from(table){
    let select,payload
    const filters=[]
    const q={select(fields){select=fields;return q},eq(k,v){filters.push([k,v]);return q},
     in:()=>q,limit:()=>q,retry(active){assert.equal(active,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     update(value){payload=value;return q},
     async maybeSingle(){
      if(table==='admin_payment_reminders')return {data:mode==='no-draft'?null:{document_id:party},error:null}
      return {data:{id:party,kind:mode==='wrong-kind'?'purchase_invoice':'sales_invoice',status:'issued',due_date:'2020-03-29',gross_amount:'20.00'},error:null}
     },
     then(ok,bad){
      if(payload){
       assert.equal(select,'id')
       writes.push([payload,filters])
       return Promise.resolve({data:[{id:other}],error:null}).then(ok,bad)
      }
      const data=table==='admin_financial_payments'&&mode==='settled'?[{amount:'20.00'}]:[]
      return Promise.resolve({data,count:data.length,error:null}).then(ok,bad)
     }
    }
    return q
   }
  }
  const form=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:'admin',reminder_id:other,expected_revision:'2',status:'approved'}))form.set(key,value)
  try{
   await assert.rejects(handlers.updatePaymentReminder(form),{location:admin+target})
   assert.equal(writes.length,mode==='eligible'?1:0)
   if(writes.length){
    const [[payload,filters]]=writes
    assert.deepEqual(filters,[['id',other],['status','draft'],['revision',2]])
    assert.equal(payload.approved_by,party)
    assert.equal(payload.status,'approved')
   }
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('Original Finance separates signed Administration review from Admin decisions and assignment outage',async()=>{
 const accepted={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
 for(const [mode,workspace,status,target] of [
  ['signed-out','office','review','/login'],
  ['blocked','office','review','/portals'],
  ['assigned','admin','review','/unauthorized'],
  ['unavailable','office','review',null],
  ['revoked','office','review','/portals'],
  ['assigned','office','approved',office+'?error=1'],
  ['assigned','office','review',office],
 ]){
  const record=mode==='revoked'?{...accepted,revoked_at:'2026-03-03T00:00:00Z'}:accepted
  const attempts=[],writes=[]
  globalThis.__financeAccessFixture={
   user:mode==='signed-out'?null:{id:party,approved:true,account_blocked:mode==='blocked',
    role:'staff',isAdmin:false,realIsAdmin:false,isOwner:false},
   async assignments(){attempts.push('assignments');return mode==='unavailable'?{data:null,error:{code:'FETCH_ERROR'}}:{data:[record],error:null}}
  }
  globalThis.__financeContactFixture={
   auth:{getUser:async()=>({data:{user:{id:party}}})},
   from(table){
    assert.equal(mode==='assigned'&&workspace==='office'&&status==='review',true,'No document before authorization')
    assert.equal(table,'admin_financial_documents')
    const q={select:()=>q,eq:()=>q,abortSignal:()=>q,retry(value){assert.equal(value,false);return q},
     async maybeSingle(){return {data:{id:party,status:'draft'},error:null}},
     update(payload){writes.push(payload);return q},
     then(resolve,reject){return Promise.resolve({data:[{id:party,status:'review'}],error:null}).then(resolve,reject)}
    }
    return q
   },
  }
  const fd=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:workspace,document_id:party,status}))fd.set(key,value)
  try{
   await assert.rejects(handlers.updateFinancialStatus(fd),target===null?{message:'Administration access temporarily unavailable'}:{location:target})
   assert.equal(attempts.length,['assigned','revoked','unavailable'].includes(mode)&&workspace==='office'?1:0)
   assert.deepEqual(writes,target===office?[{status:'review'}]:[])
  }finally{
   delete globalThis.__financeContactFixture
   delete globalThis.__financeAccessFixture
  }
 }
})

test('Original ledger distinguishes exact prior receipts, unavailable balance and contradictory retries',async()=>{
 const paidOn='2026-12-01'
 const stored={id:other,document_id:party,amount:'12.00',paid_on:paidOn,bank_reference:null}
 for(const [mode,expected] of [
  ['existing',''],['different','?error=1'],['firstUnavailable','?paymentUnconfirmed=1'],
  ['unavailable','?paymentUnconfirmed=1'],['unavailableButSaved',''],['overBalance','?error=1'],
  ['overBalanceButSaved',''],['malformedAmount','?error=1'],['invalidCalendarDate','?error=1'],
 ]){
  let receipts=0
  const calls=[]
  globalThis.__financeContactFixture={from(table){
   let fields=''
   const q={select(value){fields=value;return q},eq:()=>q,in:()=>q,limit:()=>q,
    retry(on){assert.equal(on,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    async maybeSingle(){
     if(table==='admin_financial_documents'){
      calls.push('balance')
      return {data:{id:party,kind:'sales_invoice',status:'issued',gross_amount:
       mode.startsWith('unavailable')?'not-a-number':'10.00'},error:null}
     }
     receipts++
     if(mode==='firstUnavailable')return {data:null,error:{code:'FETCH_ERROR'}}
     if(mode==='existing'||receipts===2&&mode.endsWith('ButSaved'))return {data:stored,error:null}
     if(mode==='different')return {data:{...stored,amount:'12.01'},error:null}
     return {data:null,error:null}
    },
    insert:()=>assert.fail('A replay or unverified balance may never insert a payment'),
    then(resolve,reject){
     assert.ok(['amount','gross_amount'].includes(fields))
     return Promise.resolve({data:[],count:0,error:null}).then(resolve,reject)
    }
   };return q
  }}
  const fd=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:'office',document_id:party,payment_id:other,
   amount:mode==='malformedAmount'?'12.001':'12.00',paid_on:mode==='invalidCalendarDate'?'2026-02-30':paidOn}))fd.set(key,value)
  try{
   await assert.rejects(handlers.recordFinancialPayment(fd),{location:office+expected})
   const noReads=['malformedAmount','invalidCalendarDate'].includes(mode)
   const early=['existing','different','firstUnavailable'].includes(mode)
   assert.equal(receipts,noReads?0:early?1:2)
   assert.equal(calls.length,noReads||early?0:1)
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('Original invoice approval and paid status require a current signed decision and exact settlement',async()=>{
 for(const [mode,prior,status,suffix] of [
  ['approved','review','approved',''],
  ['sessionMissing','review','approved','?error=1'],
  ['paid','issued','paid',''],
  ['short','issued','paid','?error=1'],
  ['overpaid','issued','paid','?error=1'],
  ['missingCount','issued','paid','?error=1'],
  ['unrelatedInvoice','issued','paid','?error=1'],
 ]){
  const writes=[],counts=[]
  globalThis.__financeContactFixture={
   auth:{getUser:async()=>({data:{user:mode==='sessionMissing'?null:{id:party}}})},
   from(table){
    let select,patch
    const filters=[]
    const q={select(value){select=value;return q},eq(k,v){filters.push([k,v]);return q},
     limit:()=>q,in:()=>q,retry(active){assert.equal(active,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     update(value){patch=value;return q},
     async maybeSingle(){return {data:{id:select.includes('gross_amount')&&mode==='unrelatedInvoice'?other:party,
      status:prior,kind:'sales_invoice',gross_amount:'20.00'},error:null}},
     then(resolve,reject){
      if(patch){
       writes.push([patch,filters])
       return Promise.resolve({data:[{id:party,status}],error:null}).then(resolve,reject)
      }
      counts.push(table)
      const data=table==='admin_financial_payments'?[{amount:mode==='short'?'14.99':mode==='overpaid'?'15.01':'15.00'}]:[{gross_amount:'5.00'}]
      return Promise.resolve({data,count:mode==='missingCount'?null:1,error:null}).then(resolve,reject)
     }
    };return q
   }
  }
  const fd=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:'office',document_id:party,status}))fd.set(key,value)
  try{
   await assert.rejects(handlers.updateFinancialStatus(fd),{location:office+suffix})
   assert.equal(counts.length,status==='paid'?2:0)
   assert.equal(writes.length,suffix?0:1)
   if(writes.length){
    const [[payload,filters]]=writes
    assert.deepEqual(filters,[['id',party],['status',prior]])
    if(status==='approved'){
     assert.equal(payload.approved_by,party)
     assert.equal(new Date(payload.approved_at).toISOString(),payload.approved_at)
    }else assert.deepEqual(payload,{status:'paid'})
   }
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('Original finance independently bounds renewed identity and uploaded-file acknowledgement',async t=>{
 for(const phase of ['session','upload'])await t.test(phase,async t=>{
  const started=Promise.withResolvers(),late=Promise.withResolvers(),calls=[]
  const q={select:()=>q,eq:()=>q,retry:()=>q,abortSignal:()=>q}
  globalThis.__financeContactFixture={
   auth:{getUser:async()=>{
    calls.push('session')
    if(phase==='session'){started.resolve();return late.promise}
    return {data:{user:{id:other}},error:null}
   }},
   from(table){
    calls.push(table)
    return {...q,select:()=>q}
   },
   storage:{from(){return {upload:async()=>{calls.push('upload');started.resolve();return late.promise},
    remove:async()=>{calls.push('remove')}}}},
  }
  q.maybeSingle=async()=>calls.at(-1)==='admin_financial_documents'?{data:{id:party,status:'draft'},error:null}:{data:null,error:null}
  const fd=new FormData()
  fd.set('document_id',party)
  fd.set('file',new File(['%PDF-1.7\nSynthetic finance attachment.\n%%EOF'],'fixture.pdf',{type:'application/pdf'}))
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const result=handlers.uploadFinancialAttachment(fd)
   await started.promise
   t.mock.timers.tick(phase==='session'?3500:20_000)
   await assert.rejects(result,{location:office+(phase==='session'?'?error=1':'?attachmentUnconfirmed=1')})
   late.resolve(phase==='session'?{data:{user:{id:other}},error:null}:{error:null})
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(calls,phase==='session'?['admin_financial_documents','session']:
    ['admin_financial_documents','session','admin_financial_attachments','upload'])
  }finally{delete globalThis.__financeContactFixture;late.resolve();t.mock.timers.reset()}
 })
})

test('finance keeps invalid and unreadable attachments in their own workspace with no upload or link',async t=>{
 const bytes='%PDF-1.7\nSynthetic finance attachment.\n%%EOF'
 for(const [workspace,base] of [['admin',admin],['office',office]])for(const variant of ['bad-header','file-became-unreadable']){
  const seen=[]
  const file=variant==='bad-header'
   ?new File(['This is not a PDF.'],'fixture.pdf',{type:'application/pdf'})
   :new File([bytes],'fixture.pdf',{type:'application/pdf'})
  if(variant==='file-became-unreadable')t.mock.method(file,'arrayBuffer',async()=>{seen.push('read-bytes');throw Error('Local file is no longer available')})
  const fd=new FormData()
  fd.set('admin_finance_workspace',workspace)
  fd.set('document_id',party)
  fd.set('file',file)
  const client={auth:{getUser:async()=>{seen.push('session');return {data:{user:{id:other}},error:null}}},
   from(table){
    seen.push(table)
    assert.equal(table,'admin_financial_documents')
    const q={select:()=>q,eq:(key,id)=>{assert.deepEqual([key,id],['id',party]);return q},
     retry(value){assert.equal(value,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     maybeSingle:async()=>({data:{id:party,status:'draft'},error:null})}
    return q
   },
   get storage(){seen.push('storage');assert.fail('Unusable bytes must not reach storage')},
  }
  globalThis.__financeContactFixture=client
  try{
   await assert.rejects(handlers.uploadFinancialAttachment(fd),{location:base+'?error=1'})
   assert.deepEqual(seen,variant==='bad-header'?['admin_financial_documents']:['admin_financial_documents','session','read-bytes'])
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('original Finance uses decimal-only integer payment terms and never writes an ambiguous value',async()=>{
 for(const operation of ['createCounterparty','updateCounterparty'])for(const [raw,expected] of [
  ['  ',null],['0',0],['30',30],['365',365],['366',undefined],
  ['1e2',undefined],['0x10',undefined],['1.0',undefined],['+30',undefined],
  ['-1',undefined], [new File(['30'],'term.txt'),undefined], [['30','60'],undefined],
 ]){
  const writes=[]
  const q={insert(value){writes.push(value);return q},update(value){writes.push(value);return q},
   eq(){return q},select(){return q},
   then(resolve,reject){return Promise.resolve({data:[{id:writes[0].id??party}],error:null}).then(resolve,reject)},
  }
  globalThis.__financeContactFixture={from(table){assert.equal(table,'admin_counterparties');return q}}
  try{
   const fd=new FormData()
   for(const [name,value] of Object.entries({admin_finance_workspace:'office',counterparty_id:party,name:'Fictieve leverancier',kind:'supplier'}))
    fd.set(name,value)
   for(const value of Array.isArray(raw)?raw:[raw])fd.append('payment_terms_days',value)
   await assert.rejects(handlers[operation](fd),{location:office+(expected===undefined?'?error=1':'')})
   assert.deepEqual(writes.map(row=>row.payment_terms_days),expected===undefined?[]:[expected])
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('original invoice actions do not write year zero or a due date outside the invoice calendar',async()=>{
 for(const operation of ['createDraft','updateInvoiceDates','updateDraftCounterparty'])
 for(const [issue,terms,due] of [
  ['0000-01-01',0,null],['2029-02-29',10,null],['9999-12-31',1,null],
  ['9999-12-31',0,'9999-12-31'],['2028-02-28',2,'2028-03-01'],
 ]){
  const writes=[]
  globalThis.__financeContactFixture={from(table){
   let payload
   const q={eq:()=>q,select:()=>q,retry:()=>q,abortSignal:()=>q,
    update(value){payload=value;return q},insert(value){payload=value;return q},
    async maybeSingle(){return {data:table==='admin_counterparties'
     ?{id:party,kind:'customer',payment_terms_days:terms}
     :{id:other,status:'draft',kind:'sales_invoice',counterparty_id:party,issue_date:issue},error:null}},
    then(ok,bad){writes.push(payload);return Promise.resolve({data:[{id:payload.id??other}],error:null}).then(ok,bad)},
   }
   return q
  }}
  const fd=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:'admin',kind:'sales_invoice',
   document_id:other,counterparty_id:party,net_amount:'10',tax_amount:'0',issue_date:issue,use_payment_terms:'on'}))fd.set(key,value)
  try{
   await assert.rejects(handlers[operation](fd),{location:admin+(due===null?'?error=1':'')})
   assert.deepEqual(writes.map(item=>item.due_date),due===null?[]:[due],operation+' '+issue+' + '+terms)
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('Original invoice date and contact preflights stop at the request deadline',async t=>{
 for(const action of ['updateInvoiceDates','updateDraftCounterparty'])
 for(const blocked of ['admin_financial_documents','admin_counterparties'])await t.test(action+' / '+blocked,async t=>{
  const started=Promise.withResolvers(),late=Promise.withResolvers(),writes=[]
  let requestSignal
  globalThis.__financeContactFixture={from(table){
   const data=table==='admin_counterparties'
    ?{id:party,kind:'customer',payment_terms_days:30}
    :{id:other,status:'draft',kind:'sales_invoice',counterparty_id:party,issue_date:'2028-02-28'}
   let retryMode
   const q={eq:()=>q,select:()=>q,
    retry(enabled){retryMode=enabled;return q},
    abortSignal(signal){if(table===blocked)requestSignal=signal;return q},
    async maybeSingle(){
     if(table!==blocked)return {data,error:null}
     started.resolve(retryMode)
     return late.promise
    },
    update(value){writes.push(value);return q},
    then(resolve,reject){return Promise.resolve({data:[{id:other}],error:null}).then(resolve,reject)}
   }
   return q
  }}
  const fd=new FormData()
  for(const [name,value] of Object.entries({admin_finance_workspace:'office',document_id:other,counterparty_id:party,
   issue_date:'2028-02-28',use_payment_terms:'on'}))fd.set(name,value)
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const saving=handlers[action](fd)
   assert.equal(await started.promise,false)
   t.mock.timers.tick(6000)
   await assert.rejects(saving,{location:office+'?draftUnconfirmed=1'})
   assert.equal(requestSignal?.aborted,true)
   late.resolve({data:{id:party,kind:'customer',payment_terms_days:30},error:null})
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(writes,[])
  }finally{delete globalThis.__financeContactFixture;late.resolve();t.mock.timers.reset()}
 })
})

test('Original invoice preflights keep read failures in the current workspace and do not write',async()=>{
 for(const action of ['updateInvoiceDates','updateDraftCounterparty'])
 for(const blocked of ['admin_financial_documents','admin_counterparties']){
  const reads=[]
  globalThis.__financeContactFixture={from(table){
   const q={eq:()=>q,select:()=>q,retry:()=>q,abortSignal:()=>q,update:()=>assert.fail('preflight failed'),
    async maybeSingle(){
     reads.push(table)
     if(table===blocked)return {data:null,error:{code:'fixture_connection_lost'}}
     return {data:{id:other,status:'draft',kind:'sales_invoice',counterparty_id:party,issue_date:'2028-02-28'},error:null}
    }}
   return q
  }}
  const fd=new FormData()
  for(const [name,value] of Object.entries({admin_finance_workspace:'admin',document_id:other,counterparty_id:party,
   issue_date:'2028-02-28',use_payment_terms:'on'}))fd.set(name,value)
  try{
   await assert.rejects(handlers[action](fd),{location:admin+'?draftUnconfirmed=1'})
   assert.deepEqual(reads,blocked==='admin_financial_documents'?[blocked]:['admin_financial_documents',blocked])
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('original invoice-line actions never begin a late mutation after the draft lookup expires',async t=>{
 for(const [operation,fields] of [
  ['addInvoiceLine',{description:'Fixture',quantity:'1',unit_price:'10',vat_rate:'0'}],
  ['updateInvoiceLine',{line_id:other,description:'Fixture',quantity:'1',unit_price:'10',vat_rate:'0'}],
  ['removeInvoiceLine',{line_id:other}],
 ]) await t.test(operation,async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers(),reads=[]
  let signal,retries,readsStarted=0
  const form=new FormData()
  for(const [key,value] of Object.entries({document_id:party,...fields}))form.set(key,value)
  globalThis.__financeContactFixture={from(table){
   reads.push(table)
   assert.equal(table,'admin_financial_documents')
   const read={retry(value){retries=value;return this},abortSignal(value){signal=value;return this},
    then(resolve,reject){readsStarted++;started.resolve();return release.promise.then(()=>({data:{id:party,status:'draft'},error:null})).then(resolve,reject)}}
   const q={select:()=>q,eq:()=>q,single:()=>read,maybeSingle:()=>read}
   return q
  }}
  t.after(()=>delete globalThis.__financeContactFixture)
  t.mock.timers.enable({apis:['setTimeout']})
  const saving=handlers[operation](form)
  await Promise.race([started.promise,saving.then(()=>assert.fail('expected a draft lookup'))])
  try{
   assert.equal(retries,false)
   assert.ok(signal instanceof AbortSignal)
   t.mock.timers.tick(3500)
   await assert.rejects(saving,{location:office+'?error=1'})
   assert.equal(signal.aborted,true)
  }finally{release.resolve();await saving.catch(()=>{});t.mock.timers.reset()}
  assert.equal(readsStarted,1)
  assert.deepEqual(reads,['admin_financial_documents'])
 })
})

test('original Finance aborts timed-out contact saves and does not replay the write',async t=>{
 for(const operation of ['createCounterparty','updateCounterparty'])await t.test(operation,async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers(),writes=[]
  let signal,retries,id,attempts=0
  const form=new FormData()
  for(const [key,value] of Object.entries({counterparty_id:party,name:'Fixture',kind:'supplier'}))form.set(key,value)
  globalThis.__financeContactFixture={from(table){
   assert.equal(table,'admin_counterparties')
   const q={
    insert(payload){writes.push('insert');id=payload.id;return q},
    update(){writes.push('update');id=party;return q},
    eq:()=>q,select:()=>q,
    retry(value){retries=value;return q},
    abortSignal(value){signal=value;return q},
    then(resolve,reject){attempts++;started.resolve();return release.promise.then(()=>({data:[{id}],error:null})).then(resolve,reject)}
   }
   return q
  }}
  t.after(()=>delete globalThis.__financeContactFixture)
  t.mock.timers.enable({apis:['setTimeout']})
  const saving=handlers[operation](form)
  await started.promise
  try{
   assert.equal(retries,false)
   assert.ok(signal instanceof AbortSignal)
   t.mock.timers.tick(8000)
   await assert.rejects(saving,{location:office+'?contactUnconfirmed=1'})
   assert.equal(signal.aborted,true)
  }finally{release.resolve();await saving.catch(()=>{});t.mock.timers.reset()}
  assert.equal(writes.length,1)
  assert.equal(attempts,1)
 })
})

test('original invoice-line actions reject an issued document or a mismatched draft in either workspace',async()=>{
 for(const [operation,fields] of [
  ['addInvoiceLine',{description:'Fixture',quantity:'1',unit_price:'10',vat_rate:'0'}],
  ['updateInvoiceLine',{line_id:other,description:'Fixture',quantity:'1',unit_price:'10',vat_rate:'0'}],
  ['removeInvoiceLine',{line_id:other}],
 ])for(const [workspace,path] of [['admin',admin],['office',office]])for(const lookup of [
  {data:{id:other,status:'draft'},error:null},
  {data:{id:party,status:'issued'},error:null},
  {data:null,error:{code:'fixture_read_failed'}},
 ]){
  const supplied=new FormData(), reads=[]
  for(const [key,value] of Object.entries({admin_finance_workspace:workspace,document_id:party,...fields}))supplied.set(key,value)
  globalThis.__financeContactFixture={from(table){
   reads.push(table)
   assert.equal(table,'admin_financial_documents')
   const q={select:()=>q,eq:(key,value)=>{assert.deepEqual([key,value],['id',party]);return q},
    single:async()=>lookup,maybeSingle:async()=>lookup}
   return q
  }}
  try{
   await assert.rejects(handlers[operation](supplied),{location:path+'?error=1'})
   assert.deepEqual(reads,['admin_financial_documents'])
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('original contact forms reject ambiguous fields and binary data without writing',async()=>{
 const malformed=[
  ['name',['First','Second']],['name',new File(['name'],'contact.txt')],
  ['street_address',new File(['Street'],'address.txt')],['city',['Leuven','Aalst']],
  ['country_code','BEL'],['postal_code','x'.repeat(33)],['street_address','x'.repeat(301)],
  ['city','x'.repeat(121)],['email','not-an-email'],['kind','unknown'],['name',''],
  ['name','x'.repeat(201)],['iban','incomplete'],['bic','too-short'],
  ['vat_number','x'.repeat(33)],['enterprise_number','x'.repeat(33)],
  ['peppol_endpoint','sender\u0001endpoint'],['peppol_endpoint','x'.repeat(201)],
  ['email','x'.repeat(321)+'@fixture.invalid'],
 ]
 for(const operation of ['createCounterparty','updateCounterparty'])
 for(const [workspace,base] of [['admin',admin],['office',office]])for(const [field,value] of malformed){
  let reads=0
  globalThis.__financeContactFixture={from(){reads++;throw Error('Unexpected finance access')}}
  const fd=new FormData()
  for(const [k,v] of Object.entries({admin_finance_workspace:workspace,counterparty_id:party,name:'Synthetic contact',kind:'supplier'}))fd.set(k,v)
  fd.delete(field)
  for(const item of Array.isArray(value)?value:[value])fd.append(field,item)
  try{
   await assert.rejects(handlers[operation](fd),{location:base+'?error=1'})
   assert.equal(reads,0,operation+' '+workspace+' '+field)
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('original invoice-line forms reject ambiguous identifiers or amounts before reading a document',async()=>{
 const values={document_id:party,line_id:other,description:'Fixture line',quantity:'2',unit_price:'5.00',vat_rate:'21'}
 for(const operation of ['addInvoiceLine','updateInvoiceLine','removeInvoiceLine'])
 for(const [workspace,base] of [['admin',admin],['office',office]])
 for(const key of [
  'document_id',...(operation==='addInvoiceLine'?[]:['line_id']),
  ...(operation==='removeInvoiceLine'?[]:['description','quantity','unit_price','vat_rate']),
 ]){
  const outside=[]
  const q={select:()=>q,eq:()=>q,single:async()=>({data:null,error:null}),
   maybeSingle:async()=>({data:null,error:null})}
  globalThis.__financeContactFixture={from(table){outside.push(table);return q}}
  const fd=new FormData()
  for(const [name,value] of Object.entries({admin_finance_workspace:workspace,...values}))fd.set(name,value)
  fd.append(key,values[key])
  try{
   await assert.rejects(handlers[operation](fd),{location:base+'?error=1'})
   assert.deepEqual(outside,[],key)
  }finally{delete globalThis.__financeContactFixture}
 }
})

test('original recalculates terms only while the invoice still has the same date or counterparty',async()=>{
 for(const [operation,fields,dependency,changedValue] of [
  ['updateInvoiceDates',{issue_date:'2028-02-28'},'counterparty_id',other],
  ['updateDraftCounterparty',{counterparty_id:other},'issue_date','2028-03-01'],
 ])for(const [workspace,base] of [['admin',admin],['office',office]])for(const changed of ['dependency','kind','no']){
  const expected={id:party,status:'draft',kind:'sales_invoice',counterparty_id:party,issue_date:'2028-02-28'}
  const current={...expected,...(changed==='dependency'?{[dependency]:changedValue}:changed==='kind'?{kind:'quote'}:{})}
  let attempted=0,applied=0
  globalThis.__financeContactFixture={from(table){
   let id,write=false
   const filters=[]
   const q={eq:(name,value)=>{filters.push([name,value]);if(name==='id')id=value;return q},
    select:()=>q,retry:(enabled)=>{assert.equal(enabled,false);return q},abortSignal:()=>q,
    update(values){assert.equal(values.due_date,'2028-03-29');write=true;return q},
    async maybeSingle(){return {data:table==='admin_counterparties'?{id,kind:'customer',payment_terms_days:30}:expected,error:null}},
    then(onValue,onError){return Promise.resolve().then(()=>{
     assert.equal(write,true);attempted++
     assert.deepEqual(filters,[['id',party],['status','draft'],['kind','sales_invoice'],[dependency,expected[dependency]]])
     if(!filters.every(([field,value])=>current[field]===value))return {data:[],error:null}
     applied++
     return {data:[{id:party}],error:null}
    }).then(onValue,onError)}
   }
   return q
  }}
  const fd=new FormData()
  for(const [name,value] of Object.entries({admin_finance_workspace:workspace,document_id:party,...fields,use_payment_terms:'on'}))fd.set(name,value)
  try{
   await assert.rejects(handlers[operation](fd),{location:base+(changed==='no'?'':'?draftUnconfirmed=1')})
   assert.equal(attempted,1)
   assert.equal(applied,changed==='no'?1:0)
  }finally{delete globalThis.__financeContactFixture}
 }
})

const draftForm=(workspace,values)=>{
 const fd=new FormData()
 fd.set('admin_finance_workspace',workspace)
 for(const [key,value]of Object.entries(values)){
  for(const entry of Array.isArray(value)?value:[value])if(entry!==undefined)fd.append(key,entry)
 }
 return fd
}
const baseInvoice={id:party,kind:'sales_invoice',status:'draft',counterparty_id:other,issue_date:'2028-02-28'}
const baseContact={id:other,kind:'customer',payment_terms_days:30}
function draftEnvironment(t,{document=baseInvoice,counterparty=baseContact,writeResult={data:[{id:party}],error:null},
 documentError=null,counterpartyError=null}={}){
 const reads=[],writes=[],refresh=[]
 globalThis.__additionalFinanceDraftFixture=refresh
 globalThis.__financeContactFixture={from(table){
  assert.ok(['admin_financial_documents','admin_counterparties'].includes(table),table)
  const filters=[]
  let patch,selected,signal,retry
  const operation={
   select(fields){selected=fields;return operation},
   eq(...filter){filters.push(filter);return operation},
   retry(value){retry=value;return operation},
   abortSignal(value){signal=value;return operation},
   async maybeSingle(){
    assert.equal(retry,false)
    assert.ok(signal instanceof AbortSignal)
    reads.push({table,filters,selected})
    return table==='admin_financial_documents'?{data:document,error:documentError}:{data:counterparty,error:counterpartyError}
   },
   update(values){patch=values;return operation},
   then(resolve,reject){
    assert.notEqual(patch,undefined,'read fixtures must use maybeSingle')
    assert.equal(retry,false)
    assert.ok(signal instanceof AbortSignal)
    writes.push({table,filters,selected,patch})
    return Promise.resolve(writeResult).then(resolve,reject)
   },
  }
  return operation
 }}
 t.after(()=>{delete globalThis.__additionalFinanceDraftFixture;delete globalThis.__financeContactFixture})
 return {reads,writes,refresh}
}

const draftCases=[
 ['updateDraftCounterparty','duplicate selection',{document_id:party,counterparty_id:[party,other]}],
 ['updateDraftCounterparty','missing invoice',{counterparty_id:other}],
 ['updateDraftCounterparty','stale contact selection',{document_id:party,counterparty_id:'Removed choice'}],
 ['updateDraftNotes','duplicate notes',{document_id:party,notes:['first draft','replacement']}],
 ['updateDraftNotes','missing invoice',{notes:'Fixture text'}],
 ['updateDraftNotes','otherwise valid long notes exceed the confirmed field limit',{document_id:party,notes:'x'.repeat(2001)}],
 ['updateDraftDocumentNumber','duplicate document number',{document_id:party,document_number:['NOT-A','NOT-B']}],
 ['updateDraftDocumentNumber','missing invoice',{document_number:'FICT-001'}],
 ['updateDraftDocumentNumber','document code above maximum length',{document_id:party,document_number:'N'.repeat(101)}],
 ['updateInvoiceDates','ambiguous issue date',{document_id:party,issue_date:['2028-02-28','2028-02-29']}],
 ['updateInvoiceDates','missing invoice',{issue_date:'2028-02-29'}],
 ['updateInvoiceDates','due date with no issue date',{document_id:party,due_date:'2028-03-01'}],
 ['updateInvoiceDates','due date before the issue date',{document_id:party,issue_date:'2028-03-02',due_date:'2028-03-01'}],
 ['updateInvoiceDates','automatic terms without an issue date',{document_id:party,use_payment_terms:'on'}],
 ['createDraft','missing document kind',{net_amount:'10',tax_amount:'0'}],
 ['createDraft','unsupported document kind',{kind:'future_doc',net_amount:'10',tax_amount:'0'}],
 ['createDraft','missing net amount',{kind:'sales_invoice',tax_amount:'0'}],
 ['createDraft','missing tax amount',{kind:'sales_invoice',net_amount:'10'}],
 ['createDraft','precision would round the net amount',{kind:'sales_invoice',net_amount:'1.005',tax_amount:'0'}],
 ['createDraft','invalid draft date',{kind:'sales_invoice',net_amount:'10',tax_amount:'0',issue_date:'2029-02-29'}],
]
for(const [action,label,input]of draftCases)test('original finance '+action+' rejects '+label+' without selecting or changing records',async t=>{
 for(const [workspace,base]of [['admin',admin],['office',office]]){
  const f=draftEnvironment(t)
  const fd=draftForm(workspace,input)
  await assert.rejects(handlers[action](fd),{location:base+'?error=1'})
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.refresh,[])
 }
})

for(const [action,input,options,readTables,outcome]of [
 ['updateDraftCounterparty',{use_payment_terms:'on'},{},['admin_financial_documents'],'error'],
 ['updateDraftCounterparty',{counterparty_id:other,use_payment_terms:'on'},{document:{...baseInvoice,issue_date:null}},['admin_financial_documents'],'error'],
 ['updateDraftCounterparty',{counterparty_id:other,use_payment_terms:'on'},{document:{...baseInvoice,kind:'quote'}},['admin_financial_documents'],'error'],
 ['updateDraftCounterparty',{counterparty_id:other},{counterparty:{...baseContact,id:party}},['admin_financial_documents','admin_counterparties'],'error'],
 ['updateDraftCounterparty',{counterparty_id:other},{counterparty:{...baseContact,kind:'supplier'}},['admin_financial_documents','admin_counterparties'],'error'],
 ['updateDraftCounterparty',{counterparty_id:other},{document:{...baseInvoice,kind:'purchase_invoice'}},['admin_financial_documents','admin_counterparties'],'error'],
 ['updateDraftCounterparty',{counterparty_id:other},{document:{...baseInvoice,id:other}},['admin_financial_documents'],'error'],
 ['updateDraftCounterparty',{counterparty_id:other},{document:{...baseInvoice,status:'issued'}},['admin_financial_documents'],'error'],
 ['updateInvoiceDates',{issue_date:'2028-02-28',use_payment_terms:'on'},{document:{...baseInvoice,kind:'quote'}},['admin_financial_documents'],'error'],
 ['updateInvoiceDates',{issue_date:'2028-02-28',use_payment_terms:'on'},{document:{...baseInvoice,counterparty_id:null}},['admin_financial_documents'],'error'],
 ['updateInvoiceDates',{issue_date:'2028-02-28',use_payment_terms:'on'},{counterparty:{...baseContact,id:party}},['admin_financial_documents','admin_counterparties'],'error'],
 ['updateInvoiceDates',{issue_date:'2028-02-28',use_payment_terms:'on'},{counterparty:{...baseContact,kind:'supplier'}},['admin_financial_documents','admin_counterparties'],'error'],
 ['updateInvoiceDates',{issue_date:'2028-02-28',use_payment_terms:'on'},{document:{...baseInvoice,kind:'purchase_invoice'}},['admin_financial_documents','admin_counterparties'],'error'],
 ['updateInvoiceDates',{issue_date:'2028-02-28',use_payment_terms:'on'},{counterpartyError:{code:'57014'}},['admin_financial_documents','admin_counterparties'],'draftUnconfirmed'],
])test('original finance validates exact '+action+' source inputs '+JSON.stringify(options),async t=>{
 const f=draftEnvironment(t,options)
 const fd=draftForm('admin',{document_id:party,...input})
 await assert.rejects(handlers[action](fd),{location:admin+'?'+outcome+'=1'})
 assert.deepEqual(f.reads.map(x=>x.table),readTables)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.refresh,[])
})

for(const [label,action,input,options,expected,extraFilters,readTables]of [
 ['explicitly clears notes','updateDraftNotes',{notes:'   '},{},{notes:null},[],[]],
 ['keeps up to 2000 characters of notes','updateDraftNotes',{notes:' x'+'y'.repeat(1999)+' '},{},{notes:'x'+'y'.repeat(1999)},[],[]],
 ['explicitly clears document number','updateDraftDocumentNumber',{document_number:'   '},{},{document_number:null},[],[]],
 ['retains the complete valid document number','updateDraftDocumentNumber',{document_number:'  FICT-0002  '},{},{document_number:'FICT-0002'},[],[]],
 ['explicitly unlinks the contact without touching previous dates','updateDraftCounterparty',{counterparty_id:''},{},{counterparty_id:null},[],['admin_financial_documents']],
 ['chooses a supplier while preserving manually set terms','updateDraftCounterparty',{counterparty_id:other},{
  document:{...baseInvoice,kind:'purchase_invoice'},counterparty:{...baseContact,kind:'both'},
 },{counterparty_id:other},[],['admin_financial_documents','admin_counterparties']],
 ['changes only the issue date and clears due date manually','updateInvoiceDates',{issue_date:'2028-02-29',due_date:''},{},
  {issue_date:'2028-02-29',due_date:null},[],[]],
 ['clears both dates','updateInvoiceDates',{issue_date:'',due_date:''},{},{issue_date:null,due_date:null},[],[]],
 ['preserves a manually chosen equal business date','updateInvoiceDates',{issue_date:'2028-02-29',due_date:'2028-02-29'},{},
  {issue_date:'2028-02-29',due_date:'2028-02-29'},[],[]],
 ['calculates same-day supplier terms for a purchase invoice','updateInvoiceDates',{issue_date:'2028-02-29',use_payment_terms:'on'},
  {document:{...baseInvoice,kind:'purchase_invoice'},counterparty:{...baseContact,kind:'supplier',payment_terms_days:0}},
  {issue_date:'2028-02-29',due_date:'2028-02-29'},[['kind','purchase_invoice'],['counterparty_id',other]],['admin_financial_documents','admin_counterparties']],
])test('original finance '+label+' only after exact confirmation',async t=>{
 for(const [workspace,base]of [['admin',admin],['office',office]]){
  const f=draftEnvironment(t,options)
  const fd=draftForm(workspace,{document_id:party,...input})
  await assert.rejects(handlers[action](fd),{location:base})
  assert.deepEqual(f.reads.map(x=>x.table),readTables)
  assert.deepEqual(f.writes,[{table:'admin_financial_documents',filters:[['id',party],['status','draft'],...extraFilters],selected:'id',patch:expected}])
  assert.deepEqual(f.refresh,[office,admin])
  for(const [key,value]of Object.entries(input))assert.equal(fd.get(key),value,'typed form remains intact')
 }
})

const reminderDraftFields={recipient_email:'fixture@example.invalid',subject:'Fixture past-due notice',body:'Please check the fixture invoice.'}
for(const [action,input,field,invalid]of [
 ...[
  ['document_id',undefined],['recipient_email',undefined],['recipient_email','customer address'],
  ['subject',undefined],['subject','S'.repeat(201)],['body',undefined],['body','X'.repeat(10001)],
 ].map(([field,invalid])=>['createPaymentReminder',{document_id:party,...reminderDraftFields},field,invalid]),
 ...[
  ['reminder_id',undefined],['expected_revision',undefined],['expected_revision','2.1'],
  ['expected_revision','2147483648'],['recipient_email',undefined],['subject',undefined],['body',undefined],
 ].map(([field,invalid])=>['editPaymentReminderDraft',{reminder_id:other,expected_revision:'2',...reminderDraftFields},field,invalid]),
 ...[
  ['reminder_id',undefined],['expected_revision',undefined],['expected_revision','-2'],['status',undefined],['status','sent'],
 ].map(([field,invalid])=>['updatePaymentReminder',{reminder_id:other,expected_revision:'2',status:'cancelled'},field,invalid]),
])test('original '+action+' rejects '+field+' ('+(invalid===undefined?'missing':'invalid')+') before reading the ledger',async t=>{
 const f=draftEnvironment(t)
 const fd=draftForm('admin',{...input,[field]:invalid})
 await assert.rejects(handlers[action](fd),{location:admin+'?error=1'})
 assert.deepEqual(f.reads,[])
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.refresh,[])
})

function reminderEnvironment(t,{invoice,invoiceError=null,settlement,paid=0,history=[],historyError=null,
 result,renewedUser={id:party}}={}){
 const open={id:party,kind:'sales_invoice',status:'issued',due_date:'2020-03-29',gross_amount:'20.00'}
 const reads=[],writes=[],refresh=[]
 globalThis.__additionalFinanceDraftFixture=refresh
 globalThis.__financeContactFixture={
  auth:{getUser:async()=>({data:{user:renewedUser},error:null})},
  from(table){
   let selected,patch,signal,retry,countExact
   const filters=[]
   const query={
    select(fields,opts){selected=fields;countExact=opts?.count;return query},
    eq(...args){filters.push(args);return query},in(){return query},order(){return query},
    limit(){return query},retry(value){retry=value;return query},
    abortSignal(value){signal=value;return query},
    insert(value){patch=value;return query},update(value){patch=value;return query},
    async maybeSingle(){
     assert.equal(retry,false);assert.ok(signal instanceof AbortSignal)
     reads.push([table,selected])
     if(table==='admin_payment_reminders')return {data:{document_id:party},error:null}
     assert.equal(table,'admin_financial_documents')
     return selected.includes('due_date')
      ?{data:invoice===undefined?open:invoice,error:invoiceError}
      :{data:settlement===undefined?open:settlement,error:null}
    },
    then(resolve,reject){
     assert.equal(retry,false);assert.ok(signal instanceof AbortSignal)
     if(patch){
      assert.equal(table,'admin_payment_reminders')
      assert.equal(selected,'id')
      writes.push({patch,filters})
      return Promise.resolve(result??{data:[{id:patch.id??other}],error:null}).then(resolve,reject)
     }
     reads.push([table,selected])
     if(table==='admin_payment_reminders')return Promise.resolve({data:history,error:historyError}).then(resolve,reject)
     assert.equal(countExact,'exact')
     const rows=table==='admin_financial_payments'&&paid!==0?[{amount:paid.toFixed(2)}]:[]
     return Promise.resolve({data:rows,count:rows.length,error:null}).then(resolve,reject)
    },
   }
   return query
  }
 }
 t.after(()=>{delete globalThis.__additionalFinanceDraftFixture;delete globalThis.__financeContactFixture})
 return {reads,writes,refresh}
}

for(const [label,options,expected,n]of [
 ['the invoice read is temporarily unavailable',{invoiceError:{code:'57014'}},'?reminderUnconfirmed=1',1],
 ['the selected invoice no longer exists',{invoice:null},'?error=1',1],
 ['the signed ledger cannot confirm the selected invoice',{settlement:null},'?reminderUnconfirmed=1',4],
 ['the ledger already settled the exact amount',{paid:20},'?error=1',4],
 ['the ledger is overpaid',{paid:25},'?error=1',4],
 ['reminder history is unavailable',{historyError:{code:'57014'}},'?reminderUnconfirmed=1',5],
 ['past reminders reached the ninth limit',{history:[{reminder_number:9}]},'?error=1',5],
 ['no next sequence can be established',{history:[{reminder_number:1},{reminder_number:1}]},'?reminderUnconfirmed=1',5],
 ['confirmed history progresses to the next sequence',{history:[{reminder_number:3}]},'',5],
])test('original reminder draft handles '+label+' without sending a message',async t=>{
 const f=reminderEnvironment(t,options)
 const fd=draftForm('office',{document_id:party,...reminderDraftFields,recipient_email:' '+reminderDraftFields.recipient_email+' '})
 await assert.rejects(handlers.createPaymentReminder(fd),{location:office+expected})
 assert.equal(f.reads.length,n)
 if(expected){
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.refresh,[])
 }else{
  assert.equal(f.writes.length,1)
  const {patch,filters}=f.writes[0]
  assert.deepEqual(filters,[])
  const {id,...payload}=patch
  assert.match(id,/^[a-f0-9-]{36}$/)
  assert.deepEqual(payload,{...reminderDraftFields,document_id:party,reminder_number:4,status:'draft'})
  assert.deepEqual(f.refresh,[office,admin])
 }
})

test('original reminders preserve a stale draft and require signed identity for canceling it',async t=>{
 for(const [operation,fields]of [
  ['editPaymentReminderDraft',{...reminderDraftFields}],
  ['updatePaymentReminder',{status:'cancelled'}],
 ]){
  const f=reminderEnvironment(t,{result:{data:[],error:null}})
  const fd=draftForm('admin',{reminder_id:other,expected_revision:'2',...fields})
  await assert.rejects(handlers[operation](fd),{location:admin+'?conflict=1'})
  assert.deepEqual(f.reads,[])
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.writes[0].filters,[['id',other],['status','draft'],['revision',2]])
  assert.deepEqual(f.refresh,[])
  for(const [key,value]of Object.entries(fields))assert.equal(fd.get(key),value)
 }
 const expired=reminderEnvironment(t,{renewedUser:null})
 await assert.rejects(handlers.updatePaymentReminder(draftForm('admin',{reminder_id:other,expected_revision:'2',status:'cancelled'})),{location:'/login'})
 assert.deepEqual(expired.reads,[])
 assert.deepEqual(expired.writes,[])
})

test('original unsent ledger form and status change require a complete document and proposal',async t=>{
 const payment={document_id:party,payment_id:other,paid_on:'2030-03-01',amount:'7.50'}
 for(const [operation,input,field]of [
  ...['document_id','payment_id','paid_on','amount'].map(field=>['recordFinancialPayment',payment,field]),
  ...['document_id','status'].map(field=>['updateFinancialStatus',{document_id:party,status:'review'},field]),
 ]){
  const f=draftEnvironment(t)
  const fd=draftForm('office',{...input,[field]:undefined})
  await assert.rejects(handlers[operation](fd),{location:office+'?error=1'})
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.refresh,[])
 }
})

test('original outage during a linked draft attempt preserves all form fields without making a write',async t=>{
 const f=draftEnvironment(t,{counterpartyError:{code:'57014'}})
 const fd=draftForm('admin',{kind:'sales_invoice',net_amount:'10',tax_amount:'0',counterparty_id:other,
  finance_draft_attempt:party,notes:'Fixture text must remain',issue_date:'2028-02-29'})
 const entries=[...fd]
 assert.equal(await handlers.createDraft(fd),'unconfirmed')
 assert.deepEqual([...fd],entries)
 assert.deepEqual(f.reads.map(x=>x.table),['admin_counterparties'])
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.refresh,[])
})

test('Original manual payment refuses ambiguous controls and allows one corrected submission without duplicating the ledger',async()=>{
 for(const [workspace,base] of [['admin',admin],['office',office]]){
  const today='2026-11-07',writes=[],reads=[],effects=[]
  let paid=null
  globalThis.__additionalFinanceDraftFixture=effects
  globalThis.__financeContactFixture={
   from(table){
    let select,payload
    const filters=[]
    const q={select(value){select=value;return q},eq(key,value){filters.push([key,value]);return q},
     in:()=>q,limit:()=>q,retry(value){assert.equal(value,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     insert(value){payload=value;return q},
     maybeSingle:async()=>{
      reads.push([table,select,filters])
      if(table==='admin_financial_payments')return {data:paid,error:null}
      assert.equal(table,'admin_financial_documents')
      return {data:{id:party,kind:'sales_invoice',status:'issued',gross_amount:'20.00'},error:null}
     },
     then(resolve,reject){
      if(!payload)reads.push([table,select,filters])
      else{writes.push(payload);paid=payload}
      return Promise.resolve({data:payload?null:[],error:null,count:0}).then(resolve,reject)
     },
    }
    return q
   },
  }
  const input={admin_finance_workspace:workspace,document_id:party,payment_id:other,amount:'10.25',paid_on:today}
  const fd=()=>{const result=new FormData();for(const [name,value] of Object.entries(input))result.set(name,value);return result}
  try{
   for(const [control,value] of [
    ['document_id',other],['payment_id',party],['amount','12.50'],['paid_on','2026-11-08'],
    ['admin_finance_workspace',workspace==='admin'?'office':'admin'],
   ]){
    const ambiguous=fd()
    ambiguous.append(control,value)
    const result=handlers.recordFinancialPayment(ambiguous)
    await assert.rejects(result,{location:base+'?error=1'},control)
    assert.deepEqual(reads,[],control)
    assert.deepEqual(writes,[],control)
    assert.deepEqual(effects,[],control)
   }
   for(const reference of [['two','references'],[new File(['fixture reference'],'reference.txt')]]){
    const ambiguous=fd()
    for(const entry of reference)ambiguous.append('bank_reference',entry)
    await assert.rejects(handlers.recordFinancialPayment(ambiguous),{location:base+'?error=1'})
    assert.deepEqual(reads,[])
    assert.deepEqual(writes,[])
   }
   await assert.rejects(handlers.recordFinancialPayment(fd()),{location:base})
   assert.deepEqual(writes,[{id:other,document_id:party,amount:10.25,paid_on:today,bank_reference:null}])
   assert.deepEqual(effects,[office,admin])
   const before=reads.length
   await assert.rejects(handlers.recordFinancialPayment(fd()),{location:base})
   assert.equal(writes.length,1)
   assert.equal(reads.length,before+1)
  }finally{delete globalThis.__additionalFinanceDraftFixture;delete globalThis.__financeContactFixture}
 }
})

test('Original invoice dates and linked counterparties require confirmed source reads before copying payment terms',async()=>{
 for(const [workspace,base] of [['admin',admin],['office',office]])
 for(const operation of ['updateInvoiceDates','updateDraftCounterparty']){
  for(const [blocked,reliability,expected] of [
   ['admin_financial_documents','missing acknowledgement','?draftUnconfirmed=1'],
   ['admin_financial_documents','false acknowledgement','?draftUnconfirmed=1'],
   ['admin_counterparties','missing acknowledgement','?draftUnconfirmed=1'],
   ['admin_counterparties','false acknowledgement','?draftUnconfirmed=1'],
   ['admin_counterparties','confirmed absent','?error=1'],
   [null,'fresh confirmation',''],
  ]){
   const reads=[],writes=[]
   globalThis.__financeContactFixture={from(table){
    let id,row
    const data=()=>table==='admin_counterparties'?{id,kind:'both',payment_terms_days:30}:
     {id,kind:'sales_invoice',status:'draft',issue_date:'2028-02-28',counterparty_id:other}
    const q={select:()=>q,eq(key,value){if(key==='id')id=value;return q},
     retry(flag){assert.equal(flag,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     async maybeSingle(){
      reads.push(table)
      if(table!==blocked)return {data:data(),error:null}
      if(reliability==='missing acknowledgement')return {data:data()}
      if(reliability==='false acknowledgement')return {data:data(),error:false}
      return {data:null,error:null}
     },
     update(value){row=value;writes.push(value);return q},
     then(resolve,reject){assert.ok(row);return Promise.resolve({data:[{id}],error:null}).then(resolve,reject)},
    }
    return q
   }}
   const form=new FormData()
   for(const [key,value] of Object.entries({admin_finance_workspace:workspace,document_id:party,counterparty_id:other,issue_date:'2028-02-28',use_payment_terms:'on'}))form.set(key,value)
   const draft=[...form]
   try{
    await assert.rejects(handlers[operation](form),{location:base+expected})
    assert.deepEqual([...form],draft)
    assert.deepEqual(reads,blocked==='admin_financial_documents'?['admin_financial_documents']:['admin_financial_documents','admin_counterparties'])
    assert.equal(writes.length,expected?0:1)
    if(!expected)assert.equal(writes[0].due_date,'2028-03-29')
   }finally{delete globalThis.__financeContactFixture}
  }
 }
})

test('Original reminder creation distinguishes unavailable invoice and balance reads from a definite ineligible invoice',async()=>{
 const invoice={id:party,kind:'sales_invoice',status:'issued',due_date:'2020-03-29',gross_amount:'20.00'}
 const cases=[
  ['invoice-not-acknowledged','?reminderUnconfirmed=1',1],
  ['invoice-absent','?error=1',1],
  ['invoice-not-yet-due','?error=1',1],
  ['balance-not-acknowledged','?reminderUnconfirmed=1',4],
  ['balance-unavailable','?reminderUnconfirmed=1',4],
  ['invoice-settled','?error=1',4],
  ['reminder-ledger-incomplete','?reminderUnconfirmed=1',5],
  ['reminder-ledger-malformed','?reminderUnconfirmed=1',5],
  ['reminder-limit-confirmed','?error=1',5],
  ['confirmed','',6],
 ]
 for(const [workspace,base] of [['admin',admin],['office',office]])for(const [mode,suffix,queryCount] of cases){
  let reads=0,writes=0
  globalThis.__financeContactFixture={from(table){
   reads++
   let selected,inserted
   const q={select(fields){selected=fields;return q},eq:()=>q,in:()=>q,limit:()=>q,order:()=>q,retry:()=>q,abortSignal:()=>q,
    async maybeSingle(){
     if(selected.includes('due_date')){
      if(mode==='invoice-not-acknowledged')return {data:invoice}
      if(mode==='invoice-absent')return {data:null,error:null}
      return {data:{...invoice,due_date:mode==='invoice-not-yet-due'?'2099-12-31':invoice.due_date},error:null}
     }
     return {data:invoice,error:null}
    },
    insert(row){inserted=row;writes++;return q},
    then(ok,bad){
     const result=(()=>{
      if(inserted){
       assert.equal(table,'admin_payment_reminders')
       assert.equal(inserted.document_id,party)
       assert.equal(inserted.reminder_number,3)
       assert.equal(inserted.status,'draft')
       return {data:[{id:inserted.id}],error:null}
      }
      if(table==='admin_financial_payments'){
       if(mode==='balance-unavailable')return {data:null,error:{code:'fixture_read_unavailable'}}
       if(mode==='balance-not-acknowledged')return {data:[],count:0}
       if(mode==='invoice-settled')return {data:[{amount:'20.00'}],count:1,error:null}
      }
      if(table==='admin_payment_reminders'){
       if(mode==='reminder-ledger-incomplete')return {data:null,error:{code:'fixture_read_unavailable'}}
       if(mode==='reminder-ledger-malformed')return {data:[{}],error:null}
       return {data:[{reminder_number:mode==='reminder-limit-confirmed'?9:2}],error:null}
      }
      return {data:[],count:0,error:null}
     })()
     return Promise.resolve(result).then(ok,bad)
    },
   }
   return q
  }}
  const form=new FormData()
  for(const [key,value] of Object.entries({admin_finance_workspace:workspace,document_id:party,recipient_email:'fixture@example.invalid',subject:'Fixture reminder',body:'Local fixture only'}))form.set(key,value)
  try {
   await assert.rejects(handlers.createPaymentReminder(form),{location:base+suffix},mode)
   assert.equal(reads,queryCount,mode)
   assert.equal(writes,mode==='confirmed'?1:0,mode)
  } finally {delete globalThis.__financeContactFixture}
 }
})
