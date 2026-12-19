import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const fixtureKey=Symbol.for('upt.contract-signing-ledger.fixture')
const stub=(name)=>'data:text/javascript,'+encodeURIComponent(
  'export const '+name+'=()=>globalThis[Symbol.for("upt.contract-signing-ledger.fixture")].'+name+'()')
const imports=registerHooks({resolve(id,context,next){
 const parent=context.parentURL??''
 if(id==='server-only'&&parent.includes('/lib/administration/')){
  return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
 }
 if(parent.endsWith('/contract-signing-supabase.ts')){
  if(id==='@/lib/supabase/crew-server')return {url:stub('createClient'),shortCircuit:true}
  if(id==='./contract-archive-access')return {url:stub('authorizedContractStorage'),shortCircuit:true}
  if(id==='./contract-signing-ledger-adapter')return next(id+'.ts',context)
 }
 return next(id,context)
}})
const {authorizedSigningLedger}=await import('../lib/administration/contract-signing-supabase.ts')
imports.deregister()

const id='11111111-2222-4333-8444-555555555555'
const otherId='11111111-2222-4333-8444-333333333333'
const ledgerId='22222222-3333-4444-8555-666666666666'
const hash='a'.repeat(64)
const envelopeId='fixture-envelope'
const target={documentType:'artist',documentId:id,version:3}
const envelope={...target,sourceSha256:hash,envelopeId}
const path='artist/'+id+'/v3/signed-'+hash+'.pdf'
const row={id:ledgerId,document_type:'artist',document_id:id,document_version:3,document_sha256:hash,
 envelope_id:envelopeId,status:'draft',signed_pdf_path:null}

function setup(t,{denied=false,data=null,error=null}={}){
 const calls=[]
 globalThis[fixtureKey]={
  async authorizedContractStorage(){
   calls.push(['authorize'])
   if(denied)throw new Error('archive auth unavailable')
  },
  async createClient(){
   calls.push(['session'])
   return {from(table){
    calls.push(['from',table])
    const query={
     async maybeSingle(){calls.push(['maybeSingle']);return {data,error}},
     then(resolve,reject){return Promise.resolve({data,error}).then(resolve,reject)},
    }
    for(const action of ['select','update','eq','is'])query[action]=(...args)=>{
     calls.push([action,...args]);return query
    }
    return query
   }}
  },
 }
 t.after(()=>delete globalThis[fixtureKey])
 return calls
}

test('ledger rejects a failed session authorization before opening the database',async t=>{
 const calls=setup(t,{denied:true})
 await assert.rejects(authorizedSigningLedger(),/archive auth unavailable/)
 assert.deepEqual(calls,[['authorize']])
})

test('loads only the requested source and passes the exact identifying filters',async t=>{
 const calls=setup(t,{data:row})
 assert.deepEqual(await (await authorizedSigningLedger()).load(target),
  {...target,sourceSha256:hash,envelopeId,state:'draft',signedPdfPath:null})
 assert.deepEqual(calls.filter(([kind])=>kind==='eq'),[
  ['eq','document_type','artist'],['eq','document_id',id],['eq','document_version',3],
 ])
})

for(const [label,data,error,expected] of [
 ['no record',null,null,null],
 ['read failure',null,{message:'fixture'},/read denied/],
 ['wrong document',{...row,document_id:otherId},null,/identity mismatch/],
 ['wrong version',{...row,document_version:4},null,/identity mismatch/],
 ['wrong document type',{...row,document_type:'staff'},null,/identity mismatch/],
 ['unknown status',{...row,status:'unknown'},null,/Invalid signing ledger record/],
 ['missing envelope',{...row,status:'sent',envelope_id:null},null,/Invalid signing ledger record/],
 ['inconsistent signed path',{...row,status:'completed',signed_pdf_path:path.replace(id,otherId)},null,/Invalid signing ledger record/],
])test('ledger handles '+label,async t=>{
 setup(t,{data,error})
 const operation=(await authorizedSigningLedger()).load(target)
 if(expected)await assert.rejects(operation,expected)
 else assert.equal(await operation,null)
})

const mutations=[
 {name:'attach',call:ledger=>ledger.attachEnvelope(envelope),expected:undefined,accepted:row,
  wrong:{...row,document_version:4},error:/attachment denied/,noMatch:/already attached or contract not approved/,
  scope:[['eq','document_version',3],['eq','document_sha256',hash],['is','envelope_id',null],['eq','status','draft']]},
 {name:'send transition',call:ledger=>ledger.transition({envelopeId,expectedState:'draft',nextState:'sent'}),expected:true,
  accepted:{...row,status:'sent'},wrong:{...row,status:'sent',envelope_id:'another-envelope'},error:/transition denied/,
  scope:[['eq','envelope_id',envelopeId],['eq','status','draft'],['is','signed_pdf_path',null]]},
 {name:'complete transition',call:ledger=>ledger.transition({envelopeId,expectedState:'sent',nextState:'completed'}),expected:true,
  accepted:{...row,status:'completed'},wrong:{...row,status:'sent'},error:/transition denied/,
  scope:[['eq','envelope_id',envelopeId],['eq','status','sent'],['is','signed_pdf_path',null]]},
 {name:'record PDF',call:ledger=>ledger.recordSignedPdf({envelopeId,path}),expected:true,
  accepted:{...row,status:'completed',signed_pdf_path:path},wrong:{...row,status:'completed',signed_pdf_path:path,document_version:4},error:/update denied/,
  scope:[['eq','envelope_id',envelopeId],['eq','status','completed'],['is','signed_pdf_path',null],
   ['eq','document_type','artist'],['eq','document_id',id],['eq','document_version',3]]},
]
for(const operation of mutations){
 test(operation.name+' confirms exact receipt and keeps conditional filters',async t=>{
  const calls=setup(t,{data:[operation.accepted]})
  assert.equal(await operation.call(await authorizedSigningLedger()),operation.expected)
  for(const scope of operation.scope)assert.ok(calls.some(call=>JSON.stringify(call)===JSON.stringify(scope)))
  const [,payload]=calls.find(([kind])=>kind==='update')
  assert.ok(Number.isFinite(Date.parse(payload.updated_at)))
  if(operation.name==='send transition')assert.ok(Number.isFinite(Date.parse(payload.dispatched_at)))
  if(operation.name==='complete transition')assert.ok(Number.isFinite(Date.parse(payload.completed_at)))
 })
 for(const [label,data,error,expected] of [
  ['an empty receipt',[],null,operation.noMatch],
  ['missing receipt',null,null,/receipt not confirmed/],
  ['non-row receipt',[null],null,/receipt not confirmed/],
  ['different result',[operation.wrong],null,/receipt not confirmed/],
  ['duplicate receipt',[operation.accepted,operation.accepted],null,/receipt not confirmed/],
  ['database error',null,{message:'fixture'},operation.error],
 ])test(operation.name+' does not report success for '+label,async t=>{
  setup(t,{data,error})
  const result=operation.call(await authorizedSigningLedger())
  if(expected)await assert.rejects(result,expected)
  else assert.equal(await result,false)
 })
}

test('a signed archive pointer must have an exact document UUID and safe version before a ledger write',async t=>{
 const calls=setup(t)
 const ledger=await authorizedSigningLedger()
 for(const invalid of [path.replace(id,'a'.repeat(36)),path.replace('/v3/','/v9007199254740992/'),path.replace('/signed-','/draft-')]){
  await assert.rejects(ledger.recordSignedPdf({envelopeId,path:invalid}),/Invalid signed contract archive path/)
 }
 assert.deepEqual(calls,[['authorize'],['session']])
})
