import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../app/(app)/portals/administration/modules/artists/[id]/page.tsx',import.meta.url).href
const slot=Symbol.for('upt.booking.contact.fixture')
const state='globalThis[Symbol.for("upt.booking.contact.fixture")]'
const fixtures={
 'next/link':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export default props=>createElement("a",props)',
 'next/navigation':'export function redirect(path){throw Error("REDIRECT:"+path)};export function notFound(){throw Error("NOT_FOUND")}',
 'next/cache':'export function revalidatePath(){throw Error("unexpected write")}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/administration/page-access':'export const administrationPageAccess=async()=>({ok:true,user:'+state+'.actor,db:'+state+'.db})',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/components/administration/administration-unavailable':'export const AdministrationUnavailable=()=>{throw Error("Unexpected full-page block")}',
 '@/components/administration/booking-communication-history':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export const BookingCommunicationHistory=({id})=>createElement("div",{"data-fixture-history":id})',
 '@/components/crew/date-input':'export function DateInput(){return null}',
}
const root=new URL('../',import.meta.url)
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL&&decodeURI(context.parentURL)===file&&Object.hasOwn(fixtures,id))return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(decodeURI(url)!==file)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {default:BookingDetail}=await import(file).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [bookingId,eventId,agencyId,other]=[1,2,3,4].map(id)
const acknowledged=data=>({data,error:null,status:200})
const event={id:eventId,name:'Fixture event',start_at:'2030-01-03T19:00:00Z'}
const agency={id:agencyId,name:'Fixture agency',email:'bookings@example.invalid'}
const booking={id:bookingId,event_id:eventId,agency_contact_id:agencyId,artist_name:'Fixture artist',status:'confirmed',
 performance_at:'2030-01-03T20:00:00Z',fee_amount:140,currency:'EUR',internal_notes:null,rider_notes:'Fixture rider',follow_up_at:null}

async function render(overrides={},locale='en',admin=false){
 const replies={admin_artist_bookings:acknowledged(booking),events:acknowledged(event),admin_counterparties:acknowledged(agency),...overrides}
 const reads=[]
 const ctx={actor:{realIsAdmin:admin,isOwner:false},locale,db:{from(table){
  assert.ok(Object.hasOwn(replies,table),table)
  const q={select(){return q},eq(){return q},retry(value){assert.equal(value,false);return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},async maybeSingle(){reads.push(table);return replies[table]}}
  return q
 }}}
 globalThis[slot]=ctx
 try{
  return {reads,html:renderToStaticMarkup(await BookingDetail({params:Promise.resolve({id:bookingId,...(admin?{adminArtistEvent:eventId}:{})})}))}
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
