import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {summarizeBrowserSourceCoverage} from '../scripts/main-browser-source-coverage.mjs'

const commit='a'.repeat(40),path='components/crew/check-in.tsx',missing='app/(app)/events/page.tsx'
const source='line1\nline2\nline3\nline4\n'
const sourceSha256=createHash('sha256').update(source).digest('hex')
const file=(hit,miss)=>({path,sourceSha256,originalLinesWithExecution:hit,mappedLinesWithoutExecution:miss,
 mappedSegments:8,executedSegments:4})
const receipt=(fixture,files=[file([1],[2,3])])=>({fixture,files,commit,browserSamplesRecorded:8,
 sourceTreeMatchesCommit:true,bundleSha256:'b'.repeat(64),scope:'chromium-fixture-mapped-source-segments'})
const run=(...receipts)=>summarizeBrowserSourceCoverage({commit,files:[path,missing,'lib/ambient.d.ts','tests/fixture.ts'],
 readSource:name=>{assert.equal(name,path);return source},receipts})

test('union counts each mapped line once across fixtures and distinguishes unmapped files',()=>{
 const result=run(receipt('crew-desktop'),receipt('crew-mobile',[file([2],[1,4])]))
 assert.deepEqual(result.summary,{trackedSourceFiles:2,filesWithBrowserMappings:1,filesWithoutBrowserMappings:1,mappedLines:4,executedMappedLines:2})
 assert.deepEqual(result.filesWithEvidence,[{path,mappedLines:4,executedMappedLines:2,
  fixtures:['crew-desktop','crew-mobile'],mappedLinesWithoutExecution:[3,4]}])
 assert.deepEqual(result.pathsWithoutBrowserMappings,[missing])
 assert.equal(result.reports.length,2)
})
test('receipt aggregation rejects mixed revisions, repeated fixtures, dirty receipts and missing evidence',()=>{
 assert.throws(()=>run(),/at least one/)
 for(const bad of [{commit:'c'.repeat(40)},{sourceTreeMatchesCommit:false},{browserSamplesRecorded:0},{bundleSha256:'invalid'}])
  assert.throws(()=>run({...receipt('desktop'),...bad}),/unbound/)
 assert.throws(()=>run(receipt('desktop'),receipt('desktop')),/repeated fixture/)
})
test('stale content, unknown sources and malformed mapped lines are not counted',()=>{
 assert.throws(()=>run(receipt('desktop',[{...file([1],[2]),path:'tests/fixture.ts'}])),/untracked/)
 assert.throws(()=>run(receipt('desktop',[{...file([1],[2]),sourceSha256:'c'.repeat(64)}])),/stale original/)
 for(const bad of [file([1],[1]),file([1],[99]),file([1,1],[2])])
  assert.throws(()=>run(receipt('desktop',[bad])),/invalid mapped line/)
 assert.throws(()=>run(receipt('desktop',[{...file([1],[2]),executedSegments:9}])),/invalid mapped evidence/)
})
