import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {summarizeBrowserSourceCoverage} from '../scripts/main-browser-source-coverage.mjs'
import {isBrowserOwnedSource,isMainOwnedSource} from '../scripts/main-coverage-source-inventory.mjs'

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

test('explicit zero hits add measured misses without turning unloaded files into measured evidence',()=>{
 const zero={...file([],[3,4]),executedSegments:0}
 const observed={...receipt('zero-observed',[zero]),capture:'allow-mapped-zero'}
 assert.throws(()=>run(receipt('strict',[zero])),/invalid mapped evidence/)
 assert.throws(()=>run({...observed,files:[{...zero,mappedLinesWithoutExecution:[]}]}),/invalid mapped evidence/)
 assert.throws(()=>run({...observed,files:[{...zero,executedSegments:1}]}),/invalid mapped evidence/)
 assert.throws(()=>run({...observed,files:[{...zero,sourceSha256:'c'.repeat(64)}]}),/stale original/)
 const first=run(observed)
 assert.equal(first.summary.mappedLines,2)
 assert.equal(first.summary.executedMappedLines,0)
 assert.deepEqual(first.pathsMappedWithoutExecution,[path])
 assert.deepEqual(first.pathsWithoutBrowserMappings,[missing])
 const combined=run(observed,receipt('positive',[file([3],[2])]))
 assert.equal(combined.summary.mappedLines,3)
 assert.equal(combined.summary.executedMappedLines,1)
 assert.deepEqual(combined.pathsMappedWithoutExecution,[])
 assert.deepEqual(combined.filesWithEvidence[0].mappedLinesWithoutExecution,[2,4])
})


test('the two real offline inline scripts extend browser inventory, not Node coverage',()=>{
 const path='public/offline.html', missing='public/offline-public.html'
 for(const file of [path,missing]){
  assert.equal(isBrowserOwnedSource(file),true)
  assert.equal(isMainOwnedSource(file),false)
 }
 assert.equal(isBrowserOwnedSource('public/unknown.html'),false)
 const source='<main></main>\n<script>action()</script>\n'
 const report=summarizeBrowserSourceCoverage({commit,files:[path,missing,'public/unknown.html'],
  readSource:()=>source,
  receipts:[receipt('inline-template',[{path,sourceSha256:createHash('sha256').update(source).digest('hex'),
   originalLinesWithExecution:[2],mappedLinesWithoutExecution:[],mappedSegments:1,executedSegments:1}])]})
 assert.deepEqual(report.summary,{trackedSourceFiles:2,filesWithBrowserMappings:1,filesWithoutBrowserMappings:1,mappedLines:1,executedMappedLines:1})
 assert.deepEqual(report.pathsWithoutBrowserMappings,[missing])
})
