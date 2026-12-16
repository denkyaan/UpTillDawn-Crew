import test from 'node:test'
import assert from 'node:assert/strict'
import {providerProbeStatus} from '../lib/administration/provider-probe-status.ts'

test('connection state must carry the right signed diagnostic scope to show success',()=>{
 for(const provider of ['sumup','documenso','banking','peppol']){
  const scope=provider==='banking'?'bank_accounts_read_only':'credentials_only'
  for(const status of ['connected','not_configured','unauthorized','unavailable'])
   assert.equal(providerProbeStatus(provider,200,{status,scope}),status)
  assert.equal(providerProbeStatus(provider,200,{status:'needs_account_access',scope}),
   provider==='banking'?'needs_account_access':'unavailable')
  for(const payload of [null,[],{status:'connected'},{status:'connected',scope:'unknown'},{status:'ok',scope}])
   assert.equal(providerProbeStatus(provider,200,payload),'unavailable')
  assert.equal(providerProbeStatus(provider,503,{status:'connected',scope}),'unavailable')
 }
})

test('delegated authorization failures are not mislabeled as missing or rejected stored keys',()=>{
 const payload={status:'unavailable',error:'provider_reauthorization_required'}
 assert.equal(providerProbeStatus('sumup',409,payload),'reauthorization')
 assert.equal(providerProbeStatus('peppol',409,payload),'reauthorization')
 assert.equal(providerProbeStatus('banking',409,payload),'unavailable')
 for(const code of [200,401,403,503])assert.equal(providerProbeStatus('sumup',code,payload),'unavailable')
 assert.equal(providerProbeStatus('sumup',409,{error:'unknown'}),'unavailable')
})
