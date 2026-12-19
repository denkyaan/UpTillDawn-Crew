import test from 'node:test'
import assert from 'node:assert/strict'
import {GOD_SQL_RELATIONS,godSqlDiagnosticResult,godSqlDiagnosticRequest} from '../lib/god-managed-sql.ts'

test('fixed SQL checks alone are allowed in the signed local project',()=>{
 const parse=value=>godSqlDiagnosticRequest(new URLSearchParams(value),'main')
 assert.deepEqual(parse('diagnostic=connection&environment=main'),{kind:'diagnostic',check:'connection'})
 assert.deepEqual(parse('diagnostic=connection&environment=production'),{kind:'other-environment'})
 for(const value of ['diagnostic=migrations','diagnostic=write&environment=main','diagnostic=connection&environment=main&sql=select',
  'diagnostic=schema&environment=main&environment=main']){
  assert.deepEqual(parse(value),{kind:'invalid'})
 }
})

test('normalizes only metadata results and rejects incomplete, contradictory and excess records',()=>{
 const row={mode:'managed-diagnostics',readOnly:true}
 const relations=GOD_SQL_RELATIONS.map(name=>({name,exists:true,private:'never return'}))
 const cleaned=relations.map(({name,exists})=>({name,exists}))
 assert.deepEqual(godSqlDiagnosticResult({...row,relations},'schema'),{relations:cleaned})
 assert.equal(godSqlDiagnosticResult({...row,relations:[...relations.slice(1),relations[1]]},'schema'),null)
 assert.equal(godSqlDiagnosticResult({...row,relations:[...relations.slice(1),{name:relations[0].name,exists:'true'}]},'schema'),null)
 assert.equal(godSqlDiagnosticResult({...row,relations:[]},'schema'),null)
 assert.deepEqual(godSqlDiagnosticResult({...row,versions:['20261205140500','20261205140000']},'migrations'),{versions:['20261205140500','20261205140000']})
 assert.equal(godSqlDiagnosticResult({...row,versions:['20261205140000','20261205140500']},'migrations'),null)
 assert.equal(godSqlDiagnosticResult({...row,versions:['20261205140000','20261205140000']},'migrations'),null)
 assert.equal(godSqlDiagnosticResult({...row,versions:['SELECT * FROM']},'migrations'),null)
 assert.equal(godSqlDiagnosticResult({...row,readOnly:false,ok:true},'connection'),null)
})


test('SQL metadata deadline and abort do not turn an unconfirmed store read into missing credentials',async()=>{
 const {godSqlMetadataRead,godSqlConnectionState}=await import('../lib/god-managed-sql.ts')
 assert.deepEqual(await godSqlMetadataRead(()=>Promise.resolve({data:null,error:null})),{confirmed:true,data:null})
 assert.deepEqual(await godSqlMetadataRead(()=>Promise.resolve({error:null})),{confirmed:false})
 assert.equal(godSqlConnectionState(null),'not-connected')
 assert.equal(godSqlConnectionState('test-fixture-management-token'),'connected')
 assert.equal(godSqlConnectionState(['not a credential']),'unknown')
 let reads=0
 assert.deepEqual(await godSqlMetadataRead(signal=>{
  reads++
  return new Promise(resolve=>signal.addEventListener('abort',()=>resolve({data:null,error:null})))
 },undefined,10),{confirmed:false})
 assert.equal(reads,1)
 const c=new AbortController()
 c.abort()
 assert.deepEqual(await godSqlMetadataRead(()=>{reads++;return Promise.resolve({data:null,error:null})},c.signal),{confirmed:false})
 assert.equal(reads,1)
})

test('SQL settings report saved only with an explicit receipt for the active environment',async()=>{
 const {confirmedGodSqlCredentialReply}=await import('../lib/god-managed-sql.ts')
 for(const environment of ['main','production']){
  assert.equal(confirmedGodSqlCredentialReply({ok:true,environment},environment),true)
  const other=environment==='main'?'production':'main'
  for(const response of [null,[],true,{}, {ok:true}, {ok:'true',environment}, {ok:false,environment}, {ok:true,environment:other}]){
   assert.equal(confirmedGodSqlCredentialReply(response,environment),false)
  }
 }
})
