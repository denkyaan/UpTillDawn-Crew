import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {classifyHostedClientContext,classifyHostedStaffLogin,hostedStaffLoginDestination,hostedShellSignal,hostedShellFailure} from './hosted-native-browser-shell-diagnostics.mjs'
test('a 200 is not enough: only the authorized Staff success response counts',()=>{
 assert.equal(hostedStaffLoginDestination({success:true,redirectTo:'/'}),MAIN_ORIGIN+'/')
 for(const body of [{error:'test'},{success:true,redirectTo:'/pending-approval'},{success:true,redirectTo:'//example.test/'}])
  assert.equal(hostedStaffLoginDestination(body),null)
})
test('routing health labels contain no path, query, fixture or request body',()=>{
 assert.equal(hostedShellSignal(MAIN_ORIGIN+'/login/staff','GET','document'),null)
 assert.equal(hostedShellSignal(MAIN_ORIGIN+'/?private=fixture','GET','document'),'document')
 assert.equal(hostedShellSignal(MAIN_ORIGIN+'/assets/example.js','GET','script'),'asset')
 assert.equal(hostedShellSignal(MAIN_QA_DATABASE+'/rest/v1/rpc/upt_current_session_context','POST','fetch'),'session')
 assert.equal(hostedShellSignal('https://example.test/a?token=redacted','GET','document'),null)
 const base={current:MAIN_ORIGIN+'/',cookiePresent:true,documentStatus:200,sessionStatus:200}
 for(const [delta,expected] of [
  [{},'SHELL_HYDRATION'],[{cookiePresent:false},'SHELL_NO_BROWSER_COOKIE'],[{documentStatus:404},'SHELL_DOCUMENT_HTTP'],
  [{assetFailed:true},'SHELL_ASSET_HTTP'],[{sessionStatus:403},'SHELL_SIGNED_DATABASE_HTTP'],[{pageError:true},'SHELL_CLIENT_ERROR'],
  [{current:MAIN_ORIGIN+'/login?data=secret'},'SHELL_CONTEXT_NOT_REQUESTED'],[{dispatchError:true},'SHELL_TRANSPORT_ERROR'],
 ])assert.equal(hostedShellFailure({...base,...delta}),expected)
})

test('native form is classified from the private binding at fulfillment time',()=>{
 const response=value=>({status:200,headers:{'x-uptilldawn-auth-runtime':'native-original-source'},body:Buffer.from(value)})
 assert.equal(classifyHostedStaffLogin(response('{"success":true,"redirectTo":"/"}')),'FORM_ACCEPTED')
 assert.equal(classifyHostedStaffLogin(response('{"error":"private text"}')),'FORM_RESULT')
 assert.equal(classifyHostedStaffLogin(response('{invalid')),'FORM_BODY_INVALID')
 assert.equal(classifyHostedStaffLogin(response('')),'FORM_BODY_SIZE')
 assert.equal(classifyHostedStaffLogin({...response('{}'),headers:{}}),'FORM_WRONG_RUNTIME')
})

test('all issued chunks must reach the browser with identical values and remain readable',async()=>{
 const {expectedSessionCookieState}=await import('./hosted-native-browser-shell-diagnostics.mjs')
 const prefix='qa-auth-token',header=prefix+'.0=one; Path=/; Secure\n'+prefix+'.1=two; Path=/; Secure'
 const issued=[{name:prefix+'.0',value:'one',httpOnly:false},{name:prefix+'.1',value:'two',httpOnly:false}]
 assert.equal(expectedSessionCookieState(header,issued,prefix),'BROWSER_SESSION_COOKIE_MATCH')
 assert.equal(expectedSessionCookieState(header,issued.slice(0,1),prefix),'BROWSER_SESSION_COOKIE_CHUNKS')
 assert.equal(expectedSessionCookieState(header,[issued[0],{...issued[1],httpOnly:true}],prefix),'BROWSER_SESSION_COOKIE_NOT_READABLE')
 assert.equal(expectedSessionCookieState(header,[issued[0],{...issued[1],value:'wrong'}],prefix),'BROWSER_SESSION_COOKIE_VALUE')
 assert.equal(expectedSessionCookieState('other=value; Path=/',issued,prefix),'SERVER_SESSION_COOKIE_MISSING')
 assert.equal(expectedSessionCookieState(prefix+'.0=wrong; Max-Age=0\n'+header,issued,prefix),'BROWSER_SESSION_COOKIE_MATCH')
})

test('browser auth redirects distinguish document storage, browser transport and signed role data',()=>{
 const fixtureId='fixed-fixture',token='Bearer aaa.bbb.ccc'
 const response={status:200,body:Buffer.from(JSON.stringify([{id:fixtureId,role:'staff',approved:true,account_blocked:false,is_owner:false}]))}
 assert.equal(classifyHostedClientContext(token,response,fixtureId),'matched')
 assert.equal(classifyHostedClientContext(token,response,'wrong'),'identity')
 assert.equal(classifyHostedClientContext('different secret',response,fixtureId),'unsigned')
 assert.equal(classifyHostedClientContext(token,{status:401},fixtureId),'http')
 const b={current:MAIN_ORIGIN+'/login',cookiePresent:true,documentStatus:200,sessionStatus:200}
 for(const [delta,label] of [
  [{browserStorage:false},'SHELL_DOCUMENT_COOKIE_MISSING'],
  [{clientContextFailed:true},'SHELL_CONTEXT_BROWSER_NETWORK'],
  [{clientContext:'unsigned'},'SHELL_CONTEXT_NO_BEARER'],
  [{clientContext:'identity'},'SHELL_CONTEXT_INVALID'],
  [{clientContext:'matched'},'SHELL_REDIRECT_WITH_VALID_CONTEXT'],
 ])assert.equal(hostedShellFailure({...b,...delta}),label)
})

test('form stall distinguishes native validity and actual binding response delivery',async()=>{
 const {classifyHostedFormStall}=await import('./hosted-native-browser-shell-diagnostics.mjs')
 assert.equal(classifyHostedFormStall({form:{activation:true,invalid:true}}),'FORM_BROWSER_VALIDATION')
 assert.equal(classifyHostedFormStall({form:{activation:true}}),'FORM_ACTIVATION_NO_SUBMIT')
 assert.equal(classifyHostedFormStall({form:{submit:true}}),'FORM_SUBMIT_NO_REQUEST')
 assert.equal(classifyHostedFormStall({requestSeen:true}),'FORM_REQUEST_NO_RESPONSE')
 assert.equal(classifyHostedFormStall({requestSeen:true,responseSeen:true}),'FORM_RESPONSE_NOT_DELIVERED')
})

test('private browser destinations and actual role remain exact for the four operational fixtures',()=>{
 for(const [portal,path] of [['staff','/'],['responsible','/'],['promotion','/portals/promotion'],['administration','/portals/administration']]){
  assert.equal(hostedStaffLoginDestination({success:true,redirectTo:path},portal),MAIN_ORIGIN+path)
  assert.equal(hostedStaffLoginDestination({success:true,redirectTo:'/admin'},portal),null)
 }
 assert.throws(()=>hostedStaffLoginDestination({success:true,redirectTo:'/maker-mode'},'maker'),/ROLE_SCOPE/)
 assert.throws(()=>hostedStaffLoginDestination({success:true,redirectTo:'/admin'},'admin'),/ROLE_SCOPE/)
 const sample=role=>({status:200,body:Buffer.from(JSON.stringify([{id:'fixture',role,approved:true,account_blocked:false,is_owner:false}]))})
 assert.equal(classifyHostedClientContext('Bearer aaa.bbb.ccc',sample('responsible_lead'),'fixture','responsible'),'matched')
 assert.equal(classifyHostedClientContext('Bearer aaa.bbb.ccc',sample('staff'),'fixture','responsible'),'identity')
})
