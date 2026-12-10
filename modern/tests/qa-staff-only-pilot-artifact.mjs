import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {lstatSync,readFileSync,readdirSync} from 'node:fs'
import {relative,resolve} from 'node:path'
import {writableMainReleaseProfile,staffOnlyMainTrialDryRunProfile,verifyWritableMainBindings} from '../scripts/main-writable-release-profile.mjs'
import {parseMainStandaloneAssetEvidence,sha256Bytes} from '../scripts/main-standalone-asset-evidence.mjs'
import {verifyUploadArtifact} from '../scripts/main-standalone-upload-only.mjs'

const root=resolve(import.meta.dirname,'../..')
const commit=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()
assert.equal(process.env.QA_VALIDATED_SHA,commit)
const base=writableMainReleaseProfile()
const pilot=staffOnlyMainTrialDryRunProfile()
const artifact=resolve(root,'test-results/main-staff-trial-dry-run')
const ordinary=resolve(root,'test-results/main-writable-release')
const assetsRoot=resolve(artifact,'assets')
const read=(dir,name)=>readFileSync(resolve(dir,name))
const receipt=JSON.parse(read(artifact,'receipt.json'))
const baseline=JSON.parse(read(ordinary,'receipt.json'))
const assets=(dir)=>readdirSync(dir).sort().flatMap(name=>{
 const path=resolve(dir,name),stat=lstatSync(path)
 if(stat.isDirectory())return assets(path)
 assert.ok(stat.isFile(),'regular local files only')
 return [[relative(assetsRoot,path),sha256Bytes(readFileSync(path))]]
})
assert.equal(receipt.validatedSha,commit)
assert.equal(baseline.validatedSha,commit)
assert.equal(receipt.staffPilotDryRun,true)
assert.equal(receipt.deploymentAllowed,false)
assert.equal(receipt.dryRunOnly,true)
assert.equal(receipt.versionUploaded,false)
assert.equal(receipt.trafficChanged,false)
assert.equal(receipt.worker,pilot.config.name)
assert.equal(receipt.configSha256,sha256Bytes(JSON.stringify(pilot.config)))
assert.equal(baseline.configSha256,sha256Bytes(JSON.stringify(base.config)))
assert.notEqual(receipt.assetsSha256,baseline.assetsSha256)
assert.equal(parseMainStandaloneAssetEvidence(receipt.assetManifest,receipt.assetsSha256)?.size,receipt.assetCount)
verifyUploadArtifact({candidate:{assetManifest:receipt.assetManifest,assetsSha256:receipt.assetsSha256,bundleSha256:receipt.workerSha256}},
 new Map(assets(assetsRoot)),read(artifact,'worker.js'))
assert.throws(()=>verifyWritableMainBindings({previous:[],candidate:Object.entries(pilot.config.vars).map(([name,value])=>({name,text:value,type:'plain_text'}))}),/RUNTIME_VARIABLE_MISMATCH/)
console.log('MAIN_STAFF_ONLY_TRIAL_ARTIFACT '+JSON.stringify({commit,assets:receipt.assetCount,
 ordinaryProfileIntact:true,exactAssetsVerified:true,ordinaryBindingCheckRejectsPilot:true,uploadAllowed:false,versionUploaded:false}))
