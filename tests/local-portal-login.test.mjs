import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {assertPortalLoginResult,loginBrowserContext,portalLoginRequest} from '../scripts/local-portal-login.mjs'

const origin='http://127.0.0.1:3000'
const actor={base:origin,portal:'administration',email:'qa@localhost.test',password:'isolated-test'}
test('production-mode browser checks use the real multipart login and require the signed cookie',async()=>{
 const context={
  request:{async post(endpoint,options){
   assert.equal(endpoint,origin+'/api/auth/portal-login')
   assert.deepEqual(options.multipart,{email:actor.email,password:actor.password,portal:actor.portal})
   assert.equal(options.headers.origin,origin)
   assert.equal(options.maxRedirects,0)
   return {status:()=>200,json:async()=>({success:true,redirectTo:'/portals/administration'})}
  }},
  cookies:async cookieOrigin=>{assert.equal(cookieOrigin,origin);return [{name:'sb-qa-auth-token',value:'fixture'}]},
 }
 assert.equal((await loginBrowserContext(context,actor)).pathname,'/portals/administration')
 await assert.rejects(loginBrowserContext({...context,cookies:async()=>[]},actor),/no Supabase session cookie/)
})
test('browser fixture login rejects nonlocal apps and non-approved or offsite server outcomes',async()=>{
 for(const base of ['https://crew.uptilldawn.workers.dev','http://127.0.0.1.example.org','http://127.0.0.1@example.org','file:///tmp/login'])
  assert.throws(()=>portalLoginRequest(base,actor.portal,actor.email,actor.password),/Isolated local app required/)
 for(const redirectTo of ['/pending-approval','/login/staff','//example.org','https://example.org','/\\example.org'])
  await assert.rejects(assertPortalLoginResult({status:200,json:async()=>({success:true,redirectTo})},actor.portal,origin))
 await assert.rejects(assertPortalLoginResult({status:200,json:async()=>({success:false,code:'wrong_portal'})},actor.portal,origin),/wrong_portal/)
})
test('the production browser suites no longer depend on a privileged QA login route',()=>{
 for(const name of ['administration-navigation-e2e','administration-peppol-e2e','administration-completion-e2e','administration-full-browser-e2e','god-mode-maker-e2e','15-bot-browser-test']){
  const script=readFileSync(new URL('../scripts/'+name+'.mjs',import.meta.url),'utf8')
  assert.match(script,/loginBrowserContext\(context,/)
  assert.doesNotMatch(script,/api\/test-auth-session/)
 }
 const navigation=readFileSync(new URL('../scripts/administration-navigation-e2e.mjs',import.meta.url),'utf8')
 assert.match(navigation,/loginPage\.locator\('button\[type="submit"\]'\)\.click\(\)/)
})
