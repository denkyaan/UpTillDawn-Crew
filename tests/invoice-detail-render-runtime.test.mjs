import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const root=new URL('../',import.meta.url)
const file=new URL('app/(app)/portals/administration/modules/invoices/[id]/page.tsx',root).href
const wrapper=new URL('app/(app)/admin/management/invoices/[id]/page.tsx',root).href
const unavailable=new URL('components/administration/administration-unavailable.tsx',root).href
const observed=new Set([file,wrapper,unavailable])
const state='globalThis[Symbol.for("upt.invoice.detail.fixture")]',slot=Symbol.for('upt.invoice.detail.fixture')
const mocks={
 'next/link':'import {jsx} from '+JSON.stringify(import.meta.resolve('react/jsx-runtime'))+';export default ({prefetch,...props})=>jsx("a",props)',
 'next/navigation':'export function redirect(path){throw Error("REDIRECT:"+path)};export function notFound(){throw Error("NOT_FOUND")}',
 '@/lib/administration/page-access':'export const administrationPageAccess=async(mode)=>'+state+'.access(mode)',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL&&observed.has(decodeURI(context.parentURL))&&Object.hasOwn(mocks,id))return {
   url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true,
  }
  if(id.startsWith('@/')){
   const path=new URL(id.slice(2),root),tsx=new URL(path.href+'.tsx')
   if(observed.has(tsx.href))return next(tsx.href,context)
   return next(new URL(path.href+'.ts').href,context)
  }
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(!observed.has(decodeURI(url)))return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const [{default:Invoice},{default:AdminInvoice}]=await Promise.all([import(file),import(wrapper)]).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const invoiceId=id(1)
const doc={id:invoiceId,kind:'sales_invoice',status:'issued',document_number:'FIX-INVOICE-04',issue_date:'2030-01-03',due_date:null,
 net_amount:100,tax_amount:0,gross_amount:100,currency:'EUR',notes:'Fixture notes',original_invoice_id:null}
const payment={id:id(2),amount:18,paid_on:'2030-01-03',bank_reference:'Fixture bank entry',note:'Fixture settlement'}
const credit={id:id(3),document_number:'FIX-CREDIT-07',status:'issued',issue_date:'2030-01-04',gross_amount:7,currency:'EUR'}
const reminder={id:id(4),reminder_number:7,subject:'Fixture reminder',recipient_email:'fixture@example.invalid',status:'draft',created_at:'2030-01-04T20:00:00Z'}
const read=(data,count=Array.isArray(data)?data.length:null)=>({data,count,error:null})
const failed={data:null,count:null,error:{code:'timeout'}}
const normal={doc:read(doc),payment:read([payment]),credit:read([credit]),reminder:read([reminder])}
async function render({admin=false,locale='en',overrides={},access,selected=invoiceId}={}){
 const receipts={...normal,...overrides},reads=[]
 const db={from(table){
  const filters=[]
  let signal,single=false,range=null
  const q={
   select(...args){filters.push(['select',...args]);return q},
   eq(...args){filters.push(['eq',...args]);return q},
   in(...args){filters.push(['in',...args]);return q},
   order(...args){filters.push(['order',...args]);return q},
   limit(...args){filters.push(['limit',...args]);return q},
   range(from,to){range=[from,to];return q},
   retry(value){assert.equal(value,false);return q},
   abortSignal(value){signal=value;return q},
   maybeSingle(){single=true;return q},
   then(resolve,reject){
    assert.ok(signal instanceof AbortSignal)
    const name=table==='admin_financial_documents'?(single?'doc':'credit'):table==='admin_financial_payments'?'payment':'reminder'
    assert.ok(['admin_financial_documents','admin_financial_payments','admin_payment_reminders'].includes(table))
    reads.push({name,filters,range})
    const response=receipts[name]
    return Promise.resolve(typeof response==='function'?response(range):response).then(resolve,reject)
   },
  }
  return q
 }}
 globalThis[slot]={locale,access(mode){assert.equal(mode,'effective');return access??{ok:true,db,user:{role:'admin',realIsAdmin:true,isOwner:false,approved:true}}}}
 try{const view=await (admin?AdminInvoice:Invoice)({params:Promise.resolve({id:selected})});return {html:renderToStaticMarkup(view),reads}}
 finally{delete globalThis[slot]}
}

test('Original invoice detail does not call an incomplete reminder page an empty history',async()=>{
 for(const admin of [false,true]){
  const {html}=await render({admin,overrides:{reminder:read([],1)}})
  assert.match(html,/href=""[^>]*>Try again</)
  assert.match(html,/FIX-INVOICE-04/)
  assert.match(html,/Fixture bank entry/)
  assert.match(html,/FIX-CREDIT-07/)
  assert.doesNotMatch(html,/No reminder|Fixture reminder/)
 }
})

test('Original invoice details keep localized portal links and independently verified information across read failures',async()=>{
 const copies={nl:['Factuurdetails','Opnieuw proberen','Geen registraties'],en:['Invoice details','Try again','No records'],
  fr:['Détails de la facture','Réessayer','Aucun enregistrement'],de:['Rechnungsdetails','Erneut versuchen','Keine Einträge']}
 for(const admin of [false,true])for(const [locale,[title,retry,empty]] of Object.entries(copies)){
  const invoiceBase=admin?'/admin/management/invoices':'/portals/administration/modules/invoices'
  const finance=admin?'/admin/management/finance':'/portals/administration/finance'
  const options={admin,locale}
  const good=await render(options)
  assert.ok(good.html.includes(title))
  assert.ok(good.html.includes('href="'+invoiceBase+'"'))
  assert.ok(good.html.includes('href="'+finance+'"'))
  assert.equal(good.html.includes('href="'+invoiceBase+'/'+invoiceId+'/peppol"'),admin)
  assert.match(good.html,/FIX-INVOICE-04/)
  assert.match(good.html,/Fixture settlement/)
  assert.match(good.html,/FIX-CREDIT-07/)
  assert.match(good.html,/#7 · 2030-01-04/)
  assert.match(good.html,/aria-valuenow="25"/)
  for(const [name,hide] of [['reminder',/Fixture reminder/],['payment',/Fixture bank entry/],['credit',/FIX-CREDIT-07/]]){
   for(const receipt of [failed,{data:[]},read([],1),read([null])]){
    const {html}=await render({...options,overrides:{[name]:receipt}})
    assert.ok(html.includes('>'+retry+'</a>'))
    assert.match(html,/FIX-INVOICE-04/)
    assert.doesNotMatch(html,hide)
    if(name!=='payment')assert.match(html,/Fixture bank entry/)
    if(name!=='credit')assert.match(html,/FIX-CREDIT-07/)
    if(name!=='reminder')assert.match(html,/#7 · 2030-01-04/)
   }
  }
  const knownEmpty=await render({...options,overrides:{payment:read([]),credit:read([]),reminder:read([])}})
  assert.ok(knownEmpty.html.includes(empty))
  assert.doesNotMatch(knownEmpty.html,/href=""/)
  assert.match(knownEmpty.html,/aria-valuenow="0"/)
  const purchase=await render({...options,overrides:{doc:read({...doc,kind:'purchase_invoice'})}})
  assert.doesNotMatch(purchase.html,/href="[^"]+\/peppol"/)
 }
})

test('invoice detail reads safely beyond one backend page and withholds reconciliation if counts drift',async()=>{
 const paymentRows=Array.from({length:701},(_,n)=>({...payment,id:id(101+n),amount:'0.01'}))
 const creditRows=Array.from({length:605},(_,n)=>({...credit,id:id(1201+n),gross_amount:'0.02'}))
 const observe=(rows,range)=>range?read(rows.slice(range[0],range[1]+1),rows.length):read(rows.slice(0,100),rows.length)
 const options={admin:true,overrides:{payment:range=>observe(paymentRows,range),credit:range=>observe(creditRows,range)}}
 const exact=await render(options)
 assert.match(exact.html,/100 \/ 701/)
 assert.match(exact.html,/100 \/ 605/)
 assert.match(exact.html,/aria-valuenow="19"/)
 assert.match(exact.html,/80\.89 EUR/)
 assert.doesNotMatch(exact.html,/href=""/)
 for(const [kind,count] of [['payment',701],['credit',605]]){
  const tracked=exact.reads.filter(row=>row.name===kind)
  assert.deepEqual(tracked.map(row=>row.range),[null,[100,599],[600,count-1]])
  assert.ok(tracked.every(row=>row.filters.some(([operation,column])=>operation==='order'&&column==='id')))
 }
 for(const change of [
  rows=>read(rows.slice(0,-1),701), rows=>read(rows,700),
  rows=>read([{...rows[0],id:paymentRows[0].id},...rows.slice(1)],701),
 ]){
  const unknown=await render({...options,overrides:{...options.overrides,payment:range=>range?.[0]===600?change(paymentRows.slice(600)):observe(paymentRows,range)}})
  assert.match(unknown.html,/href=""[^>]*>Try again</)
  assert.match(unknown.html,/FIX-CREDIT-07/)
  assert.match(unknown.html,/Fixture bank entry/)
  assert.doesNotMatch(unknown.html,/aria-valuenow="19"|80\.89 EUR/)
 }
 const overCap=await render({...options,overrides:{payment:read(paymentRows.slice(0,100),1001),credit:read([])}})
 assert.deepEqual(overCap.reads.filter(row=>row.name==='payment').map(row=>row.range),[null])
 assert.doesNotMatch(overCap.html,/href=""|role="progressbar"/)
})

test('invoice detail keeps booking status distinct from payment evidence and leaves absent or unread invoices on correct recovery',async()=>{
 const partial=await render({overrides:{doc:read({...doc,status:'paid'})}})
 assert.match(partial.html,/role="alert"/)
 assert.match(partial.html,/75\.00 EUR/)
 const draft=await render({overrides:{doc:read({...doc,status:'draft'})}})
 assert.match(draft.html,/A payment or credit note was recorded while the invoice status does not allow it/)
 assert.doesNotMatch(draft.html,/role="progressbar"/)
 const currency=await render({overrides:{credit:read([{...credit,currency:'USD'}])}})
 assert.match(currency.html,/FIX-CREDIT-07/)
 assert.match(currency.html,/href=""[^>]*>Try again</)
 assert.doesNotMatch(currency.html,/role="progressbar"/)
 for(const admin of [false,true]){
  const missing=render({admin,overrides:{doc:read(null)}})
  await assert.rejects(missing,{message:'NOT_FOUND'})
  for(const input of [failed,{data:doc},read({...doc,id:id(90)})]){
   const {html,reads}=await render({admin,overrides:{doc:input}})
   assert.match(html,/href=""[^>]*>Try again</)
   assert.doesNotMatch(html,/Fixture notes/)
   assert.deepEqual(reads.map(row=>row.name),['doc'])
  }
 }
})

test('over-crediting without a payment does not show a cash overpayment',async()=>{
 const labels={
  nl:["Creditnota's overschrijden het factuurbedrag","Betalingen overschrijden resterend factuurbedrag","Overbetaling na creditnota's",'0,00 EUR','10,00 EUR'],
  fr:['Les notes de crédit dépassent le montant de la facture','Les paiements dépassent le solde après crédits','Trop-perçu après crédits','0,00 EUR','10,00 EUR'],
  en:['Credit notes exceed the invoice amount','Payments exceed the balance after credits','Overpayment after credits','0.00 EUR','10.00 EUR'],
  de:['Gutschriften übersteigen den Rechnungsbetrag','Zahlungen übersteigen den Saldo nach Gutschriften','Überzahlung nach Gutschriften','0,00 EUR','10,00 EUR'],
 }
 for(const admin of [false,true])for(const [locale,[creditWarning,paymentWarning,overpayment,zero,ten]] of Object.entries(labels)){
  const options={admin,locale}
  const grossExcess=read([{...credit,gross_amount:120}])
  const credited=await render({...options,overrides:{credit:grossExcess,payment:read([])}})
  assert.ok(credited.html.replaceAll("&#x27;","'").includes(creditWarning))
  assert.ok(!credited.html.includes(paymentWarning))
  const value=html=>html.replaceAll("&#x27;","'").split(overpayment+'</dt>')[1]?.match(/<dd class="font-semibold">([^<]+)<\/dd>/)?.[1]
  assert.equal(value(credited.html),zero)
  const paid=await render({...options,overrides:{credit:grossExcess,payment:read([{...payment,amount:10}])}})
  assert.ok(paid.html.replaceAll("&#x27;","'").includes(creditWarning))
  assert.ok(paid.html.includes(paymentWarning))
  assert.equal(value(paid.html),ten)
 }
})

test('invoice details distinguish approved credit, due state and missing, invalid or overpaid totals',async()=>{
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
 const states=[
  ['open with future due date',{due_date:'9999-12-31'}, {},'Not yet due', /aria-valuenow="25"/],
  ['open and overdue',{issue_date:'1999-12-01',due_date:'2000-01-01'}, {},'Days overdue', /aria-valuenow="25"/],
  ['due today',{due_date:today}, {},'Due today', /aria-valuenow="25"/],
  ['void with existing settlement',{status:'void',due_date:'2000-01-01'}, {},'invoice status does not allow it', /Closed/],
  ['no invoice total',{gross_amount:null}, {},'Invoice has no total amount', /Reconciliation unavailable/],
  ['negative legacy invoice total',{gross_amount:-5}, {},'Negative invoice amount', /Reconciliation unavailable/],
  ['unapproved credit does not reduce balance',{}, {credit:read([{...credit,status:'review'}])},'82.00 EUR', /aria-valuenow="18"/],
  ['void credit does not reduce balance',{}, {credit:read([{...credit,status:'void'}])},'82.00 EUR', /aria-valuenow="18"/],
  ['approved credit clears remaining amount',{}, {credit:read([{...credit,status:'approved',gross_amount:82}])},'Unpaid invoice fully settled', /aria-valuenow="100"/],
  ['raw payment exceeds total while credit read is unavailable',{}, {credit:failed,payment:read([{...payment,amount:120}])},'Payments exceed invoice amount', /Reconciliation unavailable/],
  ['payment amount is unconfirmed',{}, {payment:read([{...payment,amount:'18.001'}])},'Incomplete history', /href=""/],
  ['approved credit amount is unconfirmed',{}, {credit:read([{...credit,gross_amount:null}])},'Incomplete credit note list', /href=""/],
  ['unknown credit status prevents reconciliation',{}, {credit:read([{...credit,status:'unknown'}])},'Incomplete credit note list', /href=""/],
 ]
 for(const [name,patch,extra,expected,pattern] of states){
  const {html}=await render({overrides:{doc:read({...doc,...patch}),...extra}})
  assert.ok(html.includes(expected),name)
  assert.match(html,pattern,name)
  if(/unavailable|unconfirmed|unknown|legacy|no invoice|void with/.test(name))assert.doesNotMatch(html,/role="progressbar"/,name)
 }
 const {html}=await render({overrides:{
  payment:read([{...payment,bank_reference:null,note:null}]),
  credit:read([{...credit,document_number:null}]),
 }})
 for(const label of ['Bank reference','Document number'])assert.ok(html.includes(label+': —'))
})

test('Original due status separates confirmed settlement from past-due invoices and uncertain balances in both portals',async()=>{
 const copies={
  nl:['Vervallen','Dagen vervallen','Geen openstaand saldo','Afgesloten'],
  fr:['En retard','Jours de retard','Aucun solde restant','Clôturé'],
  en:['Overdue','Days overdue','No outstanding balance','Closed'],
  de:['Überfällig','Tage überfällig','Kein offener Saldo','Abgeschlossen'],
 }
 const due=document=>document.match(/<h2[^>]*>[^<]+<\/h2><dl[^>]*><div><dt[^>]*>[^<]+<\/dt><dd class="font-semibold">([^<]+)<\/dd><\/div><div><dt[^>]*>[^<]+<\/dt><dd class="font-semibold">#7 /)?.[1]
 for(const admin of [false,true])for(const [locale,[overdue,days,noBalance,closed]] of Object.entries(copies)){
  const past={...doc,issue_date:'1999-12-01',due_date:'2000-01-01'}
  const scenarios=[
   [past,{payment:read([{...payment,amount:93}])},noBalance],
   [past,{payment:read([]),credit:read([{...credit,gross_amount:100}])},noBalance],
   [past,{payment:read([{...payment,amount:92}])},overdue],
   [past,{payment:read([{...payment,amount:100}]),credit:failed},overdue],
   [{...past,status:'void'},{},closed],
   [{...past,status:'paid'},{},closed],
  ]
  for(const [record,extra,expected] of scenarios){
   const {html}=await render({admin,locale,overrides:{doc:read(record),...extra}})
   const label=due(html)
   assert.ok(label,locale)
   if(expected===overdue){
    assert.ok(label.startsWith(overdue+' · '),label)
    assert.ok(label.endsWith(' '+days),label)
   }else assert.equal(label,expected)
  }
 }
})

test('Original invoice details do not treat impossible reminder dates as accounting history',async()=>{
 const copies={nl:'Opnieuw proberen',en:'Try again',fr:'Réessayer',de:'Erneut versuchen'}
 for(const admin of [false,true])for(const [locale,retry] of Object.entries(copies)){
  const malformed=await render({admin,locale,overrides:{reminder:read([{...reminder,created_at:'2030-02-30T20:00:00Z'}])}})
  assert.ok(malformed.html.includes('>'+retry+'</a>'))
  assert.doesNotMatch(malformed.html,/#7 · 2030-02-30|Fixture reminder/)
  assert.match(malformed.html,/Fixture bank entry|Fixture settlement/)
  assert.match(malformed.html,/aria-valuenow="25"/)
  const valid=await render({admin,locale,overrides:{reminder:read([{...reminder,created_at:'2032-02-29T20:00:00.123456+01:00'}])}})
  assert.match(valid.html,/#7 · 2032-02-29/)
  assert.doesNotMatch(valid.html,/href=""/)
 }
})

test('Original invoice does not present an impossible or misordered reminder as the latest booking',async()=>{
 for(const admin of [false,true])for(const [locale,retry] of [['nl','Opnieuw proberen'],['fr','Réessayer'],['en','Try again'],['de','Erneut versuchen']]){
  const older={...reminder,id:id(15),reminder_number:6,subject:'Older fixture reminder',created_at:'2030-01-04T20:00:00.000001Z'}
  const newer={...reminder,subject:'Newer fixture reminder',created_at:'2030-01-04T21:00:00.000002+01:00'}
  for(const rows of [
   [{...newer,created_at:'2030-02-30T20:00:00Z'},older],
   [{...newer,created_at:'2030-01-04'},older],
   [older,newer],
  ]){
   const unconfirmed=await render({admin,locale,overrides:{reminder:read(rows)}})
   assert.ok(unconfirmed.html.includes('href=""'),locale)
   assert.ok(unconfirmed.html.includes('>'+retry+'</a>'),locale)
   assert.doesNotMatch(unconfirmed.html,/Newer fixture reminder|Older fixture reminder|#7 · 2030-/)
   assert.match(unconfirmed.html,/FIX-INVOICE-04/)
   assert.match(unconfirmed.html,/Fixture bank entry/)
   assert.match(unconfirmed.html,/FIX-CREDIT-07/)
  }
  const recovered=await render({admin,locale,overrides:{reminder:read([newer,older])}})
  assert.match(recovered.html,/#7 · 2030-01-04/)
  assert.match(recovered.html,/Newer fixture reminder.*Older fixture reminder/)
  assert.doesNotMatch(recovered.html,/href=""/)
  const tied=await render({admin,locale,overrides:{reminder:read([{...newer,created_at:older.created_at},older])}})
  assert.match(tied.html,/Newer fixture reminder/)
  assert.doesNotMatch(tied.html,/href=""/)
 }
})

test('Original invoice details do not present drafts or invoices in review as collectible today',async()=>{
 const labels={
  nl:['Concept','Ter controle','Vervalt vandaag','Nog niet vervallen','Geen vervaldatum'],
  fr:['Brouillon','À vérifier',"Échéance aujourd’hui",'Pas encore échu','Aucune échéance'],
  en:['Draft','In review','Due today','Not yet due','No due date'],
  de:['Entwurf','In Prüfung','Heute fällig','Noch nicht fällig','Kein Fälligkeitsdatum'],
 }
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
 const due=html=>html.match(/<h2[^>]*>[^<]+<\/h2><dl[^>]*><div><dt[^>]*>[^<]+<\/dt><dd class="font-semibold">([^<]+)<\/dd><\/div><div><dt[^>]*>[^<]+<\/dt><dd class="font-semibold">#7 /)?.[1]?.replaceAll('&#x27;','’')
 for(const admin of [false,true])for(const [locale,[draft,review,dueToday,notYet,noDue]] of Object.entries(labels)){
  for(const [status,date,expected] of [
   ['draft',today,draft],['review',today,review],
   ['draft',null,draft],['review','2000-01-03',review],
   ['approved',today,dueToday],['issued',today,dueToday],
   ['issued','9999-12-30',notYet],['issued',null,noDue],
  ]){
   const {html}=await render({admin,locale,overrides:{doc:read({...doc,status,due_date:date}),payment:read([]),credit:read([])}})
   assert.equal(due(html),expected,locale+' '+status+' '+date)
   assert.match(html,/FIX-INVOICE-04/)
   assert.match(html,/Fixture reminder/)
   assert.doesNotMatch(html,/href=""/)
  }
 }
})

test('invoice detail never presents an impossible payment date or unconfirmed reminder as a recorded fact',async()=>{
 for(const admin of [false,true])for(const locale of ['nl','en','fr','de']){
  for(const entry of [{...payment,paid_on:'2030-02-30'},{...payment,paid_on:null},{...payment,bank_reference:99},{...payment,amount:0}]){
   const {html}=await render({admin,locale,overrides:{payment:read([entry])}})
   assert.match(html,/href=""/)
   assert.doesNotMatch(html,/Fixture settlement|role="progressbar"/)
   assert.match(html,/FIX-CREDIT-07/)
   assert.match(html,/Fixture reminder/)
  }
  for(const entry of [{...reminder,reminder_number:10},{...reminder,subject:'  '},
   {...reminder,recipient_email:'not an email'},{...reminder,recipient_email:null},{...reminder,status:'unconfirmed'}]){
   const {html}=await render({admin,locale,overrides:{reminder:read([entry])}})
   assert.match(html,/href=""/)
   assert.doesNotMatch(html,/#7 ·|#10 ·|Fixture reminder/)
   assert.match(html,/Fixture settlement/)
   assert.match(html,/FIX-CREDIT-07/)
   assert.match(html,/role="progressbar"/)
  }
  const recovered=await render({admin,locale})
  assert.match(recovered.html,/Fixture settlement/)
  assert.match(recovered.html,/Fixture reminder/)
  assert.doesNotMatch(recovered.html,/href=""/)
 }
})

test('older totals with a zero payment cannot erase verified recent rows or confirm an incomplete balance',async()=>{
 const rows=Array.from({length:101},(_,index)=>({...payment,id:id(index+700),amount:0.01}))
 for(const admin of [true,false]){
  const paymentReceipt=amount=>range=>range?read([{id:rows[100].id,amount}],101):read(rows.slice(0,100),101)
  const failed=await render({admin,overrides:{payment:paymentReceipt(0)}})
  assert.match(failed.html,/Fixture settlement/)
  assert.match(failed.html,/Fixture reminder/)
  assert.match(failed.html,/href=""/)
  assert.doesNotMatch(failed.html,/role="progressbar"/)
  const fresh=await render({admin,overrides:{payment:paymentReceipt(0.01)}})
  assert.match(fresh.html,/role="progressbar"/)
  assert.doesNotMatch(fresh.html,/href=""/)
 }
})
