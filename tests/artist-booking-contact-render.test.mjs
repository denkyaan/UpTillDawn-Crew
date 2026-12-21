import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../app/(app)/portals/administration/modules/artists/[id]/page.tsx',import.meta.url).href
const slot=Symbol.for('upt.booking.contact.fixture')
const state='globalThis[Symbol.for("upt.booking.contact.fixture")]'
const unavailableFile=new URL('../components/administration/administration-unavailable.tsx',import.meta.url).href
const adminFile=new URL('../app/(app)/events/[id]/command/page.tsx',import.meta.url).href
const observed=new Set([file,unavailableFile,adminFile])
const jsxRuntime=JSON.stringify(import.meta.resolve('react/jsx-runtime'))
const fixtures={
 'next/link':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export default props=>createElement("a",props)',
 'next/navigation':'export function redirect(path){throw Error("REDIRECT:"+path)};export function notFound(){throw Error("NOT_FOUND")}',
 'next/cache':'export function revalidatePath(){throw Error("unexpected write")}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/administration/page-access':'export const administrationPageAccess=async()=>'+state+'.access',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/components/administration/booking-communication-history':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export const BookingCommunicationHistory=({id,page,root,legacy})=>createElement("div",{"data-fixture-history":id,"data-fixture-page":page,"data-fixture-root":root,"data-fixture-legacy":legacy.length})',
 '@/components/crew/date-input':'import {jsx} from '+jsxRuntime+';export function DateInput({name,initial}){return jsx("input",{name,"data-fixture-initial":initial})}',
 '@/components/events/event-command':'export function EventCommand(){throw Error("ordinary event dashboard not expected in this fixture")}',
}
const root=new URL('../',import.meta.url)
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL&&observed.has(decodeURI(context.parentURL))&&Object.hasOwn(fixtures,id))return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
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
const [{default:BookingDetail},{default:AdminEventPage}]=await Promise.all([import(file),import(adminFile)])

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [bookingId,eventId,agencyId,other]=[1,2,3,4].map(id)
const acknowledged=data=>({data,error:null,status:200})
const event={id:eventId,name:'Fixture event',start_at:'2030-01-03T19:00:00Z'}
const agency={id:agencyId,name:'Fixture agency',email:'bookings@example.invalid'}
const booking={id:bookingId,event_id:eventId,agency_contact_id:agencyId,artist_name:'Fixture artist',status:'confirmed',
 performance_at:'2030-01-03T20:00:00Z',fee_amount:140,currency:'EUR',internal_notes:null,rider_notes:'Fixture rider',follow_up_at:null,updated_at:'2030-01-03T19:00:00Z'}

async function render(overrides={},locale='en',admin=false,options={}){
 const replies={admin_artist_bookings:acknowledged(booking),events:acknowledged(event),admin_counterparties:acknowledged(agency),'admin_counterparties:list':{data:[{id:agencyId,name:agency.name}],count:1,error:null},...overrides}
 const reads=[]
 const actor={realIsAdmin:admin,isOwner:false,approved:true}
 const db={from(table){
  let offset=null,end=null
  const q={select(){return q},eq(){return q},in(){return q},order(){return q},
   retry(value){assert.equal(value,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
   async maybeSingle(){assert.ok(Object.hasOwn(replies,table),table);reads.push(table);return replies[table]},
   range(from,to){offset=from;end=to;return q},
   then(resolve,reject){
    assert.equal(table,'admin_counterparties')
    reads.push(table+':list')
    const reply=replies[table+':list']
    return Promise.resolve(typeof reply==='function'?reply(offset,end):reply).then(resolve,reject)
   },
  }
  return q
 }}
 globalThis[slot]={actor,locale,db,access:options.access??{ok:true,user:actor,db}}
 try{
  const params=Promise.resolve({id:bookingId,...(admin?{adminArtistEvent:eventId}:{})})
  const searchParams=Promise.resolve(options.query)
  const view=options.wrapper?await (async()=>{
   const page=await AdminEventPage({params:Promise.resolve({id:eventId}),searchParams:Promise.resolve({artists:'booking',booking:bookingId,...options.query})})
   assert.equal(page.type,BookingDetail)
   return page.type(page.props)
  })():await BookingDetail({params,searchParams})
  return {reads,html:renderToStaticMarkup(view)}
 }finally{delete globalThis[slot]}
}

test('Incomplete event reads keep the artist draft unavailable without hiding the booking or communication history',async t=>{
 for(const [locale,warning,retry] of [
  ['nl','De evenement- of contactgegevens konden niet worden geladen.','Opnieuw proberen'],
  ['fr','Impossible de charger les données de l’événement ou du contact.','Réessayer'],
  ['en','Event or contact details could not be loaded.','Try again'],
  ['de','Veranstaltungs- oder Kontaktdaten konnten nicht geladen werden.','Erneut versuchen'],
 ])await t.test(locale,async()=>{
  for(const [label,reply] of [['no event row',acknowledged(null)],['missing read acknowledgement',{data:event,status:200}],
   ['unavailable transport',{data:event,error:{code:'timeout'},status:503}],['incomplete event name',acknowledged({...event,name:' '})]]){
   const {html}=await render({events:reply},locale,true)
   assert.ok(html.includes(warning),label)
   assert.ok(html.includes(retry),label)
   assert.match(html,/Fixture artist/)
   assert.match(html,new RegExp('data-fixture-history="'+bookingId+'"'))
   assert.doesNotMatch(html,/href="mailto:/,label)
  }
  const {html}=await render({},locale,true)
  assert.ok(!html.includes(warning))
  assert.match(html,/href="mailto:bookings%40example.invalid\?subject=/)
  assert.match(html,/Fixture%20event/)
  assert.match(html,/140%20EUR/)
 })
})

test('Unconfirmed agency metadata cannot appear as no email or activate an artist draft',async()=>{
 for(const reply of [{data:agency,status:200},acknowledged({...agency,id:other}),acknowledged({...agency,email:undefined}),acknowledged({...agency,name:null})]){
  const {html}=await render({admin_counterparties:reply})
  assert.match(html,/Event or contact details could not be loaded/)
  assert.doesNotMatch(html,/href="mailto:|No email address for this agency/)
  assert.doesNotMatch(html,/bookings@example.invalid/)
 }
})

test('A confirmed missing contact or missing contact email still offers the correct Contacts destination',async()=>{
 for(const [name,replies,admin] of [
  ['no agency selected',{admin_artist_bookings:acknowledged({...booking,agency_contact_id:null})},false],
  ['missing agency row',{admin_counterparties:acknowledged(null)},true],
  ['no saved email',{admin_counterparties:acknowledged({...agency,email:null})},true],
 ]){
  const {html,reads}=await render(replies,'en',admin)
  assert.doesNotMatch(html,/could not be loaded|href="mailto:/,name)
  assert.match(html,/No email address for this agency/)
  assert.match(html,admin?/artists=contacts/:/href="\/portals\/administration\/contacts"/)
  if(name==='no agency selected')assert.deepEqual(reads,['admin_artist_bookings','events'])
 }
})

test('a booking with an unreadable saved performance or follow-up date does not crash the original dossier',async()=>{
 for(const field of ['performance_at','follow_up_at']){
  const {html,reads}=await render({admin_artist_bookings:acknowledged({...booking,[field]:'infinity'})},'en',true,{wrapper:true})
  assert.match(html,/still in this event in Admin/)
  assert.match(html,/href=""[^>]*>Try again</)
  assert.doesNotMatch(html,/Fixture artist|name="follow_up_at"/)
  assert.deepEqual(reads,['admin_artist_bookings'])
 }
})

test.after(()=>hook.deregister())

test('Original Artist dossier renders scoped controls, logged follow-up receipt and stable device-neutral timestamps across both portals',async()=>{
 const legacy='[2030-01-03T19:00:00Z] [follow_up] ['+other+'] Fixture history'
 for(const [locale,save,receipt] of [
  ['nl','Wijzigingen opslaan','De opvolging staat in de historiek.'],
  ['en','Save changes','The follow-up is in the history.'],
  ['fr','Enregistrer les modifications','Le suivi figure dans l’historique.'],
  ['de','Änderungen speichern','Die Nachverfolgung steht im Verlauf.'],
 ])for(const admin of [false,true]){
  const opts={wrapper:admin,query:{historyPage:'3',communicationSaved:other,reminderUnconfirmed:'1'}}
  const editable=await render({admin_artist_bookings:acknowledged({...booking,status:'negotiating',follow_up_at:'2034-01-03T23:15:00+01:00',
   internal_notes:'Fixture independent notes\n'+legacy})},locale,admin,opts)
  assert.ok(editable.html.includes(save))
  assert.ok(editable.html.includes(receipt))
  assert.match(editable.html,/Fixture independent notes/)
  assert.doesNotMatch(editable.html,/Fixture history/)
  assert.match(editable.html,/data-fixture-page="3"/)
  assert.match(editable.html,/data-fixture-legacy="1"/)
  assert.match(editable.html,/name="follow_up_at"[^>]*value="2034-01-03T22:15"/)
  assert.match(editable.html,/<input(?=[^>]*name="performance_at")(?=[^>]*data-fixture-initial="2030-01-03T20:00:00Z")/)
  assert.match(editable.html,/name="booking_revision" value="2030-01-03T19:00:00Z"/)
  assert.match(editable.html,new RegExp('<option value="'+agencyId+'" selected="">Fixture agency'))
  assert.match(editable.html,/href="mailto:bookings%40example.invalid\?subject=/)
  assert.equal(editable.html.includes('<option value="confirmed">'),admin)
  if(admin){
   assert.ok(editable.html.includes('artists=booking&amp;booking='+bookingId))
   assert.ok(editable.html.includes('artists=notes&amp;booking='+bookingId))
   assert.ok(editable.html.includes('artists=agreement&amp;booking='+bookingId))
   assert.doesNotMatch(editable.html,/href="\/portals\/administration/)
  }else{
   assert.match(editable.html,/href="\/portals\/administration\/modules\/artists"/)
   assert.ok(editable.html.includes('href="/portals/administration/modules/artists/'+bookingId+'/agreement"'))
  }

  const unavailable=await render({
   admin_artist_bookings:acknowledged({...booking,status:'enquiry',agency_contact_id:null,performance_at:null,fee_amount:null}),
   'admin_counterparties:list':{data:null,count:null,error:{code:'timeout'}},
  },locale,admin,opts)
  assert.match(unavailable.html,/href=""/)
  assert.doesNotMatch(unavailable.html,/name="agency_contact_id"|name="booking_revision"/)
  assert.match(unavailable.html,/name="rider_notes"/)
  assert.match(unavailable.html,/data-fixture-history=/)
  const recovered=await render({
   admin_artist_bookings:acknowledged({...booking,status:'enquiry',agency_contact_id:null,performance_at:null,fee_amount:null}),
   'admin_counterparties:list':{data:[],count:0,error:null},
  },locale,admin,opts)
  assert.match(recovered.html,/name="agency_contact_id"/)
  assert.doesNotMatch(recovered.html,/href=""|href="mailto:/)
 }
})

test('Original Artist dossier retries malformed primary data locally, but does not reopen a confirmed absent booking',async()=>{
 for(const admin of [false,true]){
  const options={wrapper:admin}
  for(const receipt of [
   {data:booking,status:200},acknowledged({...booking,status:'unknown'}),acknowledged({...booking,internal_notes:42}),
   acknowledged({...booking,artist_name:' '}),acknowledged({...booking,updated_at:null}),
   acknowledged({...booking,performance_at:undefined}),acknowledged({...booking,fee_amount:'150'}),
  ]){
   const {html,reads}=await render({admin_artist_bookings:receipt},'en',admin,options)
   assert.match(html,/href=""[^>]*>Try again</)
   assert.ok(html.includes(admin?'You are still in this event in Admin.':'You are still in Administration.'))
   assert.deepEqual(reads,['admin_artist_bookings'])
   assert.doesNotMatch(html,/Fixture artist|data-fixture-history|href="mailto:/)
  }
  await assert.rejects(render({admin_artist_bookings:acknowledged(null)},'en',admin,options),{message:'NOT_FOUND'})
  const expired=await render({},'en',admin,{...options,access:{ok:false,status:503}})
  assert.ok(expired.html.includes(admin?'You are still in this event in Admin.':'You are still in Administration.'))
  assert.deepEqual(expired.reads,[])
 }
})

test('closed artist booking omits editing of initial booking details and retains only valid status choices',async()=>{
 for(const [status,names] of [['confirmed',['confirmed','cancelled']],['cancelled',['cancelled']]])for(const admin of [false,true]){
  const {html,reads}=await render({admin_artist_bookings:acknowledged({...booking,status})},'en',admin,{
   wrapper:admin,query:{historyPage:'90001',communicationSaved:'not-confirmed',reminderUnconfirmed:'1'},
  })
  assert.doesNotMatch(html,/name="agency_contact_id"|name="performance_at"|name="fee_amount"|The follow-up is in the history\./)
  assert.match(html,/data-fixture-page="1"/)
  const select=html.match(/<select name="status"[^>]*>([\s\S]*?)<\/select>/)?.[1]??''
  assert.deepEqual([...select.matchAll(/<option value="([a-z]+)"/g)].map(([,value])=>value),admin?names:[status])
  assert.deepEqual(reads,['admin_artist_bookings','events','admin_counterparties'])
 }
})
