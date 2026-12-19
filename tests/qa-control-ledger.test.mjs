import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createControlLedgerBuilder,exactSourceControlId} from '../scripts/qa-control-ledger.mjs'
import {createControlProbe} from '../scripts/qa-control-browser-probe.mjs'

const binding={validatedSha:'c'.repeat(40),runId:'53',runAttempt:'1'}
const standalone={...binding,scope:'local-next-vite-browser-with-native-read-adapter',rows:[{role:'staff',path:'/login/staff',device:'desktop',language:'nl',kind:'public-entry',viewState:'anonymous-screen'}]}
const backend={...binding,scope:'disposable-loopback-native-handlers-with-signed-users',operations:[{id:'one',outcome:'positive',persistenceVerified:true}]}
const buildControlLedger=createControlLedgerBuilder()
const noClicks=buildControlLedger({binding,screens:standalone,actionMatrix:backend})
const route=noClicks.routes.find(r=>r.route==='/login/:portal')??noClicks.routes.find(r=>r.route==='/login/staff')??noClicks.routes.find(r=>r.route==='/login')
const candidate=noClicks.controls.find(c=>route.candidateIds.includes(c.id)&&c.kind==='button')
const scenario={controlId:candidate.id,kind:'button',role:'staff',device:'desktop',language:'nl',path:'/login/staff',interaction:'click',effect:'navigation',outcome:'pass',assertionPassed:true}
test('the isolated login recorder resolves five unique source control IDs',()=>{
 const file='components/auth/login-form.tsx'
 const ids=[
  exactSourceControlId(file,'input',{id:'email'}),
  exactSourceControlId(file,'input',{id:'password'}),
  exactSourceControlId(file,'button',{type:'button'},'button','onPointerDown'),
  exactSourceControlId(file,'button',{type:'submit'}),
  exactSourceControlId(file,'Link',{href:'/forgot-password'}),
 ]
 assert.equal(new Set(ids).size,5)
})
const artifact=rows=>({...binding,scope:'disposable-loopback-browser-user-controls',rows})

test('inventory includes all known control kinds, does not turn a rendered page or signed backend write into a click',()=>{
 assert.ok(noClicks.counts.controls>1000&&noClicks.counts.routes>80)
 assert.ok(['link','button','input','form','disclosure','keyboard','pointer-gesture'].every(kind=>noClicks.counts.controlsByKind[kind]>0))
 assert.equal(noClicks.counts.controls,noClicks.counts.sourceControlsWithoutVerifiedInteraction)
 assert.equal(noClicks.counts.signedBackendActionsWithPersistence,1)
 assert.equal(route.roles.find(r=>r.role==='staff').pageCases,1)
 assert.equal(route.roles.find(r=>r.role==='staff').roleExposure,'observed-page-only')
})

test('counts one exact browser control case only; refuses wrong binding, unknown id and non-owned write',()=>{
 const interactive=artifact([scenario,scenario,{...scenario,controlId:'unknown'},{...scenario,effect:'persisted',persistenceVerified:true},
  {...scenario,interaction:'fill'},{...scenario,interaction:'long-press'}])
 const report=buildControlLedger({binding,interactive})
 assert.equal(report.counts.sourceControlsWithVerifiedInteraction,1)
 assert.equal(report.counts.verifiedRouteRoleControlCases,1)
 assert.equal(buildControlLedger({binding,interactive:{...interactive,runAttempt:'2'}}).counts.sourceControlsWithVerifiedInteraction,0)
})

test('probe performs named action, requires observed effect, guards writes and records failed proof/cleanup',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'qa-controller-'))
 const origin='http://127.0.0.1:4179',reportPath=join(folder,'proof.json')
 let clicks=0,cleaned=0,enabled=true
 const page={url:()=>origin+'/login/staff',locator:()=>({count:async()=>1,isVisible:async()=>true,isEnabled:async()=>enabled,click:async()=>{clicks++}})}
 try{
  assert.throws(()=>createControlProbe({origin:'https://example.com',binding,reportPath,verifiedDisposable:true}),/loopback/)
  const probe=createControlProbe({origin,binding,reportPath,verifiedDisposable:true})
  const request={...scenario,selector:'button',page}
  await assert.rejects(probe({...request,effect:'persisted',assertEffect:async()=>true}),/owned/)
  await assert.rejects(probe({...request,assertEffect:async()=>true}),/No browser interaction/)
  const success=await probe({...request,assertEffect:async perform=>{await perform();return true}})
  assert.equal(success.outcome,'pass')
  await assert.rejects(probe({...request,effect:'persisted',assertEffect:async perform=>{await perform();return true},
   fixture:{owned:true,verifyPersisted:async()=>true,cleanupAndVerify:async()=>{cleaned++;return false}}}),/cleanup/)
  enabled=false
  await assert.rejects(probe({...request,assertEffect:async perform=>{await perform();return true}}),/Disabled controls/)
  assert.equal(clicks,2)
  assert.equal(cleaned,1)
  assert.deepEqual(JSON.parse(readFileSync(reportPath,'utf8')).rows.map(r=>r.outcome),['failed','pass','failed','failed'])
 }finally{rmSync(folder,{recursive:true,force:true})}
})

test('Office draft controls are bound to their real route and reused date fields are distinct scenarios',()=>{
 const file='app/(app)/portals/administration/modules/[slug]/page.tsx'
 const widgets=[
  exactSourceControlId(file,'summary',{'data-qa-control':'office-draft-disclosure'}),
  exactSourceControlId(file,'input',{'data-qa-control':'office-draft-name'}),
  exactSourceControlId(file,'button',{'data-qa-control':'office-draft-save'}),
  exactSourceControlId('components/events/geoapify-place-fields.tsx','input',{'data-qa-control':'event-place-venue'}),
  exactSourceControlId('components/events/geoapify-place-fields.tsx','input',{'data-qa-control':'event-place-address'}),
  exactSourceControlId('components/events/geoapify-place-fields.tsx','input',{name:'latitude'}),
  exactSourceControlId('components/events/geoapify-place-fields.tsx','input',{name:'longitude'}),
  exactSourceControlId('components/crew/date-input.tsx','input',{type:'datetime-local'}),
 ]
 const path='/portals/administration/modules/events'
 assert.ok(widgets.every(id=>noClicks.routes.find(r=>r.route===path).candidateIds.includes(id)))
 const date={...scenario,path,controlId:widgets.at(-1),role:'administration',kind:'input',interaction:'fill',effect:'input-value'}
 const actual=buildControlLedger({binding,interactive:artifact([
  {...date,instance:'starts-at'},{...date,instance:'ends-at'},{...date,instance:'email@example.com'},
 ])})
 assert.equal(actual.counts.sourceControlsWithVerifiedInteraction,1)
 assert.equal(actual.counts.verifiedRouteRoleControlCases,2)
})

test('all eight signed Office navigation proofs map to unique source controls on the route clicked',()=>{
 const modules='app/(app)/portals/administration/modules/[slug]/page.tsx'
 const personnel='app/(app)/portals/administration/personnel/page.tsx'
 const map=[
  ['app/(app)/portals/[portal]/page.tsx','office-operations-open',''],
  [modules,'office-events-open','/modules/events'],
  [modules,'office-event-tasks-open','/modules/tasks'],
  [modules,'office-logistics-workspace','/modules/logistics'],
  [modules,'office-platform-open','/modules/settings'],
  [personnel,'office-personnel-approvals','/personnel'],
  [personnel,'office-personnel-management','/personnel'],
  [modules,'office-event-row','/modules/events'],
 ]
 const ids=map.map(([file,anchor])=>exactSourceControlId(file,'Link',{'data-qa-control':anchor}))
 assert.equal(new Set(ids).size,map.length)
 for(const [index,[,,suffix]] of map.entries()){
  const exact='/portals/administration'+suffix
  const allowed=noClicks.routes.find(r=>r.route===exact)??noClicks.routes.find(r=>r.route==='/portals/administration/modules/:slug')
  assert.ok(allowed?.candidateIds.includes(ids[index]),exact+' '+ids[index])
 }
})

test('reusing a source snapshot never reuses observations or mutable returned records',()=>{
 const first=buildControlLedger({binding,screens:standalone,interactive:artifact([scenario])})
 const found=first.controls.find(control=>control.id===candidate.id)
 const expected=found.identity.id
 found.identity.id='mutated'
 found.handlers.push('synthetic-mutation')
 first.routes.find(r=>r.route===route.route).candidateIds.length=0
 const second=buildControlLedger({binding})
 assert.equal(second.counts.sourceControlsWithVerifiedInteraction,0)
 const record=second.controls.find(control=>control.id===candidate.id)
 assert.equal(record.identity.id,expected)
 assert.equal(record.handlers.includes('synthetic-mutation'),false)
 assert.ok(second.routes.find(r=>r.route===route.route).candidateIds.includes(candidate.id))
 assert.ok(second.routes.every(r=>r.executed.length===0&&r.pageObservations.length===0))
})
