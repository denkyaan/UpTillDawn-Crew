import test from 'node:test'
import assert from 'node:assert/strict'
import {buildAppWideInventory} from './app-wide-coverage-inventory.mjs'

const baseline=buildAppWideInventory()
test('the entire source route inventory agrees with the runtime registry',()=>{
 assert.equal(new Set(baseline.pages.map(x=>x.path)).size,baseline.counts.pageTemplates)
 assert.ok(baseline.counts.pageTemplates>=101)
 assert.ok(baseline.counts.nativeActionIds>=163)
 assert.deepEqual(baseline.apiManifestGaps,[])
 assert.deepEqual(baseline.undeclaredApiIds,[])
 assert.deepEqual(baseline.apiMethods.filter(x=>x.implementation!=='native-handler').map(x=>[x.method,x.pattern,x.implementation]),[
  ['POST','/api/test-auth-session','excluded-source-only']
 ])
 assert.equal(baseline.pagesWithoutBoundBrowserObservation.length,baseline.counts.pageTemplates)
 assert.equal(baseline.actionsWithoutBoundPersistence.length,baseline.counts.nativeActionIds)
})

test('only exact-run evidence is attributed to the right route, and a redirect is not page content',()=>{
 const binding={sha:'f'.repeat(40),run:'123',attempt:'1'}
 const artifact={validatedSha:binding.sha,runId:binding.run,runAttempt:binding.attempt}
 const screens={...artifact,scope:'local-next-vite-browser-with-native-read-adapter',rows:[
  {role:'anonymous',kind:'public-entry',path:'public-case-label',requestedPath:'/q/disposable-qr-code',language:'de',device:'mobile',viewState:'anonymous-redirect'},
  {role:'administration',kind:'deep',path:'/portals/administration/modules/artists/new',language:'en',device:'desktop',viewState:'content'}
 ]}
 const [id,other]=baseline.actions.map(x=>x.id)
 const actions={...artifact,scope:'disposable-loopback-native-handlers-with-signed-users',operations:[
  {id,outcome:'positive',persistenceVerified:true},{id:other,outcome:'positive',persistenceVerified:false}
 ]}
 const same=buildAppWideInventory({binding,actions,screens,transport:{...artifact,actionCount:baseline.counts.nativeActionIds,actions:[{id,transport:'pass'}]}})
 assert.equal(same.pages.find(x=>x.path==='/q/:code').observations[0].view,'anonymous-redirect')
 assert.equal(same.pages.find(x=>x.path.endsWith('/artists/:id')).observations.length,0)
 assert.equal(same.pages.find(x=>x.path==='/portals/administration/modules/artists/new').observations.length,1)
 assert.equal(same.pages.find(x=>x.path==='/admin/management/artists/new').observations.length,0)
 assert.equal(same.actions.find(x=>x.id===id).verifiedPersisted,true)
 assert.equal(same.actions.find(x=>x.id===id).signedTransportMatrix,true)
 assert.equal(same.actions.find(x=>x.id===other).verifiedPersisted,false)
 const stale=buildAppWideInventory({binding:{...binding,attempt:'2'},actions,screens})
 assert.equal(stale.pagesWithoutBoundBrowserObservation.length,baseline.counts.pageTemplates)
 assert.equal(stale.actionsWithoutBoundPersistence.length,baseline.counts.nativeActionIds)
})
