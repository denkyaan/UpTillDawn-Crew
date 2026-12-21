import test from 'node:test'
import assert from 'node:assert/strict'
import {externalServicesReadiness,externalServicesCopy} from '../lib/administration/external-services-readiness.ts'

const configurations=[
 ['cloudmersive','needs_configuration',{CLOUDMERSIVE_OCR_API_KEY:'synthetic-ocr'}],
 ['documenso','needs_configuration',{DOCUMENSO_BASE_URL:'https://signing.example.invalid',DOCUMENSO_API_KEY:'synthetic-documenso'}],
 ['peppol','provider_required',{BILLIT_SANDBOX_PARTY_ID:'synthetic-party',BILLIT_SANDBOX_API_KEY:'synthetic-peppol'}],
 ['weeztix','manual_available',{WEEZTIX_SCANNING_ENABLED:'true',WEEZTIX_ACCESS_TOKEN:'synthetic-scanner',WEEZTIX_ACTIVE_EVENT_ID:'synthetic-event'}],
 ['sumup','manual_available',{SUMUP_API_KEY:'synthetic-register',SUMUP_MERCHANT_CODE:'synthetic-store'}],
 ['banking','manual_available',{PONTO_CLIENT_ID:'synthetic-account',PONTO_CLIENT_SECRET:'synthetic-bank'}],
]

for(const [id,fallback,complete] of configurations)test(id+' reports incomplete setup and never equates credentials with live availability',()=>{
 const required=Object.keys(complete)
 const state=env=>externalServicesReadiness(env).find(service=>service.id===id)
 for(const key of required){
  for(const unavailable of [undefined,'',' \t\n ']){
   const result=state({...complete,[key]:unavailable})
   assert.equal(result.state,fallback,key)
   assert.deepEqual([...result.setupVariables].sort(),[...required].sort())
  }
 }
 const result=state(complete)
 assert.equal(result.state,'credentials_present')
 assert.match(result.docsUrl,/^https:\/\//)
 for(const value of Object.values(complete))if(value.startsWith('synthetic-'))assert.doesNotMatch(JSON.stringify(result),new RegExp(value))
})

test('normal operator changes cannot advertise live services from unverified selections',()=>{
 for(const mode of [undefined,'false','TRUE','disabled']){
  const rows=externalServicesReadiness({WEEZTIX_SCANNING_ENABLED:mode,WEEZTIX_ACCESS_TOKEN:'synthetic-token',
   WEEZTIX_ACTIVE_EVENT_ID:'synthetic-event',EVENTPAY_API_KEY:'synthetic-eventpay'})
  assert.equal(rows.find(row=>row.id==='weeztix').state,'manual_available')
  assert.equal(rows.find(row=>row.id==='eventpay').state,'provider_required')
  assert.equal(rows.find(row=>row.id==='eventix').state,'manual_available')
  for(const locale of ['nl','fr','en','de']){
   const copy=externalServicesCopy[locale]
   for(const {id,state} of rows){
    assert.ok(copy.names[id]?.length>0)
    assert.ok(copy.instructions[id]?.length>=24)
    assert.ok(copy.states[state]?.length>0)
   }
  }
 }
})

test('a provider dashboard page is not the signing service origin and leaves manual guidance intact',()=>{
 for(const origin of ['not yet configured','https://signing.example.invalid/account',
  'https://signing.example.invalid/?view=account','https://signing.example.invalid/#setup']){
  const service=externalServicesReadiness({DOCUMENSO_BASE_URL:origin,DOCUMENSO_API_KEY:'synthetic-document'}).find(row=>row.id==='documenso')
  assert.equal(service.state,'needs_configuration')
  assert.ok(service.docsUrl)
 }
})
