// Plan only: does not call an API, publish a version, or modify any traffic.
// Version overrides apply only if both versions are in the active deployment.
// https://developers.cloudflare.com/workers/versions-and-deployments/version-overrides/
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {parseMainStandaloneAssetEvidence} from './main-standalone-asset-evidence.mjs'
import {releaseTopology,assertRehearsalBuildScope} from './standalone-release-plan.mjs'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const sha1=/^[a-f0-9]{40}$/i
const sha256=/^[a-f0-9]{64}$/i

export function planMainReadOnlyComparison({expectedSha,rollback,candidate,buildEnv,now=Date.now()}={}){
 const topology=releaseTopology()
 const plan=topology.main
 if(!sha1.test(expectedSha??'')||rollback?.validatedSha!==expectedSha||candidate?.validatedSha!==expectedSha)
  throw Error('MAIN_READ_ONLY_PLAN_REQUIRES_EXACT_SHA')
 if(rollback.worker!==topology.mainExistingName||rollback.readOnly!==true||
    rollback.activeVersionIdentified!==true||rollback.versionMetadataVerified!==true||
    rollback.productionTouched!==false||rollback.percentage!==100||
    !uuid.test(rollback.deploymentId??'')||!uuid.test(rollback.versionId??'')||
    !sha256.test(rollback.scriptEtag??''))
  throw Error('MAIN_READ_ONLY_PLAN_REQUIRES_RETAINED_LEGACY_VERSION')
 const observed=Date.parse(rollback.observedAt??'')
 if(!Number.isFinite(observed)||!Number.isFinite(now)||observed>now||now-observed>15*60*1000)
  throw Error('MAIN_READ_ONLY_PLAN_REQUIRES_FRESH_LEGACY_READBACK')
 assertRehearsalBuildScope(plan,buildEnv)
 if(candidate.runtimeTarget!=='main-standalone'||candidate.workerOrigin!==topology.mainOrigin||
    candidate.projectUrl!==plan.vars.SUPABASE_URL||candidate.legacyServiceBindings!==0||
    candidate.publicWrites!==false||candidate.oauth!==false||candidate.scanning!==false||
    candidate.emailCallbacks!==false||candidate.dryRunOnly!==true||candidate.published!==false||
    !sha256.test(candidate.bundleSha256??'')||!parseMainStandaloneAssetEvidence(candidate.assetManifest,candidate.assetsSha256))
  throw Error('MAIN_READ_ONLY_PLAN_REQUIRES_ISOLATED_READ_ONLY_BUNDLE')
 return {validatedSha:expectedSha,origin:topology.mainOrigin,worker:topology.mainExistingName,
  legacy:{deploymentId:rollback.deploymentId,versionId:rollback.versionId,codeHash:rollback.scriptEtag,percentage:100,observedAt:rollback.observedAt},
  candidate:{bundleSha256:candidate.bundleSha256,assetsSha256:candidate.assetsSha256,assetManifest:candidate.assetManifest,percentage:0,published:false,attached:false},
  recovery:{keepLegacyDefault:true,requireFreshLegacyReadbackBeforeAnyChange:true,
   staleEdgeOrWrongVersion:'stop-without-traffic-change'},
  comparison:{protocol:'native-direct-v1',routes:['/login','/api/v1/health','/api/v1/session'],
   publicBaselineMustRemainLegacy:true,skipAuthenticatedWrites:true},
  nextRequired:'real-cloud-no-default-traffic-test',
  deploymentPlanOnly:true,trafficChanged:false,allowCutover:false,productionTouched:false}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
  const path=name=>new URL('../../test-results/'+name,import.meta.url)
  const read=name=>JSON.parse(readFileSync(path(name),'utf8'))
  const evidence=planMainReadOnlyComparison({
   expectedSha:process.env.QA_VALIDATED_SHA,
   rollback:read('main-rollback-target/target.json'),
   candidate:read('modern-standalone-preflight/candidate-build.json'),
   buildEnv:process.env
  })
  mkdirSync(path('main-readonly-comparison/'),{recursive:true})
  writeFileSync(path('main-readonly-comparison/plan.json'),JSON.stringify(evidence,null,2)+'\n',{mode:0o600})
  const {assetManifest,...candidateSummary}=evidence.candidate
  console.log(JSON.stringify({...evidence,candidate:{...candidateSummary,assets:assetManifest.length}}))
 }catch(error){
  console.error(typeof error?.message==='string'&&/^(MAIN_READ_ONLY_PLAN_[A-Z_]+|REHEARSAL_BUILD_SCOPE_MISMATCH)$/.test(error.message)
   ?error.message:'MAIN_READ_ONLY_PLAN_MISSING_EVIDENCE')
  process.exitCode=1
 }
}
