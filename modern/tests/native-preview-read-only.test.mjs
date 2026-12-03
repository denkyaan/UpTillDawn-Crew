import test from 'node:test'
import assert from 'node:assert/strict'
import {inactivePreviewDenial,INACTIVE_PREVIEW_FLAG} from '../src/api/native-preview-read-only.ts'
import {releaseTopology} from '../scripts/standalone-release-plan.mjs'
const t=releaseTopology()
const profile={...t.main.vars,[INACTIVE_PREVIEW_FLAG]:'true'}
const req=(path,method='GET',origin=t.mainOrigin)=>new Request(origin+path,{method})
test('preview allows exactly the two intended reads without authenticating a caller itself',()=>{
 for(const path of ['/api/v1/health','/api/v1/session'])assert.equal(inactivePreviewDenial(req(path),profile),null)
 for(const path of ['/auth/callback','/api/auth/account-action','/api/integrations/sumup/callback','/api/v1/session/','/api/admin/report']){
  for(const method of ['GET','HEAD','POST','PUT','PATCH','DELETE'])assert.equal(inactivePreviewDenial(req(path,method),profile)?.status,403)
 }
 assert.equal(inactivePreviewDenial(req('/api/v1/session','POST'),profile)?.status,403)
})
test('preview refuses wrong host, production, spelling and every incoherent configuration',()=>{
 assert.equal(inactivePreviewDenial(req('/api/v1/health','GET',t.productionOrigin),profile)?.status,403)
 assert.equal(inactivePreviewDenial(req('/api/v1/health','GET',t.productionOrigin),{...t.production.vars,[INACTIVE_PREVIEW_FLAG]:'true'})?.status,403)
 for(const flag of [INACTIVE_PREVIEW_FLAG,'UPT_MIGRATION_ALLOW_WRITES','UPT_MIGRATION_OAUTH_ENABLED','UPT_MIGRATION_SCANNING_ENABLED','UPT_MIGRATION_EMAIL_CALLBACK_READY']){
  assert.equal(inactivePreviewDenial(req('/api/v1/health'),{...profile,[flag]:'misconfigured'})?.status,403)
 }
})
test('existing candidate and locally isolated full standalone mode are unaffected when preview is unset',()=>{
 assert.equal(inactivePreviewDenial(req('/api/auth/account-action','POST'),t.main.vars),null)
})
