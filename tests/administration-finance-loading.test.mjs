import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {withRequestDeadline} from '../lib/request-deadline.ts'
import {parseDocumentBalanceEvidence} from '../lib/administration/document-balance-evidence.ts'

function findDraftCreate(value){
 if(!value||typeof value!=='object')return null
 if(Array.isArray(value))return value.map(findDraftCreate).find(Boolean)??null
 if(value.type===DraftCreateFixture)return value.props
 return findDraftCreate(value.props?.children)
}
const root=new URL('../',import.meta.url)
const file=new URL('app/(app)/portals/administration/finance/page.tsx',root).href
const slot=Symbol.for('upt.finance.loading.fixture')
const state='globalThis[Symbol.for("upt.finance.loading.fixture")]'
const mocks={
 'next/link':'export default function Link(){return null}',
 'next/cache':'export function revalidatePath(){throw Error("unexpected write")}',
 'next/navigation':'export function redirect(){throw Error("unexpected redirect")}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/portal-access-server':'export async function currentPortalAssignments(){return {data:[{portal:"administration",role:"administrative_staff",approved:true,revoked_at:null}],error:null}}',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/lib/request-deadline':'export {requestQueryOnce} from '+JSON.stringify(new URL('lib/request-deadline.ts',root).href)+
  ';export const withRequestDeadline=(...args)=>'+state+'.deadline(...args)',
 '@/components/administration/finance-draft-create-form':'export function FinanceDraftCreateForm(){throw Error("Server component proof must not execute the interactive client form")}',
}
const {FinanceDraftCreateForm:DraftCreateFixture}=await import('data:text/javascript,'+encodeURIComponent(mocks['@/components/administration/finance-draft-create-form']))
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===file){
   if(Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
   if(id.startsWith('@/components/')){
    const name=id.split('/').at(-1).split('-').map(word=>word[0].toUpperCase()+word.slice(1)).join('')
    const code='const '+name+'=()=>null;export {'+name+'};export default '+name
    return {url:'data:text/javascript,'+encodeURIComponent(code),shortCircuit:true}
   }
   if(id==='node:crypto')return {url:'data:text/javascript,export const randomUUID=()=>"87654321-0000-4000-8000-000000000001"',shortCircuit:true}
  }
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {default:FinancePage}=await import(file).finally(()=>hook.deregister())

function financePage(db,deadline=withRequestDeadline,locale='en',actor={approved:true,realIsAdmin:true,role:'admin'}){
 return async props=>{
  globalThis[slot]={db,deadline,locale,actor}
  try{return await FinancePage(props)}
  finally{delete globalThis[slot]}
 }
}
const summary={documents:'0',drafts:'0',paid_cents:'0',outstanding_cents:'0',overdue_cents:'0',overdue_1_30:'0',overdue_31_60:'0',overdue_61_plus:'0'}
function query(result,onStart,onQuery){
 let builder
 builder=new Proxy({}, {get(_target,key){
  if(key==='then')return resolve=>onStart?onStart(resolve):Promise.resolve(result).then(resolve)
  return (...args)=>{onQuery?.(key,args);return builder}
 }})
 return builder
}

test('finance limits register reads to three simultaneous queries and waits for documents before requesting balances',async()=>{
 const required=new Set(['admin_financial_documents','admin_counterparties','events','admin_financial_payments','admin_payment_reminders','admin_financial_lines','admin_financial_attachments','upt_administration_finance_summary'])
 const started=new Set()
 let active=0,peak=0,documentsReturned=false,balanceRequested=false
 const id='10000000-0000-4000-8000-000000000001'
 const document={id,kind:'sales_invoice',status:'void',gross_amount:10,currency:'EUR',document_number:'FIXTURE'}
 const scoped=new Map()
 const related=['admin_financial_lines','admin_financial_payments','admin_payment_reminders','admin_financial_attachments']
 function load(name){
  const result={data:name==='upt_administration_finance_summary'?{...summary,documents:'1'}:name==='admin_financial_documents'?[document]:[],error:null,count:0}
  return query(result,resolve=>{
   if(related.includes(name))assert.equal(documentsReturned,true)
   started.add(name)
   active++
   peak=Math.max(peak,active)
   setTimeout(()=>{
    if(name==='admin_financial_documents')documentsReturned=true
    active--
    resolve(result)
   },8)
  },(key,args)=>{
   if(related.includes(name)&&key==='in')scoped.set(name,[args[0],Array.from(args[1])])
  })
 }
 const db={from:load,rpc:(name,args)=>{
  if(name==='upt_administration_document_balances'){
   assert.equal(documentsReturned,true,'Document balances were requested before document IDs were loaded')
   assert.deepEqual(Array.from(args.p_ids),[id])
   balanceRequested=true
   return Promise.resolve({data:[{id,paid_cents:'0',credited_cents:'0',outstanding_cents:'1000'}],error:null})
  }
  return load(name)
 }}
 const page=financePage(db)
 const result=await page({searchParams:Promise.resolve({})})
 assert.ok(result,'Finance page did not render')
 assert.deepEqual([...started].sort(),[...required].sort(),'Some financial registers were not queried')
 assert.equal(peak,3,'Finance reads must use at most three concurrent PostgREST requests')
 assert.equal(active,0,'Finance queries were still in flight after render')
 assert.equal(balanceRequested,true)
 for(const table of related)assert.deepEqual(scoped.get(table),['document_id',[id]])
})

test('an empty ledger does not issue any document-related reads',async()=>{
 const queried=[]
 const db={
  from:name=>{queried.push(name);return query({data:[],count:0,error:null})},
  rpc:name=>{queried.push(name);return query({data:summary,error:null})},
 }
 const result=await financePage(db)({searchParams:Promise.resolve({})})
 assert.ok(result)
 assert.match(JSON.stringify(result),/Export finance CSV report/)
 const create=findDraftCreate(result)
 assert.equal(typeof create?.createAction,'function','an empty ledger still exposes the draft action')
 assert.equal(create.canSave,true)
 assert.match(JSON.stringify(create.children),/net_amount/)
 assert.match(JSON.stringify(create.children),/tax_amount/)
 assert.deepEqual(queried.sort(),['admin_counterparties','events','upt_administration_finance_summary'])
})

test('a failed document-balance lookup suppresses document controls while leaving exact ledger totals',async()=>{
 const db={
  from:()=>query({data:[],error:null}),
  rpc:name=>query(name==='upt_administration_finance_summary'?{data:{...summary,documents:'1'},error:null}:{data:null,error:{message:'Denied'}}),
 }
 const result=await financePage(db)({searchParams:Promise.resolve({})})
 const tree=JSON.stringify(result)
 assert.match(tree,/data-finance-document-balance-unavailable/)
 assert.match(tree,/Document balances could not be fully verified/)
 assert.match(tree,/href":"\/portals\/administration\/finance"/)
 assert.doesNotMatch(tree,/Denied|Mark as paid/)
})

test('an unavailable ledger offers an in-place retry before querying more finance data',async()=>{
 const db={
  from:()=>assert.fail('document data must not load before the ledger is available'),
  rpc:name=>{assert.equal(name,'upt_administration_finance_summary');return query({data:null,error:{message:'PRIVATE diagnostic'}})},
 }
 const result=await financePage(db)({searchParams:Promise.resolve({})})
 const tree=JSON.stringify(result)
 assert.match(tree,/data-finance-ledger-unavailable/)
 assert.match(tree,/href":""/)
 assert.doesNotMatch(tree,/PRIVATE diagnostic|Mark as paid/)
})

test('a malformed ledger does not initiate downstream reads or render unconfirmed amounts',async()=>{
 const queried=[]
 const db={
  from:()=>assert.fail('document data must not load before all ledger amounts are confirmed'),
  rpc:name=>{queried.push(name);return query({data:{...summary,paid_cents:'invalid'},error:null})},
 }
 const tree=JSON.stringify(await financePage(db)({searchParams:Promise.resolve({})}))
 assert.deepEqual(queried,['upt_administration_finance_summary'])
 assert.match(tree,/data-finance-ledger-unavailable/)
 assert.match(tree,/href":""/)
 assert.doesNotMatch(tree,/invalid|Mark as paid/)
})

test('a stalled ledger aborts and renders the same in-place retry before other reads',async()=>{
 let activeSignal
 const db={
  from:()=>assert.fail('document data must not load before the ledger is available'),
  rpc:name=>{
   assert.equal(name,'upt_administration_finance_summary')
   return query(null,()=>{},(key,args)=>{
    assert.equal(key,'abortSignal')
    activeSignal=args[0]
   })
  },
 }
 const page=financePage(db,(ms,load)=>{assert.equal(ms,7500);return withRequestDeadline(15,load)})
 const tree=JSON.stringify(await page({searchParams:Promise.resolve({})}))
 assert.equal(activeSignal?.aborted,true)
 assert.match(tree,/data-finance-ledger-unavailable/)
 assert.match(tree,/href":""/)
 assert.doesNotMatch(tree,/Mark as paid/)
})

test('empty RLS ledger renders without requesting document-scoped tables or balances',async()=>{
 const started=[]
 let balances=0
 const db={
  from:name=>{
   started.push(name)
   return query({data:[],error:null})
  },
  rpc:name=>{
   started.push(name)
   if(name==='upt_administration_document_balances')balances++
   return query({data:name==='upt_administration_finance_summary'?summary:[],error:null})
  },
 }
 const render=financePage(db)
 const result=await render({searchParams:Promise.resolve({})})
 assert.ok(result,'Empty finance overview failed to render')
 assert.deepEqual(started.sort(),['upt_administration_finance_summary','admin_counterparties','events'].sort(),
  'Empty finance ledger made unnecessary document-related reads')
 assert.equal(balances,0,'An empty ledger must not request per-document balances')
})

test('document balances match each exact identity and validate all three cent amounts',()=>{
 const ids=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002']
 const [a,b]=ids.map(id=>({id,paid_cents:'0',credited_cents:'0',outstanding_cents:'1000'}))
 assert.deepEqual([...parseDocumentBalanceEvidence(ids,[b,a]).keys()],[b.id,a.id])
 for(const data of [[a,a],[a,{...b,id:'10000000-0000-4000-8000-000000000003'}],[a,{...b,paid_cents:0}],
  [a,{...b,credited_cents:'-1'}],[a,{...b,outstanding_cents:'9223372036854775808'}],[a],null]){
  assert.equal(parseDocumentBalanceEvidence(ids,data),null)
 }
 assert.equal(parseDocumentBalanceEvidence([a.id,a.id],[a,a]),null)
})

test('credit-note invoice choices use their own eligible, complete catalogue',async()=>{
 const originalRows=Array.from({length:501},(_,index)=>({
  id:'60000000-0000-4000-8000-'+String(index+1).padStart(12,'0'),
  kind:'sales_invoice',status:'issued',currency:'EUR',gross_amount:10,document_number:'Archived source '+(index+1),
 }))
 const archive=originalRows.at(-1),selections=[]
 let incomplete=false
 const db={
  rpc:name=>query({data:name==='upt_administration_finance_summary'?{...summary,documents:'501'}:[],error:null}),
  from:name=>{
   const result={data:[],count:0,error:null}
   let isCatalogue=false
   return query(result,undefined,(method,args)=>{
    if(name!=='admin_financial_documents')return
    if(method==='select')isCatalogue=args[0]==='id,kind,status,document_number,gross_amount,currency'
    if(!isCatalogue)return
    if(method==='in')selections.push([args[0],Array.from(args[1])])
    if(method==='eq')selections.push(args)
    if(method==='range'){
     const [from,to]=args
     result.count=originalRows.length
     result.data=incomplete&&from>0?[]:originalRows.slice(from,to+1)
    }
   })
  },
 }
 const page=financePage(db)
 const full=JSON.stringify(await page({searchParams:Promise.resolve({})}))
 assert.ok(full.includes(archive.id))
 assert.deepEqual(selections.slice(0,3),[['kind',['sales_invoice','purchase_invoice']],['status',['approved','issued','paid']],['currency','EUR']])
 incomplete=true
 const short=JSON.stringify(await page({searchParams:Promise.resolve({})}))
 assert.ok(short.includes('data-original-invoices-unavailable'))
 assert.ok(!short.includes(archive.id))
 assert.match(short,/"value":"credit_note","disabled":true/)
 assert.match(short,/"value":"sales_invoice","disabled":false/)
})

test('finance keeps confirmed totals when balances or invoice lines never reply',async()=>{
 const id='10000000-0000-4000-8000-000000000001'
 const document={id,kind:'sales_invoice',status:'void',gross_amount:10,currency:'EUR',document_number:'FIXTURE'}
 for(const source of ['upt_administration_document_balances','admin_financial_lines']){
  const signals=[],calls=[],release=Promise.withResolvers(),entered=Promise.withResolvers()
  function load(name,result){
   calls.push(name)
   return name===source?query(result,resolve=>{
    entered.resolve();release.promise.then(()=>resolve(result))
   },(key,args)=>{if(key==='abortSignal')signals.push(args[0]);if(key==='retry')assert.equal(args[0],false)}):query(result)
  }
  const db={
   from:name=>load(name,{data:name==='admin_financial_documents'?[document]:[],error:null,count:0}),
   rpc:name=>load(name,{data:name==='upt_administration_finance_summary'?{...summary,documents:'1'}:
    [{id,paid_cents:'0',credited_cents:'0',outstanding_cents:'1000'}],error:null}),
  }
  const render=financePage(db,(ms,load)=>{assert.equal(ms,7500);return withRequestDeadline(30,load)})
  const pending=render({searchParams:Promise.resolve({})})
  await entered.promise
  let safety
  const output=await Promise.race([pending,new Promise(resolve=>{safety=setTimeout(()=>resolve(null),500)})])
  clearTimeout(safety)
  release.resolve()
  await pending
  assert.ok(output,'a stalled '+source+' must not hold or re-run the register')
  assert.equal(signals.length,1)
  assert.equal(signals[0].aborted,true)
  assert.equal(calls.filter(name=>name===source).length,1)
  const tree=JSON.stringify(output)
  assert.match(tree,/Export finance CSV report/)
  assert.match(tree,source==='admin_financial_lines'?/data-finance-lines-unavailable/:/data-finance-document-balance-unavailable/)
 }
})

test('finance still renders when a related payment list or counterparty catalogue never replies',async()=>{
 const id='10000000-0000-4000-8000-000000000001'
 const document={id,kind:'sales_invoice',status:'issued',gross_amount:10,currency:'EUR',document_number:'FIXTURE'}
 for(const source of ['admin_financial_payments','admin_counterparties']){
  const signals=[],calls=[],release=Promise.withResolvers(),entered=Promise.withResolvers()
  function load(name,result){
   calls.push(name)
   return name===source?query(result,resolve=>{
    entered.resolve();release.promise.then(()=>resolve(result))
   },(key,args)=>{if(key==='abortSignal')signals.push(args[0]);if(key==='retry')assert.equal(args[0],false)}):query(result)
  }
  const db={
   from:name=>load(name,{data:name==='admin_financial_documents'?[document]:[],error:null,count:0}),
   rpc:name=>load(name,{data:name==='upt_administration_finance_summary'?{...summary,documents:'1'}:
    [{id,paid_cents:'0',credited_cents:'0',outstanding_cents:'1000'}],error:null}),
  }
  const render=financePage(db,(_,load)=>withRequestDeadline(35,load))
  const pending=render({searchParams:Promise.resolve({conflict:'1'})})
  await entered.promise
  let safety
  const output=await Promise.race([pending,new Promise(resolve=>{safety=setTimeout(()=>resolve(null),300)})])
  clearTimeout(safety)
  release.resolve()
  await pending
  assert.ok(output,'a stalled '+source+' must not hold or re-run the register')
  assert.equal(signals.length,1)
  assert.equal(signals[0].aborted,true)
  assert.equal(calls.filter(name=>name===source).length,1)
  const tree=JSON.stringify(output)
  assert.match(tree,/Export finance CSV report/)
  assert.match(tree,source==='admin_financial_payments'?/data-finance-related-unavailable":"payments"/:/data-finance-catalogue-unavailable/)
 }
})

test('finance keeps attachment metadata and a same-portal retry when scan verification stalls',async()=>{
 const id='10000000-0000-4000-8000-000000000001'
 const document={id,kind:'sales_invoice',status:'void',gross_amount:10,currency:'EUR',document_number:'FIXTURE'}
 const attachment={id:'20000000-0000-4000-8000-000000000001',document_id:id,original_name:'Test invoice.pdf',storage_path:'fixture/invoice.pdf',sha256:null}
 const release=Promise.withResolvers(),entered=Promise.withResolvers()
 let scanning=0,scanSignal
 const db={
  from(name){
   if(name==='upload_security_scans'){
    return query(null,resolve=>{
     scanning++;entered.resolve();release.promise.then(()=>resolve({data:[{storage_path:attachment.storage_path,status:'clean'}],error:null}))
    },(key,args)=>{if(key==='abortSignal')scanSignal=args[0];if(key==='retry')assert.equal(args[0],false)})
   }
   const data=name==='admin_financial_documents'?[document]:name==='admin_financial_attachments'?[attachment]:[]
   return query({data,count:data.length,error:null})
  },
  rpc:name=>query({data:name==='upt_administration_finance_summary'?{...summary,documents:'1'}:
   [{id,paid_cents:'0',credited_cents:'0',outstanding_cents:'1000'}],error:null}),
 }
 const page=financePage(db,(_,load)=>withRequestDeadline(35,load))
 const pending=page({adminTool:true,searchParams:Promise.resolve({attachmentUnconfirmed:'1'})})
 await entered.promise
 let safety
 const output=await Promise.race([pending,new Promise(resolve=>{safety=setTimeout(()=>resolve(null),300)})])
 clearTimeout(safety)
 release.resolve()
 await pending
 assert.ok(output,'a stalled attachment scan must not hold the register')
 const html=JSON.stringify(output)
 assert.equal(scanning,1)
 assert.equal(scanSignal?.aborted,true)
 assert.match(html,/Test invoice.pdf/)
 assert.match(html,/Scan status unavailable/)
 assert.match(html,/data-finance-scan-status-unavailable/)
 assert.match(html,/href":"\/admin\/management\/finance\?attachmentUnconfirmed=1"/)
 assert.doesNotMatch(html,/"name":"Test invoice.pdf"/,'no download control without a clean result')
})

function elements(tree,predicate){
 if(Array.isArray(tree))return tree.flatMap(item=>elements(item,predicate))
 if(!tree||typeof tree!=='object')return []
 return [...(predicate(tree)?[tree]:[]),...elements(tree.props?.children,predicate)]
}
const workflowId=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')

test('Original Finance keeps draft, collection and status decisions on the selected portal',async()=>{
 const copies={en:['Ready for review','Missing before review','Payment reminders (no automatic sending)','Current counterparty unavailable','Reload selection lists'],
  nl:['Klaar om ter controle in te dienen','Ontbreekt vóór controle','Betalingsherinneringen (geen automatische verzending)','Huidige relatie niet beschikbaar','Keuzelijsten opnieuw laden'],
  fr:['Prêt pour vérification','Manquant avant vérification','Rappels de paiement (aucun envoi automatique)','Contact actuel indisponible','Recharger les listes'],
  de:['Bereit zur Prüfung','Fehlt vor der Prüfung','Zahlungserinnerungen (kein automatischer Versand)','Aktueller Geschäftspartner nicht verfügbar','Auswahllisten neu laden']}
 const customer={id:workflowId(20),name:'Fixture customer',kind:'customer',email:'billing@example.invalid'}
 const supplier={id:workflowId(21),name:'Fixture supplier',kind:'supplier',email:null}
 const fixture=(n,changes={})=>({id:workflowId(n),kind:'sales_invoice',status:'draft',document_number:'FLOW-'+n,
  net_amount:100,tax_amount:0,gross_amount:100,currency:'EUR',counterparty_id:customer.id,issue_date:'2000-01-01',
  due_date:'2000-02-01',created_at:'2000-01-01T10:00:00Z',...changes})
 const docs=[
  fixture(1),fixture(2,{counterparty_id:null,document_number:' ',due_date:null,issue_date:null,gross_amount:0}),
  fixture(3,{kind:'purchase_invoice',counterparty_id:supplier.id}),
  fixture(4,{status:'issued'}),
  fixture(5,{status:'issued'}),
  fixture(6,{status:'approved',due_date:'9999-12-31'}),
  fixture(7,{status:'review'}),
  fixture(8,{kind:'purchase_invoice',status:'issued',counterparty_id:supplier.id}),
  fixture(9,{status:'paid'}),
  fixture(10,{kind:'expense'}),
  fixture(11,{status:'issued'}),
  fixture(12,{status:'approved'}),
  fixture(13,{status:'issued',gross_amount:0}),
  fixture(14,{status:'issued',gross_amount:null}),
  fixture(15,{status:'issued',gross_amount:'1.01'}),
  fixture(16,{status:'issued'}),
  fixture(17,{status:'issued'}),
  fixture(18,{kind:'credit_note',original_invoice_id:workflowId(4),gross_amount:0}),
  fixture(19,{kind:'credit_note',original_invoice_id:workflowId(4),document_number:' '}),
  fixture(20,{kind:'credit_note',original_invoice_id:workflowId(4),gross_amount:15,counterparty_id:null,issue_date:null,due_date:null}),
  fixture(21,{kind:'credit_note',original_invoice_id:null}),

 ]
 const rows=data=>({data,count:data.length,error:null})
 const reminder={id:workflowId(31),document_id:workflowId(4),reminder_number:1,status:'draft',recipient_email:'billing@example.invalid',
  subject:'Fixture reminder',body:'Fixture text',created_at:'2000-02-02T10:00:00Z',revision:1}
 const payment={id:workflowId(32),document_id:workflowId(4),amount:30,paid_on:'2000-02-03',bank_reference:'Fixture bank entry'}
 const line={id:workflowId(33),document_id:workflowId(1),description:'Fixture line',quantity:1,unit_price:100,vat_rate:0,created_at:'2000-02-02T10:00:00Z'}
 const params={error:'1',conflict:'1',duplicate:'1',attachmentUnconfirmed:'1',contactUnconfirmed:'1',reminderUnconfirmed:'1',draftUnconfirmed:'1',paymentUnconfirmed:'1'}
 function transport({payments=true,reminders=true,parties=true,lines=true}={}){
  return {
   rpc(name,args){
    if(name==='upt_administration_finance_summary')return query({data:{...summary,documents:String(docs.length),drafts:'4',paid_cents:'21102',overdue_cents:'17000',overdue_61_plus:'2'},error:null})
    assert.equal(name,'upt_administration_document_balances')
    assert.deepEqual(args.p_ids,docs.map(d=>d.id))
    const balances={
     4:['3000','0','7000'],5:['0','10000','0'],9:['10000','0','0'],11:['10001','0','0'],
     12:['0','10001','0'],15:['51','50','0'],16:['9999','0','0'],17:['1','9223372036854775807','0'],
    }
    return query(rows(docs.map((d,i)=>{
     const [paid_cents,credited_cents,outstanding_cents]=balances[i+1]??['0','0',String(d.gross_amount*100)]
     return {id:d.id,paid_cents,credited_cents,outstanding_cents}
    })))
   },
   from(name){
    if(name==='admin_financial_documents'){
     const result=rows(docs)
     return query(result,undefined,(method,args)=>{
      if(method==='select'&&args[1]?.count==='exact')Object.assign(result,rows([docs[3]]))
     })
    }
    const source={admin_counterparties:parties?rows([customer,supplier]):{data:[],count:1,error:null},
     events:rows([{id:workflowId(34),name:'Fixture event'}]),
     admin_financial_payments:payments?rows([payment]):{data:[],count:1,error:null},
     admin_payment_reminders:reminders?rows([reminder]):{data:[],count:1,error:null},
     admin_financial_attachments:rows([]),admin_financial_lines:lines?rows([line]):{data:[],count:1,error:null}}
    assert.ok(Object.hasOwn(source,name),name)
    return query(source[name])
   }
  }
 }
 const formActions=(card,name)=>elements(card,item=>item.type==='form'&&item.props.action?.name===name)
 const input=(card,name)=>elements(card,item=>item.props?.name===name)
 const card=(tree,n)=>elements(tree,item=>item.props?.id==='finance-document-'+workflowId(n))[0]
 const controls=(tree,n)=>formActions(card(tree,n),'updateFinancialStatus')
 const statuses=(tree,n)=>controls(tree,n).map(form=>input(form,'status')[0].props.value)
 for(const adminTool of [false,true])for(const [locale,[ready,missing,collection,unavailable,reload]] of Object.entries(copies)){
  const render=async options=>financePage(transport(options),withRequestDeadline,locale)({adminTool,searchParams:Promise.resolve(params)})
  const tree=await render()
  assert.ok(JSON.stringify(card(tree,1)).includes(ready))
  assert.ok(JSON.stringify(card(tree,2)).includes(missing))
  assert.match(JSON.stringify(card(tree,1)),/Fixture line/)
  assert.equal(formActions(card(tree,1),'updateInvoiceLine').length,1)
  assert.deepEqual([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17].map(n=>statuses(tree,n)),
   [['review'],[],['review'],[],['paid'],['issued','void'],['approved'],['void'],[],['review'],
    [],['issued'],['void'],['void'],['paid'],[],[]])
  const exports=elements(tree,item=>item.type?.name==='FinanceCsvDownload')
  assert.equal(exports.length,1)
  assert.equal(exports[0].props.locale,locale)
  assert.ok(exports[0].props.children.includes('CSV'))
  const excessCopy={
   en:'Recorded payments and credit notes exceed the invoice total. Review them before marking the invoice as paid.',
   nl:'Geregistreerde betalingen en creditnota’s zijn samen hoger dan het factuurbedrag. Controleer ze voordat je de factuur als betaald markeert.',
   fr:'Les paiements et les avoirs enregistrés dépassent le total de la facture. Vérifiez-les avant de marquer la facture comme payée.',
   de:'Erfasste Zahlungen und Gutschriften überschreiten den Rechnungsbetrag. Prüfe sie, bevor du die Rechnung als bezahlt markierst.',
  }[locale]
  for(const n of [11,12])assert.equal(elements(card(tree,n),item=>item.props?.['data-finance-overpayment']===true)[0]?.props.children,excessCopy)
  for(const n of [4,5,9,13,14,15,16,17])assert.equal(elements(card(tree,n),item=>item.props?.['data-finance-overpayment']===true).length,0)
  if(!adminTool){
   const clerk=await financePage(transport(),withRequestDeadline,locale,{approved:true,realIsAdmin:false,role:'staff'})({
    searchParams:Promise.resolve({}),
   })
   assert.deepEqual([1,2,4,5,7,11,15,18,19,20,21].map(n=>statuses(clerk,n)),[['review'],[],[],[],[],[],[],[],[],['review'],[]])
   assert.equal(elements(clerk,item=>item.type?.name==='FinanceCsvDownload').length,1)
   assert.equal(elements(card(clerk,11),item=>item.props?.['data-finance-overpayment']===true)[0]?.props.children,excessCopy)
  }
  for(const n of [1,3,5,6,7,8,10])for(const form of controls(tree,n)){
   assert.equal(input(form,'admin_finance_workspace')[0]?.props.value,adminTool?'admin':undefined,
    'Status mutations must retain the selected portal')
  }
  assert.equal(JSON.stringify(card(tree,1)).includes('Fixture supplier'),false)
  assert.equal(JSON.stringify(card(tree,3)).includes('Fixture customer'),false)
  assert.equal(formActions(card(tree,4),'recordFinancialPayment').length,1)
  assert.match(JSON.stringify(card(tree,4)),/Fixture bank entry/)
  assert.ok(JSON.stringify(card(tree,4)).includes(collection))
  assert.equal(formActions(card(tree,4),'createPaymentReminder').length,1)
  assert.equal(formActions(card(tree,4),'updatePaymentReminder').length,2)
  assert.equal(formActions(card(tree,4),'editPaymentReminderDraft').length,1)
  for(const n of [5,6,8,9])assert.ok(!JSON.stringify(card(tree,n)).includes(collection))
  for(const n of [5,9])assert.equal(formActions(card(tree,n),'recordFinancialPayment').length,0)
  assert.deepEqual([18,19,20,21].map(n=>statuses(tree,n)),[[],[],['review'],[]])
  for(const n of [18,19,21])assert.ok(JSON.stringify(card(tree,n)).includes(missing))
  assert.ok(JSON.stringify(card(tree,20)).includes(ready))
  const incompleteLines=await render({lines:false})
  assert.deepEqual([1,18,19,20,21].map(n=>statuses(incompleteLines,n)),[[],[],[],['review'],[]])
  assert.equal(elements(incompleteLines,item=>item.props?.['data-finance-lines-unavailable']===true).length,1)
  const recovery=await render({payments:false,reminders:false,parties:false})
  assert.equal(findDraftCreate(recovery).canSave,false)
  assert.ok(JSON.stringify(card(recovery,1)).includes(unavailable))
  assert.ok(JSON.stringify(card(recovery,4)).includes(collection))
  assert.equal(formActions(card(recovery,4),'recordFinancialPayment').length,0)
  assert.equal(formActions(card(recovery,4),'createPaymentReminder').length,0)
  assert.deepEqual(elements(card(recovery,4),item=>item.props?.['data-finance-related-unavailable'])
   .map(item=>item.props['data-finance-related-unavailable']),['payments','reminders'])
  const recoveryLink=elements(recovery,item=>item.type==='a'&&item.props?.children===reload)[0].props.href
  const destination=new URL(recoveryLink,'https://fixture.invalid')
  assert.equal(destination.pathname,adminTool?'/admin/management/finance':'/portals/administration/finance')
  assert.deepEqual(Object.fromEntries(destination.searchParams),params)
 }
})

test('Original Finance separates acknowledged empty data from lost receipts across ledger, register, choices and related panels',async()=>{
 const doc={id:workflowId(61),status:'issued',kind:'sales_invoice',document_number:'RECEIPT-FIXTURE',currency:'EUR',
  gross_amount:40,issue_date:'2000-01-01',due_date:'2000-02-01'}
 const party={id:workflowId(62),name:'Fixture client',kind:'customer'}
 const line={id:workflowId(63),document_id:doc.id,description:'Fixture invoice line',quantity:1,unit_price:40,vat_rate:0,created_at:'2000-01-01T10:00:00Z'}
 const balance={id:doc.id,paid_cents:'0',credited_cents:'0',outstanding_cents:'4000'}
 const payment={id:workflowId(64),document_id:doc.id,amount:10,paid_on:'2000-01-03'}
 const reminder={id:workflowId(65),document_id:doc.id,status:'draft',subject:'Fixture reminder',reminder_number:1,
  body:'Fixture reminder body',recipient_email:'fixture@example.invalid',revision:1,created_at:'2000-02-10T11:00:00Z'}
 const rows=data=>({data,count:data.length,error:null})
 const current={
  documents:rows([doc]),admin_counterparties:rows([party]),events:rows([]),original:rows([doc]),
  admin_financial_lines:rows([line]),admin_financial_payments:rows([payment]),admin_payment_reminders:rows([reminder]),
  admin_financial_attachments:rows([]),upt_administration_document_balances:rows([balance]),
  upt_administration_finance_summary:{data:{...summary,documents:'1',outstanding_cents:'4000',overdue_cents:'4000',overdue_61_plus:'1'},error:null},
 }
 const withoutAck=key=>{
  const {error,...rest}=current[key]
  assert.equal(error,null)
  return rest
 }
 async function view(adminTool,locale,overrides={}){
  const read=[]
  const responses={...current,...overrides}
  const db={
   rpc(name){
    assert.ok(Object.hasOwn(responses,name),name)
    return query(responses[name],resolve=>{read.push(name);resolve(responses[name])})
   },
   from(table){
    let key=table
    const base=table==='admin_financial_documents'?'documents':table
    assert.ok(Object.hasOwn(responses,base),base)
    return query(null,resolve=>{key=key===table?base:key;read.push(key);resolve(responses[key])},(method,args)=>{
     if(table==='admin_financial_documents'&&method==='select'&&args[1]?.count==='exact')key='original'
    })
   },
  }
  const tree=await financePage(db,withRequestDeadline,locale)({adminTool,searchParams:Promise.resolve({draftUnconfirmed:'1'})})
  return {tree,read}
 }
 const has=(tree,attribute)=>elements(tree,node=>Boolean(node.props?.[attribute])).length>0
 for(const adminTool of [false,true])for(const locale of ['nl','fr','en','de']){
  const render=overrides=>view(adminTool,locale,overrides)
  const lostLedger=await render({upt_administration_finance_summary:withoutAck('upt_administration_finance_summary')})
  assert.ok(has(lostLedger.tree,'data-finance-ledger-unavailable'))
  assert.deepEqual(lostLedger.read,['upt_administration_finance_summary'])
  assert.equal(findDraftCreate(lostLedger.tree),null)
  for(const [receipt,ledgerCount] of [
   [withoutAck('documents'),'1'],[rows([null]),'1'],[rows([doc,doc]),'2'],[rows([{...doc,currency:'???'}]),'1'],
   [rows([]),'1'],[rows([doc]),'2'],[rows([doc,{...doc,id:workflowId(66)}]),'1'],
  ]){
   const lostRegister=await render({documents:receipt,upt_administration_finance_summary:{...current.upt_administration_finance_summary,
    data:{...current.upt_administration_finance_summary.data,documents:ledgerCount}}})
   assert.ok(has(lostRegister.tree,'data-finance-document-balance-unavailable'))
   assert.equal(findDraftCreate(lostRegister.tree).canSave,true,'Verified draft choices do not depend on the recent documents panel')
   assert.ok(!lostRegister.read.includes('upt_administration_document_balances'))
   assert.ok(!lostRegister.read.includes('admin_financial_payments'))
   const raw=JSON.stringify(lostRegister.tree)
   assert.ok(!raw.includes('finance-document-'+doc.id))
   assert.ok(raw.includes((adminTool?'/admin/management/finance':'/portals/administration/finance')+'?draftUnconfirmed=1'))
  }
  const lostBalance=await render({upt_administration_document_balances:withoutAck('upt_administration_document_balances')})
  assert.ok(has(lostBalance.tree,'data-finance-document-balance-unavailable'))
  assert.ok(!lostBalance.read.includes('admin_financial_lines'))
  const selections=await render({events:withoutAck('events'),original:withoutAck('original')})
  assert.ok(has(selections.tree,'data-finance-catalogue-unavailable'))
  assert.ok(has(selections.tree,'data-original-invoices-unavailable'))
  assert.equal(findDraftCreate(selections.tree).canSave,false)
  assert.ok(elements(findDraftCreate(selections.tree).children,item=>item.props?.value==='credit_note')[0].props.disabled)
  const partial=await render({
   admin_financial_payments:withoutAck('admin_financial_payments'),
   admin_payment_reminders:withoutAck('admin_payment_reminders'),
   admin_financial_lines:withoutAck('admin_financial_lines'),
  })
  assert.ok(has(partial.tree,'data-finance-lines-unavailable'))
  assert.equal(elements(partial.tree,item=>item.props?.['data-finance-related-unavailable']).length,2)
  assert.doesNotMatch(JSON.stringify(partial.tree),/Fixture invoice line|Fixture reminder/)
  assert.ok(JSON.stringify(partial.tree).includes('finance-document-'+doc.id))
  for(const field of [
   {created_at:'2000-02-30T12:00:00Z'},{created_at:'2000-01-01'}, {description:'  '},
   {quantity:null},{unit_price:'not an amount'},{vat_rate:101},
  ]){
   const malformed=await render({admin_financial_lines:rows([{...line,...field}])})
   assert.ok(has(malformed.tree,'data-finance-lines-unavailable'),JSON.stringify(field))
   assert.ok(!has(malformed.tree,'data-finance-line'))
   assert.match(JSON.stringify(malformed.tree),/Fixture reminder/)
   assert.ok(JSON.stringify(malformed.tree).includes('finance-document-'+doc.id))
  }
  const exact=await render({admin_financial_lines:rows([
   {...line,id:workflowId(74),description:'Later fixture line',created_at:'2000-01-01T10:00:00.001002Z'},
   {...line,id:workflowId(72),description:'Earlier fixture line',created_at:'2000-01-01T11:00:00.001001+01:00',
    quantity:'0.500',unit_price:'10.1250',vat_rate:'6.00'},
   {...line,id:workflowId(73),description:'Same instant fixture line',created_at:'2000-01-01T10:00:00.001001Z'},
  ])})
  assert.ok(!has(exact.tree,'data-finance-lines-unavailable'))
  assert.deepEqual(elements(exact.tree,node=>Boolean(node.props?.['data-finance-line'])).map(node=>node.props['data-finance-line']),
   [workflowId(72),workflowId(73),workflowId(74)])
  const empty=await render({original:rows([]),events:rows([]),admin_financial_payments:rows([]),admin_payment_reminders:rows([]),admin_financial_lines:rows([])})
  assert.ok(!has(empty.tree,'data-finance-catalogue-unavailable'))
  assert.ok(has(empty.tree,'data-original-invoices-empty'))
  assert.equal(findDraftCreate(empty.tree).canSave,true)
  const cappedDocs=Array.from({length:100},(_,index)=>({...doc,id:workflowId(index+500),document_number:'Batch '+index}))
  const capped=await render({documents:rows(cappedDocs),
   admin_financial_lines:rows([]),admin_financial_payments:rows([]),admin_payment_reminders:rows([]),
   upt_administration_document_balances:rows(cappedDocs.map(row=>({...balance,id:row.id}))),
   upt_administration_finance_summary:{...current.upt_administration_finance_summary,data:{...current.upt_administration_finance_summary.data,documents:'9223372036854775807'}},
  })
  assert.ok(!has(capped.tree,'data-finance-document-balance-unavailable'))
  assert.match(JSON.stringify(capped.tree),/Batch 99/)
  const recovered=await render()
  assert.match(JSON.stringify(recovered.tree),/Fixture invoice line.*Fixture reminder|Fixture reminder.*Fixture invoice line/)
  assert.ok(!has(recovered.tree,'data-finance-lines-unavailable'))
 }
})
