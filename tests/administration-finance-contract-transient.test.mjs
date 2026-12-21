import {observeArtistSigningHistory} from '../lib/administration/artist-signing-history.ts'
import * as artistAgreement from '../lib/administration/artist-agreement-snapshot.ts'
import * as financeWorkspace from '../lib/administration/finance-workspace.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {withRequestDeadline} from '../lib/request-deadline.ts'
import {postgresJsonTimestamp} from '../lib/postgres-json-timestamp.ts'
import * as artistWorkspace from '../lib/events/event-artist-workspace.ts'

const root='app/(app)/portals/administration/'
const uuid='00000000-0000-4000-8000-000000000001'
const transient={data:null,error:{code:'PGRST000'}}
const staff={id:uuid,approved:true,account_blocked:false,isOwner:false,isAdmin:false,realIsAdmin:false}
const protectedPaths=new Set()
function extract(path,grants=transient,role=staff,additionalExport='',overrides={}){
 const source=readFileSync(root+path,'utf8')+additionalExport
 const js=ts.transpileModule(source,{compilerOptions:{
  target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,
 }}).outputText
 const db={
  rpc:name=>{assert.equal(name,'upt_my_portal_assignments');const q={retry:()=>q,abortSignal:()=>q,then:(resolve,reject)=>Promise.resolve(grants).then(resolve,reject)};return q},
  from:table=>{protectedPaths.add(table);assert.fail('protected table was queried')},
  storage:{from:()=>assert.fail('private contract archive was opened')},
 }
 const unavailable=()=>null
 const bindings={
  '@/lib/administration/finance-workspace':financeWorkspace,
  '@/lib/administration/artist-agreement-snapshot':artistAgreement,
  '@/lib/administration/artist-signing-history':{observeArtistSigningHistory},
  '@/lib/events/event-artist-workspace':artistWorkspace,
  '@/lib/request-deadline':{withRequestDeadline},
  '@/lib/postgres-json-timestamp':{postgresJsonTimestamp},
  '@/lib/actions/auth':{getCurrentUser:async()=>role},
  '@/lib/supabase/crew-server':{createClient:async()=>db},
  '@/lib/portal-access-server':{currentPortalAssignments:async()=>grants},
  '@/lib/portal-access':{canOpenPortal:(_portal,rows)=>rows.some(row=>row.approved&&!row.revoked_at)},
  '@/components/administration/administration-unavailable':{AdministrationUnavailable:unavailable},
  '@/lib/server-locale':{requestUiLocale:async()=> 'fr'},
  'next/navigation':{redirect:path=>{throw Error('REDIRECT:'+path)},notFound:()=>{throw Error('NOT_FOUND')}},
  'react/jsx-runtime':{jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})},
 }
 const exports={}
 runInNewContext(js,{exports,require:name=>overrides[name]??bindings[name]??{},Response,URL,FormData})
 return {exports,unavailable}
}

test('finance and agreement views stay on their selected portal after signed role transport failure',async()=>{
 for(const page of ['finance/page.tsx','modules/artists/[id]/agreement/page.tsx']){
  const {exports,unavailable}=extract(page)
  const rendered=await exports.default({params:Promise.resolve({id:uuid}),searchParams:Promise.resolve({})})
  assert.equal(rendered.type,unavailable)
  assert.equal(rendered.props.locale,'fr')
 }
 assert.equal(protectedPaths.size,0)
})

test('legacy finance and agreement actions fail closed on transient authorization before writes or provider calls',async()=>{
 for(const [path,name] of [
  ['finance/page.tsx','createCounterparty'],
  ['modules/artists/[id]/agreement/page.tsx','saveTerms'],
  ['modules/artists/[id]/agreement/page.tsx','refreshSigning'],
 ]){
  const {exports}=extract(path,transient,staff,'\nexport { '+name+' }\n')
  const form=new FormData()
  for(const name of ['id','booking_id','version_id'])form.set(name,uuid)
  form.set('version','1')
  if(name==='saveTerms'){
   form.set('terms_revision','2030-01-01T10:00:00Z')
   for(const field of ['payment_terms','cancellation_terms','liability_terms','governing_law'])form.set('agreement_'+field,'')
  }
  await assert.rejects(exports[name](form),{message:'Administration access temporarily unavailable'})
 }
 assert.equal(protectedPaths.size,0)
})

test('private print and archive do not expose data or redirect on a temporary backend error, but still deny revoked access',async()=>{
 for(const path of ['print','archive']){
  const file='modules/artists/[id]/agreement/'+path+'/[versionId]/route.ts'
  const args=[new Request('https://example.invalid'),{params:Promise.resolve({id:uuid,versionId:uuid})}]
  const res=await extract(file).exports.GET(...args)
  assert.equal(res.status,503)
  assert.equal(res.headers.get('Location'),null)
  assert.equal(res.headers.get('Cache-Control'),'private, no-store')
  assert.deepEqual(await res.json(),{error:'access_unavailable'})
  const revoked={data:[{portal:'administration',approved:true,revoked_at:'2026-01-01'}],error:null}
  await assert.rejects(extract(file,revoked).exports.GET(...args),{message:'REDIRECT:/portals'})
  await assert.rejects(extract(file,transient,null).exports.GET(...args),{message:'REDIRECT:/login'})
 }
 assert.equal(protectedPaths.size,0)
})

test('original signed agreement action returns its observed state to the current form without redirect or revalidation',async()=>{
 const booking='00000000-0000-4000-8000-000000000033'
 const versionId='00000000-0000-4000-8000-000000000044'
 const filter=[],reads=[]
 const db={
  from:table=>{
   assert.equal(table,'admin_artist_agreement_versions')
   const query={
    select:(...args)=>{filter.push(['select',...args]);return query},
    eq:(...args)=>{filter.push(['eq',...args]);return query},
    retry:enabled=>{assert.equal(enabled,false);return query},
    abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);return query},
    not:(...args)=>{filter.push(['not',...args]);return query},
    maybeSingle:async()=>({data:{id:versionId},error:null}),
   }
   return query
  },
 }
 const {exports}=extract('modules/artists/[id]/agreement/page.tsx',transient,{...staff,isAdmin:true,realIsAdmin:true},'\nexport { refreshSigning }\n',{
  '@/lib/supabase/crew-server':{createClient:async()=>db},
  '@/lib/administration/contract-signing-refresh':{refreshContractSigningStatus:async input=>{
   reads.push({...input});return {state:'sent',remoteState:'completed',requiresReconciliation:true}
  }},
  'next/cache':{revalidatePath:()=>assert.fail('read-only observation should not revalidate the route')},
 })
 const form=new FormData()
 form.set('booking_id',booking);form.set('version_id',versionId);form.set('version','2')
 assert.deepEqual({...await exports.refreshSigning(form)},
  {bookingId:booking,versionId,version:2,state:'sent',remoteState:'completed',requiresReconciliation:true})
 assert.deepEqual(filter,[['select','id'],['eq','id',versionId],['eq','booking_id',booking],
  ['eq','version_number',2],['not','approved_at','is',null]])
 assert.deepEqual(reads,[{documentType:'artist',documentId:versionId,version:2}])
})

const agreementRoute='modules/artists/[id]/agreement/page.tsx'
const agreementAdmin={...staff,isAdmin:true,realIsAdmin:true}
const noError=data=>({data,error:null})
function viewText(value){
 if(typeof value==='string')return value
 if(Array.isArray(value))return value.map(viewText).join(' ')
 if(value&&typeof value==='object')return viewText(value.props?.children)
 return ''
}
test('missing required artist data keeps the selected workspace on retry; missing history does not hide a draft',async()=>{
 const event='00000000-0000-4000-8000-000000000071'
 const contact='00000000-0000-4000-8000-000000000072'
 const version='00000000-0000-4000-8000-000000000073'
 const stamp='2035-01-01T11:00:00Z'
 const good={
  admin_artist_bookings:noError({id:uuid,event_id:event,agency_contact_id:contact,artist_name:'Fixture artist',status:'negotiating',
   performance_at:stamp,fee_amount:25,currency:'EUR',rider_notes:'Fixture rider',agreement_payment_terms:'Terms',
   agreement_cancellation_terms:'Terms',agreement_liability_terms:'Terms',agreement_governing_law:'Terms'}),
  events:noError({name:'Fixture event',start_at:stamp}),
  admin_counterparties:noError({name:'Fixture agency',email:'fixture@example.invalid'}),
  admin_artist_agreement_versions:noError([{id:version,version_number:1,created_at:stamp,approved_at:stamp,snapshot:{fixture:true}}]),
  admin_artist_agreement_signature_requests:noError([]),
  administration_contract_signing_requests:noError([{document_id:version,document_version:1,status:'sent',envelope_id:'fixture-envelope',signed_pdf_path:null}]),
 }
 for(const inAdmin of [false,true])for(const bad of Object.keys(good)){
  const reads=[]
  const db={from(table){
   assert.ok(Object.hasOwn(good,table))
   reads.push(table)
   const result=table===bad?transient:good[table]
   const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,in:()=>q,retry:enabled=>{assert.equal(enabled,false);return q},
    abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);return q},
    maybeSingle:()=>q,then:(resolve,reject)=>Promise.resolve(result).then(resolve,reject)}
   return q
  }}
  const history=bad.endsWith('signature_requests')||bad==='administration_contract_signing_requests'
  const {exports,unavailable}=extract(agreementRoute,transient,agreementAdmin,'',{
   '@/lib/supabase/crew-server':{createClient:async()=>db},
   '@/lib/administration/documenso':{checkSigningConnection:async()=>{
    assert.ok(history,'No readiness check after incomplete required reads')
    return {configured:false}
   },signingDispatchEnabled:()=>false},
  })
  const result=await exports.default({params:Promise.resolve({id:uuid,...(inAdmin?{adminArtistEvent:event}:{})})})
  if(history){
   assert.equal(result.type,'main')
   const rendered=viewText(result)
   assert.match(rendered,/Projet d’accord de réservation/)
   assert.match(rendered,/L’historique des signatures est incomplet/)
   assert.match(rendered,/Enregistrer une version du projet/)
   assert.equal(rendered.includes('sent'),bad==='admin_artist_agreement_signature_requests')
   const back=result.props.children[0].props.href
   assert.equal(back,inAdmin?artistWorkspace.eventArtistWorkspacePath(event,{view:'booking',bookingId:uuid}):'/portals/administration/modules/artists/'+uuid)
  }else{
   assert.equal(result.type,unavailable)
   assert.equal(result.props.inAdmin,inAdmin)
   assert.equal(result.props.locale,'fr')
  }
  assert.ok(reads.includes(bad))
  if(bad==='admin_artist_bookings')assert.deepEqual(reads,[bad])
  if(bad==='admin_artist_agreement_versions')assert.ok(!reads.includes('admin_artist_agreement_signature_requests'))
 }
})

test('an actual missing booking still returns not found instead of a retry',async()=>{
 const db={from(table){
  assert.equal(table,'admin_artist_bookings')
  const q={select:()=>q,eq:()=>q,maybeSingle:()=>q,retry:()=>q,abortSignal:()=>q,then:resolve=>resolve(noError(null))}
  return q
 }}
 const {exports}=extract(agreementRoute,transient,agreementAdmin,'',{
  '@/lib/supabase/crew-server':{createClient:async()=>db},
 })
 await assert.rejects(exports.default({params:Promise.resolve({id:uuid})}),{message:'NOT_FOUND'})
})

test('unknown optional signing status does not take down the confirmed draft or report it unconfigured',async()=>{
 const event='00000000-0000-4000-8000-000000000071'
 const contact='00000000-0000-4000-8000-000000000072'
 const row={id:uuid,event_id:event,agency_contact_id:contact,artist_name:'Fixture artist',status:'negotiating',
  performance_at:'2035-01-01T12:00:00Z',fee_amount:25,currency:'EUR',rider_notes:'Fixture rider',
  agreement_payment_terms:'Terms',agreement_cancellation_terms:'Terms',agreement_liability_terms:'Terms',agreement_governing_law:'Terms'}
 const data={admin_artist_bookings:row,events:{name:'Fixture event',start_at:'2035-01-01T11:00:00Z'},
  admin_counterparties:{name:'Fixture agency',email:'fixture@example.invalid'},admin_artist_agreement_versions:[]}
 const db={from(table){
  assert.ok(Object.hasOwn(data,table))
  const result=noError(data[table])
  const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,retry:()=>q,abortSignal:()=>q,
   maybeSingle:()=>q,then:(resolve,reject)=>Promise.resolve(result).then(resolve,reject)}
  return q
 }}
 function text(value){
  if(typeof value==='string')return value
  if(Array.isArray(value))return value.map(text).join(' ')
  if(value&&typeof value==='object')return text(value.props?.children)
  return ''
 }
 for(const [answer,expected] of [
  [async()=>{throw Error('fixture status unavailable')},'Impossible de vérifier la connexion au serveur de signature.'],
  [async()=>({}), 'Impossible de vérifier la connexion au serveur de signature.'],
  [async()=>({configured:false,healthy:false,certificateReady:false}), 'Serveur de signature non configuré'],
  [async()=>({configured:true,healthy:'yes',certificateReady:true}), 'Serveur de signature indisponible'],
 ]){
  const {exports}=extract(agreementRoute,transient,agreementAdmin,'',{
   '@/lib/supabase/crew-server':{createClient:async()=>db},
   '@/lib/administration/documenso':{checkSigningConnection:answer,signingDispatchEnabled:()=>false},
  })
  const page=text(await exports.default({params:Promise.resolve({id:uuid})}))
  assert.ok(page.includes(expected),page)
  assert.ok(page.includes('Projet d’accord de réservation'))
  assert.ok(page.includes('Enregistrer une version du projet'))
 }
})

test('a held signed role or booking read releases the exact artist workspace without redirect or writes',async()=>{
 const event='00000000-0000-4000-8000-000000000071'
 for(const phase of ['session','role','booking']){
  let signal,attempts=0
  const q={select:()=>q,eq:()=>q,maybeSingle:()=>q,retry:enabled=>{assert.equal(enabled,false);return q},
   abortSignal:value=>{signal=value;return q},then:()=>{attempts++}}
  const unavailableRead=()=>new Promise(()=>{attempts++})
  const fit=phase==='booking'
  const overrides={
   '@/lib/request-deadline':{withRequestDeadline:(_ms,read,parent)=>withRequestDeadline(12,read,parent)},
   '@/lib/actions/auth':{getCurrentUser:phase==='session'?unavailableRead:async()=>fit?agreementAdmin:staff},
   '@/lib/supabase/crew-server':{createClient:async()=>({
    rpc:name=>{assert.equal(phase,'role');assert.equal(name,'upt_my_portal_assignments');return q},
    from:table=>{assert.equal(phase,'booking');assert.equal(table,'admin_artist_bookings');return q},
   })},
  }
  const {exports,unavailable}=extract(agreementRoute,transient,staff,'',overrides)
  const rendered=await exports.default({params:Promise.resolve({id:uuid,...(fit?{adminArtistEvent:event}:{})})})
  assert.equal(rendered.type,unavailable)
  assert.equal(rendered.props.inAdmin,fit)
  assert.equal(attempts,1)
  if(phase!=='session')assert.equal(signal.aborted,true)
 }
})

test('unconfirmed artist workspace membership stays on the page rather than looking like a confirmed denial',async()=>{
 for(const data of [null,[null],[{role:'administrative_staff'}]]){
  const {exports,unavailable}=extract(agreementRoute,noError(data))
  const rendered=await exports.default({params:Promise.resolve({id:uuid})})
  assert.equal(rendered.type,unavailable)
 }
 const {exports}=extract(agreementRoute,noError([]))
 await assert.rejects(exports.default({params:Promise.resolve({id:uuid})}),{message:'REDIRECT:/portals'})
 assert.equal(protectedPaths.size,0)
})

test('Original signing status times out a stalled approved-version read without consulting a provider',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let entered,release,signal,lookups=0
 const began=new Promise(resolve=>{entered=resolve}),held=new Promise(resolve=>{release=resolve})
 const db={from(table){
  assert.equal(table,'admin_artist_agreement_versions')
  const query={select:()=>query,eq:()=>query,not:()=>query,retry:enabled=>{assert.equal(enabled,false);return query},
   abortSignal:value=>{signal=value;return query},
   maybeSingle:()=>{entered();return held}}
  return query
 }}
 const {exports}=extract(agreementRoute,transient,agreementAdmin,'\nexport { refreshSigning }\n',{
  '@/lib/supabase/crew-server':{createClient:async()=>db},
  '@/lib/administration/contract-signing-refresh':{refreshContractSigningStatus:async()=>{lookups++}},
 })
 const form=new FormData()
 form.set('booking_id',uuid);form.set('version_id',uuid);form.set('version','1')
 const result=assert.rejects(exports.refreshSigning(form),{name:'TimeoutError'})
 await began
 t.mock.timers.tick(7000)
 await result
 assert.equal(signal.aborted,true)
 release(noError({id:uuid}))
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(lookups,0)
})
