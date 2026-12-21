import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const root=new URL('../',import.meta.url)
const wrapperNames=['artists','automations','banking','contracts','documents','inventory','invoices','logistics','marketing','payroll','permits','reports','sponsors','ticketing']
const wrappers=Object.fromEntries(wrapperNames.map(name=>[name,new URL('app/(app)/admin/management/'+name+'/page.tsx',root).href]))
const shared=new URL('app/(app)/portals/administration/modules/[slug]/page.tsx',root).href
const officeNotifications=new URL('app/(app)/portals/administration/modules/notifications/page.tsx',root).href
const officeDocs=new URL('app/(app)/portals/administration/modules/documents/page.tsx',root).href
const officeInventory=new URL('app/(app)/portals/administration/modules/inventory/page.tsx',root).href
const officeAutomations=new URL('app/(app)/portals/administration/modules/automations/page.tsx',root).href
const officeEventModules=Object.fromEntries(['marketing','permits','ticketing','events','invoices','banking','logistics','sponsors','reports','artists','settings','staff'].map(name=>['office-'+name,new URL('app/(app)/portals/administration/modules/'+name+'/page.tsx',root).href]))
const choiceRetry=new URL('components/administration/event-choice-read-failure.tsx',root).href
const observed=new Set([shared,officeNotifications,officeDocs,officeInventory,officeAutomations,choiceRetry,...Object.values(wrappers),...Object.values(officeEventModules)])
const state='globalThis[Symbol.for("upt.admin.module.entry.fixture")]'
const slot=Symbol.for('upt.admin.module.entry.fixture')
const react=JSON.stringify(import.meta.resolve('react/jsx-runtime'))
const standIn=(component,markup)=>'import {jsx} from '+react+';export function '+component+'(props){'+markup+'}'
const defaultStandIn=(name,markup)=>standIn(name,markup)+';export default '+name
const ticketStandIn=(name,kind)=>defaultStandIn(name,'return jsx("output",{'+JSON.stringify('data-ticket-'+kind)+':props.events.map(row=>row.id).join("|")})')
const mocks={
 '@/app/(app)/notifications/page':defaultStandIn('NotificationPage','throw Error("Await the stub with search params")')+
  ';NotificationPage.scoped=true',
 '@/app/(app)/audit/page':'export default function AuditPage(){return null}',
 '@/components/administration/billing-profile':defaultStandIn('BillingProfile','return jsx("output",{"data-billing-state":props.failed?"retry":"ready"})'),
 '@/components/administration/office-admin-operation':standIn('OfficeAdminOperation','return jsx("output",{"data-workspace":props.back})'),
 '@/components/events/geoapify-place-fields':standIn('GeoapifyPlaceFields','return jsx("output",{"data-fixture-draft-address":props.defaultAddress,"data-fixture-draft-latitude":props.defaultLatitude})'),
 '@/components/administration/provider-mapping-manager':ticketStandIn('ProviderMappingManager','map'),
 '@/components/administration/ticket-import-preview':ticketStandIn('TicketImportPreview','import'),
 '@/components/administration/mapped-ticket-import-preview':ticketStandIn('MappedTicketImportPreview','mapped-import'),
 '@/components/administration/ticket-sales-overview':ticketStandIn('TicketSalesOverview','sales'),
 'next/link':'import {jsx} from '+react+';export default ({prefetch,...props})=>jsx("a",props)',
 'next/navigation':'export function redirect(path){throw Error("REDIRECT:"+path)};export function notFound(){throw Error("NOT_FOUND")}',
 'next/cache':'export function revalidatePath(){throw Error("no writes")}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/actions/uptilldawn':'export const markAllNotificationsRead=()=>{throw Error("no writes")}',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/lib/administration/access':'export const administrationAccess=async()=>({ok:true,user:'+state+'.actor,db:'+state+'.db})',
 '@/lib/portal-access-server':'export const currentPortalAssignments=async()=>{throw Error("signed Admin fixture must not read assignments")}',
 '@/lib/administration/integration-management-access':'export const integrationManagementAccess=async()=>({ok:false})',
 '@/components/crew/workplace-catalog-inventory':standIn('WorkplaceCatalogInventory','return jsx("output",{"data-workplace-catalog":props.items.length,children:props.workplaces.map(row=>row.name).join("|")})')+
  ';export const CatalogReadRetry=({description})=>description',
 '@/components/crew/event-documents-panel':standIn('EventDocumentsPanel','return jsx("output",{"data-document-event":props.eventId,children:props.workplaceOptions.map(item=>item.label).join("|")})'),
 '@/components/administration/operational-work-queue':defaultStandIn('OperationalWorkQueue','return jsx("output",{"data-case":props.caseId,"data-page":props.page,"data-status":props.statusFilter,"data-admin":props.adminTool,"data-queue":props.kind})'),
 '@/components/administration/payroll-download':standIn('PayrollDownload','return jsx("a",{href:"/api/administration/payroll/export?event="+props.event,children:props.children})'),
 '@/components/administration/verified-xlsx-download':standIn('VerifiedXlsxDownload','return jsx("a",{href:props.href,children:props.children})'),
 '@/components/administration/artist-contract-roster':standIn('ArtistContractRoster','return jsx("nav",{"data-contract-event":props.requestedEvent,children:[jsx("a",{href:props.clearHref,children:"Fixture clear"},1),jsx("a",{href:props.createHref(props.requestedEvent),children:"Fixture create"},2),jsx("a",{href:props.agreementHref('+state+'.booking,props.requestedEvent),children:"Fixture agreement"},3)]})'),
 '@/components/admin/external-services-readiness':standIn('ExternalServicesReadiness','return jsx("output",{"data-integration-admin":props.adminTool})'),
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL&&observed.has(decodeURI(context.parentURL))&&Object.hasOwn(mocks,id))return {
   url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true,
  }
  if(id.startsWith('@/')){
   const path=new URL(id.slice(2),root)
   for(const ext of ['.ts','.tsx']){
    const candidate=new URL(path.href+ext)
    if(existsSync(candidate)){
     // Real wrappers/shared render and checked calculations; suppress complex
     // independent child widgets not under test (they have separate suites).
     if(ext==='.tsx'&&!observed.has(decodeURI(candidate.href))&&id.startsWith('@/components/')){
      const name=id.split('/').at(-1).split('-').map(word=>word[0].toUpperCase()+word.slice(1)).join('')
      return {url:'data:text/javascript,'+encodeURIComponent('const '+name+'=()=>null;export {'+name+'};export default '+name),shortCircuit:true}
     }
     return next(candidate.href,context)
    }
   }
  }
  if(id.startsWith('../')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.tsx',context.parentURL)
   if(observed.has(decodeURI(candidate.href)))return next(candidate.href,context)
  }
  if(id.startsWith('@/components/'))return {url:'data:text/javascript,export default ()=>null',shortCircuit:true}
  if(id.startsWith('@/'))throw Error('Missing fixture import: '+id)
  return next(id,context)
 },
 load(url,context,next){
  if(!observed.has(decodeURI(url)))return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const pages={}
try{
 for(const [name,url] of Object.entries({...wrappers,...officeEventModules,shared,officeNotifications,officeDocs,officeInventory,officeAutomations}))pages[name]=await import(url)
}finally{hook.deregister()}

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,invoice,material,booking,caseId,contact]=[1,2,3,4,5,6,7,8].map(id)
const stamp='2030-01-03T19:00:00Z'
const eventRow={id:event,name:'Fixture event',status:'published',start_at:stamp}
const ack=(data,count=Array.isArray(data)?data.length:null)=>({data,count,error:null})
const failed={data:null,count:null,error:{code:'timeout'}}
const office={id:actor,approved:true,realIsAdmin:true,isOwner:false,role:'admin',account_blocked:false}

const standard={
 events:ack([eventRow]),'events:exact':ack(eventRow),workplace_catalog:ack([]),workplace_catalog_items:ack([]),
 workplaces:ack([{id:workplace,name:'Fixture workplace',event_id:event}]),
 admin_financial_documents:ack([{id:invoice,kind:'purchase_invoice',status:'draft',gross_amount:25,document_number:'FIX-2040',currency:'EUR',issue_date:'2030-01-03',due_date:'2030-02-01'}]),
 admin_artist_bookings:ack([{id:booking,artist_name:'Fixture artist',status:'enquiry',event_id:event,performance_at:stamp,follow_up_at:stamp}]),
 admin_counterparties:ack([{id:contact,name:'Fixture supplier',kind:'supplier'}]),
 admin_financial_payments:ack([]),admin_payment_reminders:ack([]),upt_administration_inventory_discrepancy_summary:ack([]),
 inventory_items:filters=>ack([{id:material,name:'Fixture material',event_id:event,missing_quantity:0,damaged_quantity:0}],
  (filters.find(([method])=>method==='range')?.[1]??0)+1),
 inventory_movements:ack([{id:id(60),created_at:stamp}]),
 admin_automation_runs:ack([]),timesheets:ack([]),tasks:ack([]),
}
async function render(name,locale='en',params={},overrides={}){
 const reads=[]
 const source={...standard,...overrides}
 const db={from(table){
  let single=false
  const filters=[]
  let signal
  const settle=()=>{
   const head=filters.some(([method,,options])=>method==='select'&&options?.head===true)
   const key=head&&Object.hasOwn(source,table+':head')?table+':head':single&&table==='events'?'events:exact':table==='events'&&Object.hasOwn(source,'events:labels')&&filters.some(([method])=>method==='in')?'events:labels':table
   assert.ok(Object.hasOwn(source,key),key)
   reads.push({key,filters,signal})
   const response=source[key]
   return Promise.resolve(typeof response==='function'?response(filters):response)
  }
  const q={
   select(...args){filters.push(['select',...args]);return q},
   eq(...args){filters.push(['eq',...args]);return q},
   not(...args){filters.push(['not',...args]);return q},
   in(...args){filters.push(['in',...args]);return q},
   ilike(...args){filters.push(['ilike',...args]);return q},
   gte(...args){filters.push(['gte',...args]);return q},
   lt(...args){filters.push(['lt',...args]);return q},
   lte(...args){filters.push(['lte',...args]);return q},
   order(...args){filters.push(['order',...args]);return q},
   range(...args){filters.push(['range',...args]);return q},
   limit(...args){filters.push(['limit',...args]);return q},
   retry(value){assert.equal(value,false);return q},
   abortSignal(value){assert.ok(value instanceof AbortSignal);signal=value;return q},
   maybeSingle(){single=true;return q},
   then(resolve,reject){return settle().then(resolve,reject)},
  }
  return q
 },rpc(table){return this.from(table)}}
 globalThis[slot]={locale,actor:office,booking,db}
 try {
  const view=await pages[name].default(params===null?{}:{searchParams:Promise.resolve(params)})
  return {html:renderToStaticMarkup(view),reads}
 }finally{delete globalThis[slot]}
}

test('document entry shows its existing localized same-page retry until the workplace collection is confirmed',async()=>{
 for(const locale of ['nl','en','fr','de'])for(const name of ['documents','officeDocs']){
  for(const observation of [failed,{data:[]},{data:null,error:null},ack([{id:workplace,name:'Fixture workplace',event_id:id(90)}])]){
   const {html}=await render(name,locale,{event},{workplaces:observation})
   assert.match(html,/href=""/,name)
   assert.doesNotMatch(html,/data-document-event=/,name)
  }
  const confirmed=await render(name,locale,{event})
  assert.match(confirmed.html,new RegExp('data-document-event="'+event+'">Fixture workplace'))
  const knownEmpty=await render(name,locale,{event},{workplaces:ack([])})
  assert.match(knownEmpty.html,new RegExp('data-document-event="'+event+'"></output>'))
 }
})

test('all 14 Original Admin-native module entries render actual localized content and keep the Admin back link',async t=>{
 const textByTool={
  artists:['DJ-boekingsregister','DJ booking register','Registre des réservations DJ','DJ-Buchungsregister'],
  automations:['Automatische deadlineopvolging','Automatic deadline tracking','Suivi automatique des échéances','Automatische Fristüberwachung'],
  banking:['Betalingen en herinneringen','Payments and reminders','Paiements et rappels','Zahlungen und Mahnungen'],
  documents:['Eventdocumenten en bijlagen','Event documents and attachments','Documents d’événement et pièces jointes','Veranstaltungsdokumente und Anhänge'],
  inventory:['Filter op evenement','Filter by event','Filtrer par événement','Nach Veranstaltung filtern'],
  invoices:['Facturenregister','Invoice register','Registre des factures','Rechnungsregister'],
  logistics:['Inventarisbewegingen','Inventory movements','Mouvements de stock','Lagerbewegungen'],
  marketing:['Promotiebeheer','Promotion management','Gestion de la promotion','Promotion verwalten'],
  payroll:['Payroll-export van goedgekeurde uren','Approved hours for payroll export','Export des heures approuvées pour la paie','Genehmigte Stunden für Lohnexport'],
  permits:['Evenementen voor vergunningen','Events for permits','Événements pour les permis','Veranstaltungen für Genehmigungen'],
  reports:['werkstaten in deze steekproef','timesheets in this sample','feuilles dans cet échantillon','Arbeitszeitnachweise in dieser Stichprobe'],
  sponsors:['Relatieregister','Relationship register','Registre des relations','Kontaktregister'],
  ticketing:['Recente evenementen voor ticketopvolging','Recent events for ticket tracking','Événements récents pour le suivi des billets','Aktuelle Veranstaltungen zur Ticketverfolgung'],
 }
 const requiredReads={
  artists:'admin_artist_bookings',automations:'admin_automation_runs',banking:'admin_financial_payments',
  documents:'workplaces',inventory:'inventory_items',invoices:'admin_financial_documents',logistics:'inventory_movements',
  marketing:'events',payroll:'events',permits:'events',reports:'timesheets',sponsors:'admin_counterparties',ticketing:'events',
 }
 for(const name of wrapperNames)await t.test(name,async()=>{
  for(const [index,locale] of ['nl','en','fr','de'].entries()){
   const {html,reads}=await render(name,locale,{event})
   assert.equal(pages[name].dynamic,'force-dynamic')
   assert.match(html,/href="\/admin"/,locale)
   assert.doesNotMatch(html,/href="\/portals\/administration/,locale)
   assert.ok(html.includes(name==='contracts'?'Fixture agreement':textByTool[name][index]),name+' '+locale)
   if(requiredReads[name])assert.ok(reads.some(row=>row.key===requiredReads[name]),name+' '+locale)
  }
 })
})

test('Admin contract callbacks, case filters and document finance links preserve their native workspaces',async()=>{
 for(const locale of ['nl','en','fr','de']){
  const contracts=await render('contracts',locale,{event})
  assert.match(contracts.html,/href="\/admin\/management\/contracts"/)
  assert.ok(contracts.html.includes('/admin/management/artists/new?contract=1&amp;event='+event))
  assert.ok(contracts.html.includes('artists=agreement&amp;booking='+booking))
  assert.ok(contracts.html.includes('data-contract-event="'+event+'"'))
  for(const [name,target] of [['logistics','/admin/management/inventory'],['permits',null]]){
   const {html}=await render(name,locale,{page:'3',case:caseId,status:'open'})
   assert.ok(html.includes('data-case="'+caseId+'" data-page="3" data-status="open" data-admin="true" data-queue="'+name+'"'))
   if(target)assert.ok(html.includes('href="'+target+'"'))
  }
  for(const [name,target] of [['documents','/admin/management/finance'],['officeDocs','/portals/administration/finance']]){
   const {html}=await render(name,locale,{event})
   assert.ok(html.includes('href="'+target+'"'))
  }
 }
})

test('Admin invoice, inventory and banking keep filters and sibling data when a read needs retry',async()=>{
 for(const locale of ['nl','en','fr','de']){
  const invoiceQuery={invoiceKind:'purchase_invoice',invoiceNumber:'FIX-2040',invoicePage:'2',invoiceSort:'amount_desc'}
  const latest=await render('invoices',locale,{}, {})
  assert.ok(latest.html.includes('href="/admin/management/invoices/'+invoice+'"'))
  assert.match(latest.html,/FIX-2040/)
  const invoiceMissing=await render('invoices',locale,invoiceQuery,{admin_financial_documents:failed})
  assert.ok(invoiceMissing.html.includes('href="/admin/management/invoices?invoiceKind=purchase_invoice&amp;invoiceNumber=FIX-2040&amp;invoiceSort=amount_desc&amp;invoicePage=2"'))
  assert.ok(invoiceMissing.reads[0].filters.some(([method,from,to])=>method==='range'&&from===50&&to===99))
  const stock=await render('inventory',locale,{event,page:'2'})
  assert.ok(stock.html.includes('href="/admin/management/inventory?page=1&amp;event='+event+'"'))
  assert.match(stock.html,/Fixture material/)
  assert.match(stock.html,/data-inventory-summary-unavailable/)
  const unknown=await render('inventory',locale,{event},{inventory_items:failed})
  assert.match(unknown.html,/data-inventory-records-unavailable/)
  assert.doesNotMatch(unknown.html,/Fixture material/)
  const payment=await render('banking',locale,{},{
   admin_financial_payments:failed,
   admin_payment_reminders:ack([{id:id(70),status:'draft',subject:'Fixture reminder',recipient_email:'fixture@example.invalid'}]),
  })
  assert.match(payment.html,/href="\/admin\/management\/finance"/)
  assert.match(payment.html,/data-payment-summary-count="payments"[^>]*>—</)
  assert.match(payment.html,/data-payment-summary-count="reminders"[^>]*>1</)
  assert.match(payment.html,/href=""/)
 }
})

test('Admin documents resolve a known older event separately and confirm every assigned workplace page',async()=>{
 const others=Array.from({length:501},(_,n)=>({id:id(200+n),name:'Fixture workplace '+n,event_id:event}))
 for(const name of ['documents','officeDocs']){
  const older=await render(name,'en',{event},{
   events:ack([]),workplaces:filters=>{
    const [,from,to]=filters.find(([method])=>method==='range')
    return ack(others.slice(from,to+1),501)
   },
  })
  assert.match(older.html,/Fixture workplace 500/)
  const captured=older.reads.filter(row=>row.key==='workplaces')
  assert.deepEqual(captured.map(row=>row.filters.find(([method])=>method==='range')),[['range',0,499],['range',500,999]])
  assert.ok(older.reads.some(row=>row.key==='events:exact'))
  for(const receipt of [failed,{data:eventRow},ack({...eventRow,id:id(90)}),ack({...eventRow,name:''})]){
   const unknown=await render(name,'en',{event},{events:ack([]),'events:exact':receipt})
   assert.match(unknown.html,/href=""[^>]*>Try again</)
   assert.doesNotMatch(unknown.html,/The selected event is unavailable/)
   assert.ok(!unknown.reads.some(row=>row.key==='workplaces'))
  }
  const gone=await render(name,'en',{event},{events:ack([]),'events:exact':ack(null)})
  assert.match(gone.html,/The selected event is unavailable/)
  assert.doesNotMatch(gone.html,/data-document-event=/)
 }
})

const summary=(total,groups)=>ack({total_items:String(total),groups})
const group=(eventId,count,name='Fixture summary')=>({event_id:eventId,event_name:name,items:String(count),missing:'4',damaged:'2'})
const stockRow=(n,eventId=event)=>({id:id(n),name:'Fixture stock '+n,event_id:eventId,missing_quantity:0,damaged_quantity:0})
const manyEvents=Array.from({length:101},(_,index)=>({id:id(210+index),name:'Fixture option '+index}))
test('confirmed selected older event is a real option in the large catalogue and stays selected after pagination',async()=>{
 const options={events:ack(manyEvents),'events:exact':ack(eventRow),'events:labels':ack([eventRow])}
 for(const name of ['inventory','officeInventory']){
  const {html}=await render(name,'en',{event,page:'2'},options)
  assert.ok(html.includes('<option value="'+event+'" selected="">Fixture event</option>'))
  assert.match(html,/data-inventory-event-picker/)
  assert.match(html,/Fixture option 100/)
 }
})

test('verified lookahead cannot disappear just because aggregate inventory counts are stale',async()=>{
 const materials=Array.from({length:101},(_,n)=>stockRow(520+n))
 for(const name of ['inventory','officeInventory']){
  const {html}=await render(name,'en',{event},{
   inventory_items:ack(materials),
   upt_administration_inventory_discrepancy_summary:summary(100,[group(event,100)]),
  })
  const base=name==='inventory'?'/admin/management/inventory':'/portals/administration/modules/inventory'
  assert.ok(html.includes('href="'+base+'?page=2&amp;event='+event+'"'))
  assert.match(html,/data-inventory-summary-unavailable/)
  assert.match(html,/Fixture stock 619/)
  assert.doesNotMatch(html,/Fixture stock 620|Fixture summary/)
 }
})

test('Original inventory keeps localized, scoped navigation for the large picker and exact older event recovery',async()=>{
 const texts={
  nl:['Opnieuw proberen','Geen records gevonden.','Dit evenement is niet beschikbaar.'],
  en:['Try again','No records found.','This event is unavailable.'],
  fr:['Réessayer','Aucun enregistrement trouvé.','Cet événement n’est pas disponible.'],
  de:['Erneut versuchen','Keine Einträge gefunden.','Diese Veranstaltung ist nicht verfügbar.'],
 }
 for(const name of ['inventory','officeInventory'])for(const [locale,[retry,empty,unknownEvent]] of Object.entries(texts)){
  const base=name==='inventory'?'/admin/management/inventory':'/portals/administration/modules/inventory'
  const inventoryEventOptions={events:ack(manyEvents),'events:exact':ack(eventRow),'events:labels':ack([eventRow])}
  const scoped=await render(name,locale,{event,page:'3'},inventoryEventOptions)
  assert.ok(scoped.html.includes('action="'+base+'"'))
  assert.ok(scoped.html.includes('href="'+base+'?page=2&amp;event='+event+'"'))
  assert.ok(scoped.html.includes('href="'+base+'?event='+event+'" aria-current="page"'))
  assert.deepEqual(scoped.reads.filter(row=>row.key==='events:exact').map(row=>row.filters.find(([kind])=>kind==='eq')),[['eq','id',event]])
  for(const scopeReceipt of [failed,{data:eventRow},ack(null),ack({...eventRow,name:'  '})]){
   const missing=await render(name,locale,{event},{...inventoryEventOptions,'events:exact':scopeReceipt})
   assert.equal(missing.html.includes(unknownEvent),scopeReceipt.data===null&&scopeReceipt.error===null)
   if(scopeReceipt.data!==null||scopeReceipt.error!==null){
    assert.ok(missing.html.includes(retry),locale)
    assert.match(missing.html,/href=""/)
   }
   assert.doesNotMatch(missing.html,/Fixture material/)
   assert.ok(!missing.reads.some(query=>query.key==='inventory_items'))
  }
  const confirmedEmpty=await render(name,locale,{event},{inventory_items:ack([]),upt_administration_inventory_discrepancy_summary:summary(0,[])})
  assert.ok(confirmedEmpty.html.includes(empty))
  assert.doesNotMatch(confirmedEmpty.html,/data-inventory-summary-unavailable|page=2/)
  for(const observation of [failed,{data:[]},ack([{...stockRow(200),name:''}])]){
   const missing=await render(name,locale,{event},{inventory_items:observation,upt_administration_inventory_discrepancy_summary:summary(1,[group(event,1)])})
   assert.match(missing.html,/data-inventory-records-unavailable/)
   assert.ok(!missing.html.includes(empty))
   assert.match(missing.html,/Fixture summary/)
  }
 }
})

test('inventory groups, page totals, scoped labels and material rows survive independent read failures',async()=>{
 for(const name of ['inventory','officeInventory']){
  const base=name==='inventory'?'/admin/management/inventory':'/portals/administration/modules/inventory'
  const foreignEvent=id(490)
  const materials=Array.from({length:101},(_,index)=>stockRow(800+index,index===99?null:foreignEvent))
  const options={inventory_items:ack(materials),
   'events:labels':ack([{id:foreignEvent,name:'Fixture event label from current rows'}]),
   upt_administration_inventory_discrepancy_summary:summary(101,[group(foreignEvent,100,null),group(null,1,null)]),
  }
  const good=await render(name,'en',{},options)
  assert.match(good.html,/Discrepancies by event/)
  assert.match(good.html,/Not linked to an event/)
  assert.match(good.html,/Unknown event/)
  assert.match(good.html,/Fixture event label from current rows/)
  assert.match(good.html,/101 items/)
  assert.ok(good.html.includes('href="'+base+'?page=2"'))
  assert.doesNotMatch(good.html,/Fixture stock 900|data-inventory-summary-unavailable/)
  const split=await render(name,'en',{},{
   ...options,'events:labels':{data:[{id:foreignEvent,name:'Unconfirmed fixture label'}]},
   upt_administration_inventory_discrepancy_summary:{data:options.upt_administration_inventory_discrepancy_summary.data},
  })
  assert.match(split.html,/Event details unavailable/)
  assert.match(split.html,/Fixture stock 899/)
  assert.ok(split.html.includes('href="'+base+'?page=2"'))
  assert.doesNotMatch(split.html,/Unconfirmed fixture label|101 items/)
  const unknown=await render(name,'en',{},{
   ...options,'events:labels':ack([]),upt_administration_inventory_discrepancy_summary:summary(1,[group(foreignEvent,1)]),
  })
  assert.match(unknown.html,/Unknown event/)
  assert.match(unknown.html,/data-inventory-summary-unavailable/)
  const contradictory=await render(name,'en',{event},{
   upt_administration_inventory_discrepancy_summary:summary(1,[group(foreignEvent,1,'Wrong summary')]),
  })
  assert.match(contradictory.html,/data-inventory-summary-unavailable/)
  assert.doesNotMatch(contradictory.html,/Wrong summary/)
 }
})

test('standard Administration catalog uses its own localized return path, including a catalog transport retry',async()=>{
 for(const [locale,listError] of [['nl','Standaardinventaris kon niet worden geladen.'],['en','Standard inventory could not be loaded.'],
  ['fr','Impossible de charger le stock de référence.'],['de','Das Standardinventar konnte nicht geladen werden.']]){
  const normal=await render('officeInventory',locale,{scope:'standard'},{
   workplace_catalog:ack([{id:workplace,name:'Fixture standard workplace'}]),workplace_catalog_items:ack([{id:material}]),
  })
  assert.match(normal.html,/href="\/portals\/administration\/sales\?tab=register&amp;scope=template"/)
  assert.match(normal.html,/data-workplace-catalog="1">Fixture standard workplace/)
  const partial=await render('officeInventory',locale,{scope:'standard'},{workplace_catalog_items:failed})
  assert.ok(partial.html.includes(listError))
  assert.doesNotMatch(partial.html,/data-workplace-catalog=/)
 }
})

test('both automation portals localize open follow-up work and do not accept completed work in that queue',async()=>{
 const labels={
  nl:['Niet gestart','In uitvoering','Mislukt','2 meldingen','Geen taken gevonden.','Nog geen uitvoeringen geregistreerd.'],
  fr:['Non commencé','En cours','Échec','2 notifications','Aucune tâche.','Aucune exécution enregistrée.'],
  en:['Not started','In progress','Failed','2 notifications','No tasks found.','No runs recorded yet.'],
  de:['Nicht begonnen','In Bearbeitung','Fehlgeschlagen','2 Meldungen','Keine Aufgaben gefunden.','Noch keine Ausführungen erfasst.'],
 }
 const pending={id:id(61),title:'Open warehouse file',status:'not_started'}
 const moving={id:id(62),title:'Verify stock count',status:'in_progress'}
 const completed={id:id(63),title:'Completed duplicate work',status:'completed'}
 const runs=ack([
  {id:id(64),completed_at:stamp,delivered:0,error_code:'XX000'},
  {id:id(65),completed_at:'2030-01-03T19:00:00.123456+00:00',delivered:2,error_code:null},
 ])
 for(const name of ['automations','officeAutomations'])for(const [locale,copy] of Object.entries(labels)){
  const success=await render(name,locale,{},{
   tasks:filters=>ack(filters.some(([method,field])=>method==='in'&&field==='status')?[pending,moving]:[pending,moving,completed]),
   admin_automation_runs:runs,
  })
  for(const sentence of copy.slice(0,4))assert.ok(success.html.includes(sentence),sentence)
  assert.doesNotMatch(success.html,/Completed duplicate work|not_started|in_progress|Invalid Date/)
  const taskRead=success.reads.find(read=>read.key==='tasks')
  assert.deepEqual(taskRead.filters.find(([method])=>method==='in'),['in','status',['not_started','in_progress']])
  assert.ok(taskRead.signal instanceof AbortSignal)
  assert.doesNotMatch(success.html,/href=""/)
  const empty=await render(name,locale)
  for(const sentence of copy.slice(4))assert.ok(empty.html.includes(sentence),sentence)
  for(const response of [failed,ack([completed]),{data:[],count:null}]){
   const tasksUnavailable=await render(name,locale,{},{tasks:response,admin_automation_runs:runs})
   assert.match(tasksUnavailable.html,/role="alert"/)
   assert.match(tasksUnavailable.html,/href=""/)
   assert.doesNotMatch(tasksUnavailable.html,/Completed duplicate work|Open warehouse file/)
   assert.ok(tasksUnavailable.html.includes(copy[3]))
  }
  const historyUnavailable=await render(name,locale,{},{tasks:ack([pending]),admin_automation_runs:failed})
  assert.match(historyUnavailable.html,/Open warehouse file/)
  assert.match(historyUnavailable.html,/href=""/)
  assert.ok(!historyUnavailable.html.includes(copy[5]))
 }
})

test('payroll event export keeps exact 100-row navigation in the Admin portal',async()=>{
 const events=Array.from({length:101},(_,index)=>({id:id(index+800),name:'Payroll event '+(index+1)}))
 for(const locale of ['nl','fr','en','de']){
  const first=await render('payroll',locale,{page:'1'},{events:ack(events)})
  assert.match(first.html,/href="\/admin\/management\/payroll\?page=2"/)
  assert.doesNotMatch(first.html,/Payroll event 101|href="\/portals\/administration/)
  assert.equal((first.html.match(/Payroll event \d+ · CSV/g)||[]).length,100)
  assert.deepEqual(first.reads[0].filters.find(([method])=>method==='range'),['range',0,100])
  const second=await render('payroll',locale,{page:'2'},{events:ack([events.at(-1)],101)})
  assert.match(second.html,/Payroll event 101 · CSV/)
  assert.match(second.html,/href="\/admin\/management\/payroll\?page=1"/)
  assert.doesNotMatch(second.html,/\?page=3/)
  assert.deepEqual(second.reads[0].filters.find(([method])=>method==='range'),['range',100,200])
  const empty=await render('payroll',locale,{page:'2'},{events:ack([])})
  assert.match(empty.html,/href="\/admin\/management\/payroll\?page=1"/)
  assert.doesNotMatch(empty.html,/\.csv|role="alert"/i)
  const unavailable=await render('payroll',locale,{page:'2'},{events:failed})
  assert.match(unavailable.html,/role="alert"/)
  assert.match(unavailable.html,/href=""/)
  assert.doesNotMatch(unavailable.html,/\?page=1/)
 }
})

test('Marketing and permits distinguish unavailable event summaries from confirmed empty and loaded results',async()=>{
 const labels={
  nl:['Evenementen konden niet worden geladen.','Geen evenementen gevonden.'],
  fr:['Impossible de charger les événements.','Aucun événement.'],
  en:['Unable to load events.','No events found.'],
  de:['Veranstaltungen konnten nicht geladen werden.','Keine Veranstaltungen gefunden.'],
 }
 for(const moduleName of ['marketing','permits'])for(const name of [moduleName,'office-'+moduleName]){
  const summary=receipt=>({events:filters=>filters.some(([m,,columns])=>m==='select'&&columns?.count==='exact')?ack([eventRow]):receipt})
  for(const [locale,[unavailable,empty]] of Object.entries(labels)){
   for(const receipt of [failed,{data:null,error:null},{data:[]},ack([{...eventRow,name:' '}]),ack([eventRow,eventRow])]){
    const {html}=await render(name,locale,{},summary(receipt))
    assert.ok(html.includes(unavailable),name+' reports unconfirmed event summary')
    assert.match(html,/href=""/)
    assert.ok(!html.includes(empty))
   }
   const noEvents=await render(name,locale,{},summary(ack([])))
   assert.ok(noEvents.html.includes(empty))
   assert.doesNotMatch(noEvents.html,/href=""/)
   const loaded=await render(name,locale,{},summary(ack([eventRow])))
   assert.match(loaded.html,/Fixture event/)
   assert.ok(!loaded.html.includes(empty))
   const exactRead=loaded.reads.find(read=>read.key==='events'&&read.filters.find(([m,,columns])=>m==='select'&&columns?.count==='exact')===undefined)
   assert.ok(exactRead.signal instanceof AbortSignal)
   assert.deepEqual(exactRead.filters.filter(([method])=>method==='order').at(-1),['order','id'])
  }
 }
})

test('ticketing keeps its independent sales read but never enables pickers from an invalid event catalog',async()=>{
 const events=Array.from({length:501},(_,index)=>({...eventRow,id:id(3000+index),name:'Configured event '+(index+1)}))
 for(const name of ['ticketing','office-ticketing'])for(const locale of ['nl','en','fr','de']){
  for(const receipt of [failed,{data:[],count:0},ack([{...eventRow,name:' '}]),ack([{...eventRow,status:null}]),
   ack([{...eventRow,id:'unconfirmed'}]),ack([eventRow],2)]){
   const unavailable=await render(name,locale,{},{events:receipt})
   assert.match(unavailable.html,/href=""/)
   assert.match(unavailable.html,/data-ticket-sales=""/)
   assert.doesNotMatch(unavailable.html,/data-ticket-(?:map|import|mapped-import)=/)
  }
  const noEvents=await render(name,locale,{},{events:ack([])})
  assert.doesNotMatch(noEvents.html,/href=""/)
  for(const kind of ['map','import','mapped-import','sales'])assert.ok(noEvents.html.includes('data-ticket-'+kind+'=""'))
  const sources={events:filters=>{
   const [,from,to]=filters.find(([method])=>method==='range')
   return ack(events.slice(from,to+1),501)
  }}
  const valid=await render(name,locale,{},sources)
  assert.deepEqual(valid.reads.filter(read=>read.key==='events').map(read=>read.filters.find(([method])=>method==='range')),[['range',0,499],['range',500,999]])
  for(const kind of ['map','import','mapped-import','sales']){
   assert.match(valid.html,new RegExp('data-ticket-'+kind+'="[^"]*'+events.at(-1).id+'"'))
  }
  assert.match(valid.html,/Configured event 50</)
  assert.doesNotMatch(valid.html,/Configured event 51</)
 }
})

test('Administration event drafts preserve ordinary pending edits without trusting partial location fields',async()=>{
 const labels={
  nl:['Het gekozen concept kon niet worden geladen.','Dit concept is niet beschikbaar.','Geen evenementen gevonden.'],
  fr:['Impossible de charger le brouillon sélectionné.','Ce brouillon est indisponible.','Aucun événement.'],
  en:['Unable to load the selected draft.','This draft is unavailable.','No events found.'],
  de:['Der gewählte Entwurf konnte nicht geladen werden.','Dieser Entwurf ist nicht verfügbar.','Keine Veranstaltungen gefunden.'],
 }
 const pending={...eventRow,id:id(81),name:'Fixture draft',status:'draft',created_by:actor,end_at:'2030-01-03T22:00:00Z',
  venue:'Fixture Hall',address:'Fixture street 15',latitude:0,longitude:10}
 const other={...pending,id:id(82),status:'published',name:'Fixture other event'}
 const {address:unsentAddress,...partial}=pending
 assert.ok(unsentAddress)
 const management=await render('office-events','en',{view:'management'})
 assert.match(management.html,/data-workspace="events"/)
 assert.deepEqual(management.reads,[])
 const register=await render('office-events','en',null,{events:ack([pending])})
 assert.match(register.html,/name="event_id"/)
 for(const [locale,[unavailable,missing,empty]] of Object.entries(labels)){
  const fields={draft:pending.id}
  const bad=await render('office-events',locale,fields,{events:ack([partial,other]),'events:exact':ack(partial)})
  assert.ok(bad.html.includes(unavailable),locale)
  assert.match(bad.html,/href=""/)
  assert.match(bad.html,/Fixture other event/)
  assert.doesNotMatch(bad.html,/name="event_id"|data-fixture-draft-address=/)
  const notSelected=await render('office-events',locale,{create:'1'},{events:ack([partial,other])})
  assert.match(notSelected.html,new RegExp('href="\\?draft='+pending.id))
  assert.doesNotMatch(notSelected.html,/name="event_id"/)
  assert.match(notSelected.html,/id="administration-event-draft" open=""/)
  const recovered=await render('office-events',locale,fields,{events:ack([partial,other]),'events:exact':ack(pending)})
  assert.match(recovered.html,/data-fixture-draft-address="Fixture street 15" data-fixture-draft-latitude="0"/)
  assert.match(recovered.html,/name="event_id"/)
  assert.equal((recovered.html.match(/Fixture draft<\/span>/g)||[]).length,1)
  assert.deepEqual(recovered.reads.map(read=>read.key),['events','events:exact'])
  for(const exact of [failed,{data:pending},{data:null},ack({...pending,latitude:null}),
   ack({...pending,start_at:'2030-02-30T00:00:00Z'}),ack({...pending,id:id(83)})]){
   const noWrite=await render('office-events',locale,fields,{events:ack([other]),'events:exact':exact})
   assert.ok(noWrite.html.includes(unavailable),locale)
   assert.match(noWrite.html,/Fixture other event/)
   assert.doesNotMatch(noWrite.html,/name="event_id"/)
  }
  const exactMissing=await render('office-events',locale,fields,{events:ack([]),'events:exact':ack(null)})
  assert.ok(exactMissing.html.includes(missing),locale)
  assert.ok(exactMissing.html.includes(empty),locale)
  assert.doesNotMatch(exactMissing.html,/href=""/)
  const locationCleared={...pending,venue:null,address:null,latitude:null,longitude:null}
  const listed=await render('office-events',locale,fields,{events:ack([locationCleared])})
  assert.deepEqual(listed.reads.map(read=>read.key),['events'])
  assert.match(listed.html,/name="event_id"/)
  assert.doesNotMatch(listed.html,/href=""/)
  const readUnavailable=await render('office-events',locale,fields,{events:failed,'events:exact':ack(pending)})
  assert.match(readUnavailable.html,/href=""/)
  assert.match(readUnavailable.html,/name="event_id"/)
  assert.doesNotMatch(readUnavailable.html,/Fixture other event/)
 }
})

test('invoice register treats ordinary invoice separators as literal and keeps selected filters through paging',async()=>{
 const options={invoiceKind:'sales_invoice',invoiceStatus:'issued',invoiceNumber:'  FIX_2040  ',invoiceFrom:'2020-01-01',
  invoiceTo:'2030-01-31',invoiceOverdue:'1',invoiceSort:'issued_desc',invoicePage:'2'}
 const records=Array.from({length:50},(_,i)=>({...standard.admin_financial_documents.data[0],id:id(4100+i),kind:'sales_invoice',
  status:'issued',document_number:'FIX_2040-'+i,issue_date:'2022-01-03',due_date:'2022-02-01'}))
 const localized={nl:'Geen facturen gevonden.',fr:'Aucune facture.',en:'No invoices found.',de:'Keine Rechnungen gefunden.'}
 for(const name of ['invoices','office-invoices'])for(const [locale,empty] of Object.entries(localized)){
  const source={admin_financial_documents:filters=>filters.some(([method,column,value])=>
   method==='ilike'&&column==='document_number'&&value==='%FIX\\_2040%')?ack(records,123):ack([],0)}
  const {html,reads}=await render(name,locale,options,source)
  assert.match(html,/FIX_2040-49/)
  const register=reads.find(read=>read.key==='admin_financial_documents')
  for(const entry of [['eq','kind','sales_invoice'],['eq','status','issued'],['ilike','document_number','%FIX\\_2040%'],
   ['gte','issue_date','2020-01-01'],['lte','issue_date','2030-01-31'],['in','status',['approved','issued']],
   ['order','issue_date',{ascending:false,nullsFirst:false}],['order','id',{ascending:true}],['range',50,99]]){
   assert.ok(register.filters.some(filter=>JSON.stringify(filter)===JSON.stringify(entry)),JSON.stringify(entry))
  }
  assert.match(register.filters.find(([method,field])=>method==='lt'&&field==='due_date')[2],/^\d{4}-\d{2}-\d{2}$/)
  const base=name==='invoices'?'/admin/management/invoices':'/portals/administration/modules/invoices'
  assert.ok(html.includes('href="'+base+'/'+records[0].id+'"'))
  for(const target of [1,3]){
   assert.ok(html.includes('href="'+base+'?invoiceKind=sales_invoice&amp;invoiceStatus=issued&amp;invoiceNumber=FIX_2040&amp;invoiceFrom=2020-01-01&amp;invoiceTo=2030-01-31&amp;invoiceOverdue=1&amp;invoiceSort=issued_desc&amp;invoicePage='+target+'"'))
  }
  const rejected=await render(name,locale,options,{admin_financial_documents:{data:[],count:0}})
  assert.match(rejected.html,/data-invoice-register-unavailable/)
  assert.match(rejected.html,/invoicePage=2/)
  assert.ok(!rejected.html.includes(empty))
  const confirmedEmpty=await render(name,locale,options,{admin_financial_documents:ack([],0)})
  assert.ok(confirmedEmpty.html.includes(empty))
  assert.doesNotMatch(confirmedEmpty.html,/data-invoice-register-unavailable/)
 }
})

test('finance register sorting and group totals reflect the real visible invoice page',async()=>{
 const purchase=standard.admin_financial_documents.data[0]
 const data=[{...purchase,document_number:null,issue_date:null,due_date:null,currency:null,gross_amount:'12.50'},
  {...purchase,id:id(4301),status:'review',gross_amount:'1.40'},
  {...purchase,id:id(4302),status:'paid',kind:'sales_invoice',currency:'USD',gross_amount:'20.00'},
  {...purchase,id:id(4303),status:'void',kind:'sales_invoice',currency:'USD',gross_amount:'2.00'}]
 for(const name of ['invoices','office-invoices']){
  for(const [sort,column,ascending] of [
   ['due_asc','due_date',true],['due_desc','due_date',false],['issued_desc','issue_date',false],
   ['amount_desc','gross_amount',false],['amount_asc','gross_amount',true],
   ['unexpected','due_date',true],
  ]){
   const {html,reads}=await render(name,'en',{invoiceSort:sort,invoicePage:'not-a-page'},{admin_financial_documents:ack(data)})
   assert.match(html,/Visible total \(EUR\): 13\.90/)
   assert.match(html,/Visible total \(USD\): 22\.00/)
   for(const label of ['Draft invoices','Pending review','Paid invoices','Cancelled invoices','Without invoice number','Without invoice date']){
    assert.ok(html.includes(label+': 1'),label)
   }
   for(const currency of ['EUR','USD'])assert.match(html,new RegExp(currency))
   const register=reads.find(read=>read.key==='admin_financial_documents')
   assert.deepEqual(register.filters.filter(([method])=>method==='order'),[
    ['order',column,{ascending,nullsFirst:false}],['order','id',{ascending:true}],
   ])
   assert.deepEqual(register.filters.find(([method])=>method==='range'),['range',0,49])
  }
 }
})

test('banking samples remain independent and never substitute zero for an unavailable payment or reminder list',async()=>{
 const payments=Array.from({length:11},(_,i)=>({id:id(4400+i),amount:'104.75',paid_on:'2030-01-03'}))
 const reminders=Array.from({length:11},(_,i)=>({id:id(4450+i),status:'approved',subject:'Fixture reminder '+i,recipient_email:'fixture@example.invalid'}))
 for(const name of ['banking','office-banking'])for(const locale of ['nl','en','fr','de']){
  const shown=async(p,r)=>render(name,locale,{},{
   admin_financial_payments:p,admin_payment_reminders:r,
  })
  const populated=await shown(ack(payments),ack(reminders))
  assert.match(populated.html,/data-payment-summary-count="payments"[^>]*>11</)
  assert.match(populated.html,/data-payment-summary-count="reminders"[^>]*>11</)
  assert.match(populated.html,/Fixture reminder 9/)
  assert.doesNotMatch(populated.html,/Fixture reminder 10|data-qa-control="work-queue-summary-retry"/)
  const missing=await shown(failed,ack(reminders))
  assert.match(missing.html,/data-qa-control="work-queue-summary-retry"/)
  assert.match(missing.html,/data-payment-summary-count="payments"[^>]*>—</)
  assert.match(missing.html,/Fixture reminder 9/)
  const missingReminders=await shown(ack(payments),{data:[]})
  assert.match(missingReminders.html,/data-qa-control="work-queue-summary-retry"/)
  assert.match(missingReminders.html,/data-payment-summary-count="reminders"[^>]*>—</)
  assert.match(missingReminders.html,/104[.,]75/)
  const empty=await shown(ack([]),ack([]))
  assert.match(empty.html,/data-payment-summary-count="reminders"[^>]*>0</)
  assert.doesNotMatch(empty.html,/data-qa-control="work-queue-summary-retry"/)
  assert.match(empty.html,name==='banking'?/href="\/admin\/management\/finance"/:/href="\/portals\/administration\/finance"/)
 }
})

test('same-portal logistics and reporting distinguish confirmed zero and available samples from outages',async()=>{
 for(const item of [
  {slug:'logistics',key:'inventory_movements',row:{id:id(4500)},empty:'No inventory movements found.',loaded:'1 recent movements available'},
  {slug:'reports',key:'timesheets',row:{id:id(4501),status:'approved'},empty:'0 timesheets in this sample',loaded:'1 timesheets in this sample'},
 ])for(const name of [item.slug,'office-'+item.slug]){
  const missing=await render(name,'en',{},{[item.key]:failed})
  assert.match(missing.html,/role="alert"/)
  assert.match(missing.html,/href=""/)
  assert.ok(!missing.html.includes(item.empty))
  const confirmed=await render(name,'en',{},{[item.key]:ack([item.row])})
  assert.ok(confirmed.html.includes(item.loaded))
  assert.doesNotMatch(confirmed.html,/href=""/)
  const empty=await render(name,'en',{},{[item.key]:ack([])})
  assert.ok(empty.html.includes(item.empty))
  assert.doesNotMatch(empty.html,/href=""/)
  if(item.slug==='logistics'){
   const prefix=name==='logistics'?'/admin/management/':'/portals/administration/modules/'
   assert.ok(confirmed.html.includes('href="'+prefix+'inventory"'))
  }
 }
})

test('relationship register keeps role labels, 100-row navigation and same-page retry within either portal',async()=>{
 const rows=Array.from({length:101},(_,i)=>({id:id(4600+i),name:'Fixture relationship '+i,
  kind:['customer','supplier','both','other'][i%4]}))
 for(const name of ['sponsors','office-sponsors']){
  const base=name==='sponsors'?'/admin/management/sponsors':'/portals/administration/modules/sponsors'
  const first=await render(name,'en',{page:'2'},{admin_counterparties:ack(rows)})
  assert.match(first.html,/Customer/)
  assert.match(first.html,/Supplier/)
  assert.match(first.html,/Customer and supplier/)
  assert.match(first.html,/Unknown type/)
  assert.match(first.html,/Fixture relationship 99</)
  assert.doesNotMatch(first.html,/Fixture relationship 100</)
  assert.ok(first.html.includes('href="'+base+'?page=3"'))
  assert.ok(first.html.includes('href="'+base+'"'))
  const unavailable=await render(name,'en',{page:'2'},{admin_counterparties:failed})
  assert.match(unavailable.html,/Unable to load relationships/)
  assert.ok(unavailable.html.includes('href="'+base+'?page=2"'))
  assert.doesNotMatch(unavailable.html,/Fixture relationship|No relationships on this page/)
  const empty=await render(name,'en',{page:'2'},{admin_counterparties:ack([])})
  assert.match(empty.html,/No relationships on this page/)
  assert.ok(empty.html.includes('href="'+base+'"'))
 }
})

test('artist follow-up and performance pages remain useful independently, with exact scoped navigation',async()=>{
 const artist={...standard.admin_artist_bookings.data[0]}
 const bookings=Array.from({length:31},(_,i)=>({...artist,id:id(5100+i),artist_name:'Fixture booking '+i,
  event_id:i===0?null:event,performance_at:i===0?null:'2030-07-07T18:35:12.123456+01:00'}))
 const followUps=Array.from({length:101},(_,i)=>({...artist,id:id(5200+i),artist_name:'Fixture follow-up '+i,
  follow_up_at:i===0?'2000-07-07T18:35:12Z':'9999-12-01T18:35:12Z'}))
 const copy={
  nl:['Boekingen konden niet worden geladen.','Opvolgingen konden niet worden geladen.','Achterstallig','Gepland'],
  fr:['Impossible de charger les réservations.','Impossible de charger les suivis.','En retard','Planifié'],
  en:['Bookings could not be loaded.','Follow-ups could not be loaded.','Overdue','Scheduled'],
  de:['Buchungen konnten nicht geladen werden.','Nachverfolgungen konnten nicht geladen werden.','Überfällig','Geplant'],
 }
 for(const name of ['artists','office-artists'])for(const [locale,labels] of Object.entries(copy)){
  const [bookError,followError,late,planned]=labels
  const base=name==='artists'?'/admin/management/artists':'/portals/administration/modules/artists'
  const params={event,bookingPage:'2',followUpPage:'3'}
  const replies=(b,f)=>({admin_artist_bookings:filters=>(
   filters.some(([op,field])=>op==='not'&&field==='follow_up_at')?f:b)})
  const rich=await render(name,locale,params,replies(ack(bookings),ack(followUps)))
  assert.match(rich.html,/Fixture booking 29</)
  assert.match(rich.html,/Fixture follow-up 99</)
  assert.doesNotMatch(rich.html,/Fixture booking 30<|Fixture follow-up 100</)
  assert.ok(rich.html.includes(late))
  assert.ok(rich.html.includes(planned))
  assert.ok(rich.html.includes('href="'+base+'?event='+event+'&amp;bookingPage=3&amp;followUpPage=3"'))
  assert.ok(rich.html.includes('href="'+base+'?event='+event+'&amp;bookingPage=2&amp;followUpPage=4"'))
  assert.deepEqual(rich.reads.filter(r=>r.key==='admin_artist_bookings').map(r=>r.filters.find(([method])=>method==='range')),[
   ['range',30,60],['range',200,300],
  ])
  const noBooking=await render(name,locale,params,replies({data:[]},ack(followUps)))
  assert.ok(noBooking.html.includes(bookError))
  assert.ok(!noBooking.html.includes(followError))
  assert.match(noBooking.html,/Fixture follow-up 99</)
  const noFollow=await render(name,locale,params,replies(ack(bookings),ack([{...followUps[0],follow_up_at:'2030-02-31T12:00:00Z'}])))
  assert.ok(noFollow.html.includes(followError))
  assert.ok(!noFollow.html.includes(bookError))
  assert.match(noFollow.html,/Fixture booking 29</)
  assert.doesNotMatch(noFollow.html,/Fixture follow-up 0/)
 }
})

test('Settings keeps confirmed assignment states and billing available when the optional staff labels cannot load',async()=>{
 const labels={
  nl:['Roltoewijzingen konden niet worden geladen.','Geen roltoewijzingen gevonden.','Goedgekeurd','In afwachting','Ingetrokken'],
  fr:['Impossible de charger les rôles.','Aucune attribution.','Approuvé','En attente','Révoqué'],
  en:['Unable to load role assignments.','No role assignments found.','Approved','Pending','Revoked'],
  de:['Rollenzuweisungen konnten nicht geladen werden.','Keine Rollenzuweisungen gefunden.','Genehmigt','Ausstehend','Widerrufen'],
 }
 const assignments=[{id:id(5301),user_id:id(5401),approved:true,revoked_at:null},{id:id(5302),user_id:id(5402),approved:false,revoked_at:null},
  {id:id(5303),user_id:id(5403),approved:true,revoked_at:stamp}]
 for(const params of [{platform:'1'},{audit:'1'}]){
  const redirectView=await render('office-settings','en',params)
  assert.match(redirectView.html,/data-workspace="settings"/)
  assert.deepEqual(redirectView.reads,[])
 }
 for(const [locale,[unavailable,empty,...statuses]] of Object.entries(labels)){
  for(const roles of [failed,{data:[]},ack([{...assignments[0],approved:null}]),ack([assignments[0],assignments[0]])]){
   const awaiting=await render('office-settings',locale,{billing:'error'},{
    portal_role_assignments:roles,upt_visible_operational_profiles:()=>{throw Error('must not fetch unconfirmed names')},
   })
   assert.match(awaiting.html,/data-billing-state="retry"/)
   assert.ok(awaiting.html.includes(unavailable))
   assert.ok(!awaiting.html.includes(empty))
   assert.match(awaiting.html,/href=""/)
   assert.ok(!awaiting.reads.some(query=>query.key==='upt_visible_operational_profiles'))
  }
  const knownEmpty=await render('office-settings',locale,{},{
   portal_role_assignments:ack([]),upt_visible_operational_profiles:()=>{throw Error('must not fetch empty names')},
  })
  assert.ok(knownEmpty.html.includes(empty))
  assert.ok(!knownEmpty.html.includes(unavailable))
  for(const lookup of [()=>Promise.reject(Error('Fixture interrupted connection')),failed,ack([{id:assignments[0].user_id,full_name:'Fixture administrator'}])]){
   const loaded=await render('office-settings',locale,{},{
    portal_role_assignments:ack(assignments),upt_visible_operational_profiles:lookup,
   })
   for(const status of statuses)assert.ok(loaded.html.includes(status),status)
   assert.doesNotMatch(loaded.html,/Fixture interrupted connection/)
   assert.match(loaded.html,/data-billing-state="ready"/)
   assert.match(loaded.html,lookup?.data!==undefined&&Array.isArray(lookup.data)?/Fixture administrator/:new RegExp(assignments[0].user_id))
  }
 }
})

test('Documents retains the loaded event paperwork when its separate finance register is unavailable',async()=>{
 const names={
  nl:['Financiële gegevens konden niet worden geladen.','Geen financiële documenten gevonden.'],
  fr:['Impossible de charger les données financières.','Aucun document financier.'],
  en:['Unable to load financial records.','No financial documents found.'],
  de:['Finanzdaten konnten nicht geladen werden.','Keine Finanzdokumente gefunden.'],
 }
 const clean={...standard.admin_financial_documents.data[0],gross_amount:null,due_date:null}
 for(const name of ['documents','officeDocs'])for(const [locale,[unavailable,empty]] of Object.entries(names)){
  for(const financial of [{data:[]},failed,ack([{...clean,kind:null}]),ack([{...clean,due_date:'2030-02-31'}]),ack([clean,clean])]){
   const page=await render(name,locale,{event},{admin_financial_documents:financial})
   assert.ok(page.html.includes(unavailable))
   assert.match(page.html,/href=""/)
   assert.match(page.html,/Fixture workplace/)
   assert.ok(!page.html.includes(empty))
  }
  const confirmed=await render(name,locale,{event},{admin_financial_documents:ack([clean])})
  assert.match(confirmed.html,/Fixture workplace/)
  assert.match(confirmed.html,/purchase_invoice · draft/)
  assert.match(confirmed.html,/— · —/)
  assert.ok(!confirmed.html.includes(unavailable))
  const noDocs=await render(name,locale,{event},{admin_financial_documents:ack([])})
  assert.ok(noDocs.html.includes(empty))
  assert.doesNotMatch(noDocs.html,/href=""/)
 }
})

test('Original inventory verifies the exact lookahead window and returns from a vanished page without walking empty pages',async()=>{
 const copies={nl:['Geen records gevonden.','Opnieuw proberen'],en:['No records found.','Try again'],
  fr:['Aucun enregistrement trouvé.','Réessayer'],de:['Keine Einträge gefunden.','Erneut versuchen']}
 const materials=Array.from({length:101},(_,index)=>stockRow(2000+index))
 for(const name of ['inventory','officeInventory'])for(const [locale,[empty,retry]] of Object.entries(copies)){
  const base=name==='inventory'?'/admin/management/inventory':'/portals/administration/modules/inventory'
  const first={event,page:'1'}, totals=summary(104,[group(event,104)])
  const show=await render(name,locale,first,{inventory_items:ack(materials,104),upt_administration_inventory_discrepancy_summary:totals})
  assert.match(show.html,/Fixture stock 2099/)
  assert.doesNotMatch(show.html,/Fixture stock 2100|data-inventory-records-unavailable/)
  assert.ok(show.html.includes('href="'+base+'?page=2&amp;event='+event+'"'))
  const query=show.reads.find(read=>read.key==='inventory_items')
  assert.ok(query.filters.some(([method,,options])=>method==='select'&&options?.count==='exact'))
  assert.ok(query.filters.some(([method,from,to])=>method==='range'&&from===0&&to===100))
  for(const receipt of [ack([],104),ack(materials.slice(0,100),104),ack(materials.slice(0,1),null),
   ack(materials,100),ack([],Infinity),ack([], -1)]){
   const bad=await render(name,locale,first,{inventory_items:receipt,upt_administration_inventory_discrepancy_summary:totals})
   assert.match(bad.html,/data-inventory-records-unavailable/)
   assert.ok(bad.html.includes('href=""'))
   assert.ok(bad.html.includes('>'+retry+'</a>'))
   assert.ok(!bad.html.includes(empty))
   assert.doesNotMatch(bad.html,/Fixture stock /)
   assert.match(bad.html,/Fixture summary/)
  }
  const last=await render(name,locale,{event,page:'2'},{inventory_items:ack(materials.slice(0,4),104),
   upt_administration_inventory_discrepancy_summary:totals})
  assert.match(last.html,/Fixture stock 2003/)
  assert.ok(last.html.includes('href="'+base+'?page=1&amp;event='+event+'"'))
  assert.ok(!last.html.includes('?page=3'))
  const removed=await render(name,locale,{event,page:'9999'},{inventory_items:ack([],104),
   upt_administration_inventory_discrepancy_summary:totals})
  assert.ok(removed.html.includes(empty))
  assert.ok(removed.html.includes('href="'+base+'?page=2&amp;event='+event+'"'))
  assert.ok(!removed.html.includes('?page=9998'))
  const trulyEmpty=await render(name,locale,{event,page:'2'},{inventory_items:ack([],0),
   upt_administration_inventory_discrepancy_summary:summary(0,[])})
  assert.ok(trulyEmpty.html.includes(empty))
  assert.ok(trulyEmpty.html.includes('href="'+base+'?page=1&amp;event='+event+'"'))
 }
})

test('Original inventory restores a valid scoped page only after an exact empty-range confirmation',async()=>{
 const outside={status:416,data:null,count:null,error:{code:'PGRST103'}}
 const cases=[['inventory','/admin/management/inventory'],['officeInventory','/portals/administration/modules/inventory']]
 for(const [name,path] of cases)for(const locale of ['nl','en','fr','de'])for(const scope of [null,event]){
  const params={page:'4',...(scope?{event:scope}:{})}
  const scoped=reads=>reads.filter(read=>read.key.startsWith('inventory_items'))
  const check=(receipt,count)=>render(name,locale,params,{inventory_items:receipt,'inventory_items:head':count})
  const recovered=await check(outside,{status:200,data:null,error:null,count:104})
  const [get,head]=scoped(recovered.reads)
  assert.ok(head)
  assert.equal(get.signal,head.signal)
  assert.ok(head.filters.some(([method,,options])=>method==='select'&&options?.head===true&&options?.count==='exact'))
  assert.deepEqual(head.filters.filter(([method])=>method==='eq'),scope?[['eq','event_id',scope]]:[])
  assert.equal(head.filters.some(([method])=>method==='range'),false)
  assert.ok(recovered.html.includes('href="'+path+'?page=2'+(scope?'&amp;event='+scope:'')+'"'),locale)
  assert.doesNotMatch(recovered.html,/data-inventory-records-unavailable|page=3/)
  for(const count of [301,null,-1,1.5]){
   const uncertain=await check(outside,{status:200,data:null,error:null,count})
   assert.match(uncertain.html,/data-inventory-records-unavailable/)
   assert.match(uncertain.html,/href=""/)
   assert.doesNotMatch(uncertain.html,/\?page=2/)
  }
  const ordinaryFailure=await check({...outside,status:503},()=>assert.fail('HEAD only follows exact out-of-range errors'))
  assert.equal(scoped(ordinaryFailure.reads).length,1)
  assert.match(ordinaryFailure.html,/data-inventory-records-unavailable/)
 }
})

test('Original Documents never opens an empty picker and restores the current portal after the event catalogue recovers',async()=>{
 const labels={
  nl:['Geen evenementen beschikbaar voor documenten.','Open documenten'],
  fr:['Aucun événement disponible pour les documents.','Ouvrir les documents'],
  en:['No events are available for documents.','Open documents'],
  de:['Keine Veranstaltungen für Dokumente verfügbar.','Dokumente öffnen'],
 }
 for(const name of ['documents','officeDocs'])for(const [locale,[emptyLabel,button]] of Object.entries(labels)){
  const empty=await render(name,locale,{}, {events:ack([])})
  assert.ok(empty.html.includes(emptyLabel),locale)
  assert.ok(!empty.html.includes(button),locale)
  assert.doesNotMatch(empty.html,/select name="event"|href=""/)
  assert.ok(!empty.reads.some(read=>read.key==='workplaces'))
  const interrupted=await render(name,locale,{}, {events:failed})
  assert.match(interrupted.html,/href=""/)
  assert.ok(!interrupted.html.includes(emptyLabel),locale)
  assert.ok(!interrupted.html.includes(button),locale)
  const recovered=await render(name,locale,{event})
  assert.ok(!recovered.html.includes(emptyLabel),locale)
  assert.ok(recovered.html.includes(button),locale)
  assert.match(recovered.html,/select name="event"|Fixture workplace/)
  assert.match(recovered.html,/Fixture workplace/)
  assert.doesNotMatch(recovered.html,/href=""/)
  const older=await render(name,locale,{event},{events:ack([]),'events:exact':ack(eventRow)})
  assert.ok(!older.html.includes(emptyLabel),locale)
  assert.match(older.html,/Fixture workplace/)
  assert.deepEqual(older.reads.filter(read=>read.key.startsWith('events')).map(read=>read.key),['events','events:exact'])
 }
})

test('Original Inventory uses confirmed catalogue labels beyond visible shortcuts and retries only unresolved event names',async()=>{
 const labels={
  nl:['Evenementgegevens niet beschikbaar','Onbekend evenement'],
  fr:['Données événement indisponibles','Événement inconnu'],
  en:['Event details unavailable','Unknown event'],
  de:['Veranstaltungsdaten nicht verfügbar','Unbekannte Veranstaltung'],
 }
 const listed=manyEvents.at(-1),missing=id(480)
 const records=[{...stockRow(4801,listed.id),name:'Catalogue-labelled material'},{...stockRow(4802,missing),name:'Material with missing event label'}]
 for(const name of ['inventory','officeInventory'])for(const [locale,[unavailable,unknown]] of Object.entries(labels)){
  const options={events:ack(manyEvents),inventory_items:ack(records),upt_administration_inventory_discrepancy_summary:summary(2,[group(listed.id,1,listed.name),group(missing,1,'Missing event')])}
  const interrupted=await render(name,locale,{}, {...options,'events:labels':failed})
  assert.ok(interrupted.html.includes(unavailable),locale)
  assert.match(interrupted.html,/data-inventory-event-labels-retry[^>]*>[^<]*</)
  assert.match(interrupted.html,new RegExp('Catalogue-labelled material.*?'+listed.name+'</span>'))
  assert.match(interrupted.html,/Material with missing event label/)
  assert.deepEqual(interrupted.reads.filter(r=>r.key==='events:labels').map(r=>r.filters.find(([kind])=>kind==='in')),[['in','id',[missing]]])
  const absent=await render(name,locale,{}, {...options,'events:labels':ack([])})
  assert.ok(absent.html.includes(unknown),locale)
  assert.doesNotMatch(absent.html,/data-inventory-event-labels-retry/)
  const fresh=await render(name,locale,{}, {...options,'events:labels':ack([{id:missing,name:'Confirmed event label'}])})
  assert.match(fresh.html,/Material with missing event label.*?Confirmed event label/)
  assert.doesNotMatch(fresh.html,/data-inventory-event-labels-retry/)
  const confirmed=await render(name,locale,{}, {...options,inventory_items:ack(records.slice(0,1)),
   upt_administration_inventory_discrepancy_summary:summary(1,[group(listed.id,1,listed.name)]),'events:labels':failed})
  assert.match(confirmed.html,new RegExp('Catalogue-labelled material.*?'+listed.name+'</span>'))
  assert.ok(!confirmed.reads.some(r=>r.key==='events:labels'))
 }
})

test('Original payroll refuses short event windows and returns from a vanished page to the last verified page',async()=>{
 const events=Array.from({length:101},(_,index)=>({id:id(index+1900),name:'Payroll scope '+(index+1)}))
 for(const [name,route] of [['payroll','/admin/management/payroll'],['office-staff','/portals/administration/modules/staff']]){
  for(const [locale,emptyText] of [['nl','Geen evenementen op deze pagina.'],['fr','Aucun événement sur cette page.'],['en','No events on this page.'],['de','Keine Veranstaltungen auf dieser Seite.']]){
   const page=async (receipt,value)=>render(name,locale,{page:value},{events:receipt})
   for(const receipt of [{data:[],count:0},{data:[],count:null,error:null},ack([],102),ack(events.slice(0,100),101),
    ack([events[0],{...events[0],id:events[0].id.toUpperCase()}],2)]){
    const interrupted=await page(receipt,'1')
    assert.match(interrupted.html,/role="alert"/)
    assert.match(interrupted.html,/href=""/)
    assert.doesNotMatch(interrupted.html,/Payroll scope|page=2|payroll\/export/)
   }
   const first=await page(ack(events),'1')
   assert.ok(first.html.includes('href="'+route+'?page=2"'),locale)
   assert.doesNotMatch(first.html,/Payroll scope 101/)
   assert.match(first.html,/Payroll scope 100/)
   assert.ok(first.reads[0].filters.some(([method,columns,options])=>method==='select'&&columns==='id,name'&&options?.count==='exact'))
   const tail=await page(ack([events.at(-1)],101),'2')
   assert.match(tail.html,/Payroll scope 101/)
   assert.doesNotMatch(tail.html,/role="alert"|page=3/)
   const vanished=await page(ack([],101),'9999')
   assert.ok(vanished.html.includes(emptyText),locale)
   assert.ok(vanished.html.includes('href="'+route+'?page=2"'),locale)
   assert.doesNotMatch(vanished.html,/page=9998|role="alert"|payroll\/export/)
  }
 }
})

test('Original payroll handles the actual 416 vanished offset through one bounded exact HEAD confirmation',async()=>{
 const outOfRange={data:null,count:null,status:416,error:{code:'PGRST103',message:'Requested range not satisfiable'}}
 const head=count=>({data:null,error:null,status:200,count})
 for(const [name,route] of [['payroll','/admin/management/payroll'],['office-staff','/portals/administration/modules/staff']]){
  for(const [locale,emptyText] of [['nl','Geen evenementen op deze pagina.'],['fr','Aucun événement sur cette page.'],['en','No events on this page.'],['de','Keine Veranstaltungen auf dieser Seite.']]){
   const page=(receipt,headReceipt,value='2')=>render(name,locale,{page:value},{events:receipt,'events:head':headReceipt})
   const restored=await page(outOfRange,head(101),'9999')
   assert.ok(restored.html.includes(emptyText),locale)
   assert.ok(restored.html.includes('href="'+route+'?page=2"'),locale)
   assert.doesNotMatch(restored.html,/role="alert"|page=9998|payroll\/export/)
   assert.deepEqual(restored.reads.map(row=>row.key),['events','events:head'])
   const [get,confirmation]=restored.reads
   assert.equal(get.signal,confirmation.signal,'Use one bounded read budget')
   assert.ok(confirmation.filters.some(([method,,options])=>method==='select'&&options?.head===true&&options?.count==='exact'))
   assert.ok(!confirmation.filters.some(([method])=>method==='range'))
   for(const count of [0,100]){
    const empty=await page(outOfRange,head(count))
    assert.ok(empty.html.includes(emptyText),locale)
    assert.ok(empty.html.includes('href="'+route+'?page=1"'),locale)
   }
   for(const receipt of [head(101),head(null),head(-1),head(1.5),{data:null,count:10},
    {...head(10),error:{code:'connection'}},()=>Promise.reject(Error('Fixture interrupted count'))]){
    const unresolved=await page(outOfRange,receipt)
    assert.match(unresolved.html,/role="alert"/)
    assert.match(unresolved.html,/href=""/)
    assert.doesNotMatch(unresolved.html,/page=1|payroll\/export/)
    assert.deepEqual(unresolved.reads.map(row=>row.key),['events','events:head'])
   }
   for(const [receipt,value] of [[outOfRange,'1'],[{...outOfRange,status:400},'2'],
    [{...outOfRange,error:{code:'other'}},'2'],[{...outOfRange,status:undefined},'2']]){
    const unresolved=await page(receipt,()=>assert.fail('Only exact out-of-range responses may do a HEAD confirmation'),value)
    assert.match(unresolved.html,/role="alert"/)
    assert.deepEqual(unresolved.reads.map(row=>row.key),['events'])
   }
  }
 }
})


test('Administration static and legacy module inboxes route the same bookmarks to one scoped renderer',async()=>{
 globalThis[slot]={locale:'nl',actor:office,db:{from:()=>assert.fail('Inbox wrapper must not run a second notification query')}}
 try{
  for(const [input,expected] of [
   [{},{page:undefined,view:undefined}],
   [{notificationPage:'3'},{page:'3',view:'all'}],
   [{notificationPage:'3',view:'unread'},{page:'3',view:'unread'}],
   [{notificationPage:'9',page:'2'},{page:'2',view:undefined}],
   [{page:'1',view:'all'},{page:'1',view:'all'}],
  ]){
   for(const route of [params=>pages.officeNotifications.default(params),
    params=>pages.shared.default({...params,params:Promise.resolve({slug:'notifications'})})]){
    const view=await route({searchParams:Promise.resolve(input)})
    assert.equal(view.type.scoped,true)
    assert.deepEqual(await view.props.searchParams,{...expected,scope:'administration'})
   }
  }
  const fallback=await pages.shared.default({params:Promise.resolve({slug:'notifications'})})
  assert.deepEqual(await fallback.props.searchParams,{page:undefined,view:undefined,scope:'administration'})
 }finally{delete globalThis[slot]}
})
