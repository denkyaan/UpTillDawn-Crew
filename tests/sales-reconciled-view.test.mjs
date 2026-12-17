import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {renderToStaticMarkup} from 'react-dom/server'

const event='10000000-0000-4000-8000-000000000001'
const workplace='10000000-0000-4000-8000-000000000002'
const other='10000000-0000-4000-8000-000000000003'
const time='2026-12-01T22:00:00Z'
const zero={receiptCount:0,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:0}
const merch={...zero,receiptCount:1,originalCashSalesCents:1238,bookedCashCents:1240}

test('Admin and Administration label old sales separately and never turn a filtered view into a whole-event download',async()=>{
 const stub={
  'server-only':'',
  'next/link':'export default function Link(props){return <a href={props.href}>{props.children}</a>}',
  'next/navigation':'export function redirect(path){throw new Error(path)}',
  '@/lib/administration/access':'export async function administrationAccess(){return {ok:true,user:globalThis.__mixedSales.user,db:globalThis.__mixedSales.db}}',
  '@/lib/actions/auth':'export async function getCurrentUser(){return globalThis.__mixedSales.user}',
  '@/lib/supabase/crew-server':'export async function createClient(){return globalThis.__mixedSales.db}',
  '@/lib/server-locale':'export async function requestUiLocale(){return globalThis.__mixedSales.locale}',
  '@/lib/administration/integration-management-access':'export async function integrationManagementAccess(){return {ok:false}}',
  '@/lib/actions/uptilldawn':'export function createPriceListDocument(){};export function createPriceListTextEntry(){};export function archiveEventDocument(){}',
  '@/components/administration/administration-unavailable':'export const AdministrationUnavailable=()=>null',
  '@/components/administration/live-register-catalog':'export const LiveRegisterCatalog=()=>null',
  '@/components/administration/paper-token-settings-workspace':'export const PaperTokenSettingsWorkspace=()=>null',
  '@/components/administration/global-register-template':'export const GlobalRegisterTemplate=()=>null',
  '@/components/admin/platform-ai-assistant':'export const PlatformAiAssistant=()=>null',
  '@/components/admin/external-services-readiness':'export const ExternalServicesReadiness=()=>null',
 }
 const {outputFiles}=await build({entryPoints:['components/sales/sales-report.tsx'],bundle:true,format:'cjs',platform:'node',jsx:'automatic',write:false,
  external:['react','react/jsx-runtime'],plugins:[{name:'signed-sales-fixture',setup(b){
   b.onResolve({filter:/.*/},arg=>Object.hasOwn(stub,arg.path)?{namespace:'fixture',path:arg.path}:undefined)
   b.onLoad({filter:/.*/,namespace:'fixture'},arg=>({contents:stub[arg.path],loader:'tsx'}))
   b.onResolve({filter:new RegExp("^@/")},arg=>b.resolve(resolve(arg.path.slice(2)),{kind:arg.kind,resolveDir:process.cwd()}))
  }}]})
 const bundled={exports:{}}
 new Function('module','exports','require',outputFiles[0].text)(bundled,bundled.exports,createRequire(import.meta.url))
 const calls=[]
 const boundedReads=new Set()
 let salesCountOverride,eventReadMode
 const rows={
  events:[{id:event,name:'Mixed ledger',status:'completed',start_at:time}],
  workplaces:[{id:workplace,name:'Historische Merch',is_active:false,event_id:event}],
  sales_transactions:[{id:other,event_id:event,workplace_id:workplace,transaction_type:'refund',
   product_name:'Oude terugbetaling',sale_category:'merch',quantity:1,unit_price_cents:400,total_cents:400,payment_method:'cash',created_at:time}],
  event_members:[{event_id:event}],shifts:[],event_documents:[],
 }
 globalThis.__mixedSales={db:{
  from(table){
   let result=rows[table]??[]
   const query={select:()=>query,eq(key,value){if(key==='workplace_id'||key==='is_active')result=result.filter(row=>row[key]===value);return query},
    order:()=>query,neq:()=>query,in:()=>query,range:()=>query,
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);boundedReads.add(table);return query},
    then(resolve,reject){
     if(table==='events'&&eventReadMode==='reject')return reject(Error('Fixture interrupted event read'))
     resolve({data:table==='events'&&eventReadMode==='invalid'?[null]:result,
      count:table==='sales_transactions'&&salesCountOverride!==undefined?salesCountOverride:result.length,error:null})
    }}
   return query
  },
  rpc:async(name,args)=>{
   assert.equal(name,'upt_own_register_admin_report')
   calls.push(args)
   return {error:null,data:{status:'confirmed',report:{source:'own-register-receipts',
    scope:args.p_workplace?'workplace':'event',eventId:event,workplaceId:args.p_workplace,workSessionId:null,
    ...merch,outstandingHalfUnits:args.p_workplace?null:0,stations:{tokens:zero,bar:zero,merch}}}}
  },
 },user:{id:other,isAdmin:true,realIsAdmin:true,approved:true,isOwner:false,account_blocked:false}}
 const page=(view,params)=>bundled.exports.SalesReport({view,searchParams:Promise.resolve(params)}).then(renderToStaticMarkup)
 try{
  for(const [locale,legacy,exportText] of [
   ['nl','Bestaande verkoopregistratie','Verkopen exporteren'],
   ['en','Existing sales records','Export sales'],
   ['fr','Registre de ventes existant','Exporter les ventes'],
   ['de','Bestehende Verkaufserfassung','Verkäufe exportieren'],
  ]){
   globalThis.__mixedSales.locale=locale
   for(const view of ['admin','administration']){
    const whole=await page(view,{event,registerReport:'1'})
    assert.ok(whole.includes(legacy)&&whole.includes(exportText))
    assert.ok(whole.includes('/api/uptilldawn/sales-export?event='+event))
    assert.match(whole,/Oude terugbetaling/)
    assert.match(whole,/12[,.]40/)
    assert.deepEqual(calls.at(-1),{p_event:event,p_workplace:null})
    const historic=await page(view,{event,workplace,registerReport:'1'})
    assert.ok(historic.includes('/api/uptilldawn/sales-export?event='+event+'&amp;workplace='+workplace))
    assert.ok(!historic.includes('/api/uptilldawn/sales-export?event='+event+'"'))
    assert.match(historic,/Historische Merch/)
    assert.match(historic,/aria-describedby="sales-open-entire-event-help"/)
    assert.match(historic,/data-sales-transaction-count="true"/)
    assert.match(historic,/12[,.]40/)
    assert.deepEqual(calls.at(-1),{p_event:event,p_workplace:workplace})
   }
  }
  assert.deepEqual([...boundedReads].sort(),['events','sales_transactions','workplaces'])
  salesCountOverride=null
  assert.match(await page('administration',{event}),/Oude terugbetaling/,'valid visible rows survive when the exact total is absent')
  assert.doesNotMatch(await page('administration',{event}),/data-sales-transaction-count/)
  salesCountOverride=0
  const inconsistent=await page('admin',{event})
  assert.doesNotMatch(inconsistent,/Oude terugbetaling|data-sales-transaction-count/)
  assert.match(inconsistent,/Verkäufe konnten nicht vollständig geladen werden/)
  salesCountOverride=undefined
  for(const mode of ['reject','invalid']){
   eventReadMode=mode
   boundedReads.clear()
   for(const view of ['admin','administration']){
    const recovery=await page(view,{event,registerReport:'1'})
    assert.match(recovery,/Veranstaltungen konnten nicht geladen werden/)
    assert.doesNotMatch(recovery,/sales-export\?event=|Oude terugbetaling/)
   }
   assert.deepEqual([...boundedReads],['events'])
  }
  eventReadMode=undefined
  globalThis.__mixedSales.user={id:other,isAdmin:false,realIsAdmin:false,approved:true,isOwner:false,account_blocked:false}
  assert.doesNotMatch(await page('administration',{event}),/sales-export\?event=/)
 }finally{delete globalThis.__mixedSales}
})
