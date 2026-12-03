import {sha256Bytes} from '../scripts/main-standalone-asset-evidence.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {planMainReadOnlyComparison} from '../scripts/main-standalone-readonly-plan.mjs'
import {releaseTopology} from '../scripts/standalone-release-plan.mjs'

const p=releaseTopology()
const expectedSha='a'.repeat(40)
const now=Date.parse('2026-12-02T22:00:00Z')
const rollback={worker:p.mainExistingName,validatedSha:expectedSha,readOnly:true,activeVersionIdentified:true,
 versionMetadataVerified:true,productionTouched:false,percentage:100,observedAt:'2026-12-02T21:59:58Z',
 deploymentId:'11111111-1111-4111-8111-111111111111',versionId:'22222222-2222-4222-8222-222222222222',scriptEtag:'8'.repeat(64)}
const assetManifest=[['index.html',sha256Bytes('root')],['assets/app.js',sha256Bytes('app')]]
const candidate={validatedSha:expectedSha,runtimeTarget:'main-standalone',workerOrigin:p.mainOrigin,
 projectUrl:p.main.vars.SUPABASE_URL,legacyServiceBindings:0,publicWrites:false,oauth:false,scanning:false,emailCallbacks:false,
 dryRunOnly:true,published:false,bundleSha256:'7'.repeat(64),assetsSha256:sha256Bytes(JSON.stringify(assetManifest)),assetManifest}
const buildEnv={VITE_SUPABASE_URL:p.main.vars.SUPABASE_URL,VITE_SUPABASE_ANON_KEY:p.main.vars.SUPABASE_ANON_KEY,
 VITE_MIGRATION_ALLOW_WRITES:'false',VITE_MIGRATION_SCANNING_ENABLED:'false'}
const opts={expectedSha,rollback,candidate,buildEnv,now}
test('read-only comparison plan keeps default legacy traffic and cannot activate either app',()=>{
 const r=planMainReadOnlyComparison(opts)
 assert.equal(r.worker,'uptilldawn-main')
 assert.equal(r.legacy.percentage,100)
 assert.deepEqual(r.candidate,{bundleSha256:candidate.bundleSha256,assetsSha256:candidate.assetsSha256,assetManifest,percentage:0,published:false,attached:false})
 assert.equal(r.allowCutover,false)
 assert.equal(r.trafficChanged,false)
 assert.equal(r.productionTouched,false)
 assert.ok(!JSON.stringify(r).includes(p.main.vars.SUPABASE_ANON_KEY))
})
test('refuse wrong revision, stale/split or unverified rollback evidence',()=>{
 assert.throws(()=>planMainReadOnlyComparison({...opts,expectedSha:'b'.repeat(40)}),/EXACT_SHA/)
 assert.throws(()=>planMainReadOnlyComparison({...opts,now:now+60*60*1000}),/FRESH_LEGACY_READBACK/)
 for(const bad of [{percentage:90},{versionMetadataVerified:false},{worker:'uptilldawn-crew'}]){
  assert.throws(()=>planMainReadOnlyComparison({...opts,rollback:{...rollback,...bad}}),/RETAINED_LEGACY_VERSION/)
 }
})
test('refuse any candidate with wrong host, production data, live writes, mail or legacy dependency',()=>{
 for(const bad of [{workerOrigin:p.productionOrigin},{projectUrl:p.production.vars.SUPABASE_URL},
  {legacyServiceBindings:1},{publicWrites:true},{oauth:true},{scanning:true},{emailCallbacks:true},{published:true}]){
  assert.throws(()=>planMainReadOnlyComparison({...opts,candidate:{...candidate,...bad}}),/ISOLATED_READ_ONLY_BUNDLE/)
 }
 assert.throws(()=>planMainReadOnlyComparison({...opts,buildEnv:{...buildEnv,VITE_MIGRATION_ALLOW_WRITES:'true'}}),/BUILD_SCOPE/)
})

test('rejects a detached or path-ambiguous artifact manifest',()=>{
 for(const files of [[...assetManifest,['assets/../file.js','0'.repeat(64)]],[...assetManifest,assetManifest[0]],assetManifest.slice(1)]){
  assert.throws(()=>planMainReadOnlyComparison({...opts,candidate:{...candidate,assetManifest:files,assetsSha256:sha256Bytes(JSON.stringify(files))}}),/ISOLATED_READ_ONLY_BUNDLE/)
 }
 assert.throws(()=>planMainReadOnlyComparison({...opts,candidate:{...candidate,assetsSha256:'1'.repeat(64)}}),/ISOLATED_READ_ONLY_BUNDLE/)
})
