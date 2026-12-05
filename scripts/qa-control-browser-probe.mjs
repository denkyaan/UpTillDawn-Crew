import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs'
import {dirname} from 'node:path'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../modern/src/api/runtime-scope.ts'

const supportedRoles=new Set(['anonymous','head_admin','left_hand','right_hand','responsible','staff','administration','promotion','maker'])
const interactions={button:['click','tap','press','long-press'],link:['click','tap','press','long-press'],input:['fill','check','select','press'],
 form:['submit','press'],disclosure:['click','tap','press'],keyboard:['press'],
 'menu-item':['click','tap','press','long-press'],tab:['click','tap','press'],'pointer-gesture':['long-press']}
const testTactics=new Set(['navigation','toggle','validation','persisted','authorization-denied','download','input-value'])
export const isValidControlInteraction=(kind,interaction)=>Object.hasOwn(interactions,kind)&&interactions[kind].includes(interaction)
const permittedKeys=new Set(['Enter','Space','Escape','Tab','Shift+Tab','ArrowDown','ArrowUp','ArrowLeft','ArrowRight'])
const isExactLocal=origin=>/^http:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d{0,4}$/.test(origin)
/** Call on a real Playwright page whose network is already isolated. Loopback
 * origin and a GUID for the fixture are insufficient without the enclosing
 * established disposable harness, and this helper must never be used on Main. */
export function createControlProbe({reportPath,binding,origin,verifiedDisposable,virtualMain=null}){
 assert.equal(verifiedDisposable,true,'Caller must enforce disposable browser/network/database scope')
 assert.ok(isExactLocal(origin)||(origin===MAIN_ORIGIN&&virtualMain?.database==='http://127.0.0.1:54321'&&virtualMain?.assets==='http://127.0.0.1:4179'&&virtualMain?.interceptedDatabase===MAIN_QA_DATABASE&&virtualMain?.allRequestsIntercepted===true),'Only loopback or exact isolated virtual Main can own interactive evidence')
 assert.ok(binding&&/^[a-f0-9]{40}$/.test(binding.validatedSha)&&/^\d+$/.test(binding.runId)&&/^\d+$/.test(binding.runAttempt))
 const scope='disposable-loopback-browser-user-controls'
 const existing=existsSync(reportPath)?JSON.parse(readFileSync(reportPath,'utf8')):null
 if(existing)assert.ok(existing.scope===scope&&Object.keys(binding).every(k=>binding[k]===existing[k])&&Array.isArray(existing.rows),'Refusing to overwrite an unrelated evidence artifact')
 const rows=existing?.rows??[]
 const save=()=>{
  mkdirSync(dirname(reportPath),{recursive:true})
  const tmp=reportPath+'.tmp'
  writeFileSync(tmp,JSON.stringify({...binding,scope,rows},null,2)+'\n',{mode:0o600})
  renameSync(tmp,reportPath)
 }
 return async function verify({page,controlId,kind,role,device,language,path,selector,interaction,input=null,key=null,touchAction=null,
   effect,assertEffect,fixture=null,instance=null,timeout=5000}){
  assert.ok(supportedRoles.has(role)&&['mobile','desktop'].includes(device)&&['nl','fr','en','de'].includes(language))
  assert.ok(/^[-/_().[\]\w]+:\d+:\d+:(button|link|input|form|disclosure|keyboard|menu-item|tab|pointer-gesture)$/.test(controlId)&&controlId.endsWith(':'+kind))
  assert.ok(isValidControlInteraction(kind,interaction)&&testTactics.has(effect))
  assert.ok(instance===null||/^[a-z][a-z0-9-]{0,47}$/.test(instance),'Only static non-identifying control instances are allowed')
  assert.ok(typeof assertEffect==='function'&&typeof selector==='string'&&selector.length>0)
  assert.ok(path.startsWith('/')&&!path.startsWith('//')&&new URL(path,origin).origin===origin)
  assert.ok(new URL(page.url()).origin===origin&&new URL(page.url()).pathname===new URL(path,origin).pathname,'Wrong app route')
  if(interaction==='press')assert.ok(permittedKeys.has(key),'Unreviewed keyboard action')
  if(effect==='persisted')assert.ok(fixture&&fixture.owned===true&&typeof fixture.verifyPersisted==='function'&&typeof fixture.cleanupAndVerify==='function','Write actions require disposable owned fixtures')
  const row={controlId,kind,role,device,language,path:new URL(path,origin).pathname,interaction,effect,...(instance===null?{}:{instance}),outcome:'failed',assertionPassed:false}
  try{
   const target=page.locator(selector)
   assert.equal(await target.count(),1,'The control selector must match exactly one element')
   assert.ok(await target.isVisible(),'No hidden controls')
   assert.ok(await target.isEnabled(),'Disabled controls cannot provide positive interaction evidence')
   const perform=async()=>{
    if(interaction==='press')return target.press(key,{timeout})
    if(interaction==='fill')return target.fill(input,{timeout})
    if(interaction==='select')return target.selectOption(input,{timeout})
    if(interaction==='submit')return target.getByRole('button',{name:input,exact:true}).click({timeout})
    if(interaction==='long-press'){
     assert.equal(device,'mobile','Long press requires the touch viewport')
     assert.equal(typeof touchAction,'function','Long press requires a real touch driver')
     return touchAction({page,target,timeout})
    }
    return target[interaction]({timeout})
   }
   // The caller can set up event/response listeners before invoking perform.
   let acted=false
   const effectPassed=await assertEffect(async()=>{assert.equal(acted,false,'A ledger case runs the named action only once');acted=true;await perform()})
   assert.equal(acted,true,'No browser interaction executed')
   assert.equal(effectPassed,true,'Expected interactive effect not verified')
   assert.equal(new URL(page.url()).origin,origin,'Unexpected origin')
   row.assertionPassed=true
   if(effect==='persisted'){
    row.fixtureOwned=true
    row.persistenceVerified=await fixture.verifyPersisted()===true
    assert.ok(row.persistenceVerified,'Persisted side effect not verified')
   }
   row.outcome='pass'
  }finally{
   try{
    if(effect==='persisted'){
     row.cleanupVerified=await fixture.cleanupAndVerify()===true
     if(!row.cleanupVerified)throw Error('Owned fixture cleanup not verified')
    }
   }catch(error){row.outcome='failed';throw error}
   finally{rows.push(row);save()}
  }
  return row
 }
}
