import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const fixtureName='globalThis.__providerOAuthRefreshFixture'
const imports={
 'server-only':'export {}',
 './integration-store':'export const getManagedIntegrationConfig=(...a)=>'+fixtureName+'.read(...a);export const saveIntegrationCredentials=(...a)=>'+fixtureName+'.save(...a)',
 './provider-user-oauth':'export const refreshUserOAuthToken=(...a)=>'+fixtureName+'.refresh(...a);export const oauthStoredConfiguration=(...a)=>'+fixtureName+'.configuration(...a)',
}
const hooked=registerHooks({resolve(id,ctx,next){if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true};return next(id,ctx)}})
const {authorizedProviderOAuthConfig}=await import('../lib/administration/provider-user-oauth-refresh.ts').finally(()=>hooked.deregister())
const now=()=>Math.floor(Date.now()/1000)
const config=(approved,expiry)=>({
 BILLIT_OAUTH_ACCESS_TOKEN:'fixture-access-value',
 BILLIT_OAUTH_REFRESH_TOKEN:'fixture-refresh-value',
 BILLIT_OAUTH_EXPIRES_AT:String(expiry),
 BILLIT_OAUTH_ENV:approved
})
function fixture(t,stored,{fail=false,saveError=false,activeEnv='production'}={}){
 const db={},calls=[]
 const previous=process.env.UPT_BILLIT_OAUTH_ENV
 process.env.UPT_BILLIT_OAUTH_ENV=activeEnv
 t.after(()=>{if(previous===undefined)delete process.env.UPT_BILLIT_OAUTH_ENV;else process.env.UPT_BILLIT_OAUTH_ENV=previous})
 globalThis.__providerOAuthRefreshFixture={
  read:async(client,provider)=>{assert.equal(client,db);calls.push(['read',provider]);return stored},
  refresh:async(provider,token,env)=>{calls.push(['refresh',provider,token,env?.UPT_BILLIT_OAUTH_ENV??process.env.UPT_BILLIT_OAUTH_ENV]);return fail?null:{access:'rotated-access',refresh:'rotated-refresh',expires:String(now()+3600)}},
  configuration:(provider,token,env)=>{assert.equal(provider,'peppol');return {...config(env?.UPT_BILLIT_OAUTH_ENV??process.env.UPT_BILLIT_OAUTH_ENV,Number(token.expires)),BILLIT_OAUTH_ACCESS_TOKEN:token.access,BILLIT_OAUTH_REFRESH_TOKEN:token.refresh}},
  save:async(client,provider,fields)=>{assert.equal(client,db);calls.push(['save',provider,fields.BILLIT_OAUTH_ENV]);if(saveError)throw Error('fixture save failure')}
 }
 t.after(()=>delete globalThis.__providerOAuthRefreshFixture)
 return {calls,read:()=>authorizedProviderOAuthConfig(db,'peppol')}
}
test('Billit refresh stays pinned to the original grant environment when application defaults change',async t=>{
 for(const [approved,activeEnv] of [['sandbox','production'],['production','sandbox']])await t.test(approved,async sub=>{
  const f=fixture(sub,config(approved,now()-180),{activeEnv})
  const result=await f.read()
  assert.equal(result.BILLIT_OAUTH_ENV,approved)
  assert.deepEqual(f.calls,[['read','peppol'],['refresh','peppol','fixture-refresh-value',approved],['save','peppol',approved]])
 })
})
test('unverified or unavailable values do not produce a new saved grant',async t=>{
 for(const [value,options,error] of [
  [null,{},null],[{}, {},null],[config('invalid',now()-180),{},'oauth_environment_changed'],
  [config('sandbox','invalid'),{},'oauth_config_unavailable'],[config('sandbox',now()-180),{fail:true},'oauth_reauthorization_required'],
  [config('sandbox',now()-180),{saveError:true},'fixture save failure']
 ])await t.test(error??'unused',async sub=>{
  const f=fixture(sub,value,options)
  if(error)await assert.rejects(f.read(),new RegExp(error));else assert.equal(await f.read(),null)
  if(!options.fail&&!options.saveError)assert.deepEqual(f.calls,[['read','peppol']])
 })
 const valid=config('sandbox',now()+3600),f=fixture(t,valid)
 assert.equal(await f.read(),valid)
 assert.deepEqual(f.calls,[['read','peppol']])
})
