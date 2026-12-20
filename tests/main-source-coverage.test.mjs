import assert from 'node:assert/strict'
import test from 'node:test'
import {execFileSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {isMainOwnedSource} from '../scripts/main-coverage-source-inventory.mjs'
import {coverageCliOptions,coverageSuiteWorkers,coverageReportPaths,coverageStatusArgs,hasCompleteSourceLines,summarizeSourceLines,summarizeSuiteBranches,supportsCoverageRuntime} from '../scripts/main-source-coverage.mjs'

const rootPath='/fixture/main'
const read=(files,inputs)=>summarizeSourceLines({rootPath,files,inputs})
const lcov=(path,lines)=>'SF:'+path+'\n'+lines.map(([line,hits])=>'DA:'+line+','+hits).join('\n')+'\nend_of_record\n'

test('coverage suite budget is explicit, bounded and does not change the default',()=>{
 assert.deepEqual(coverageCliOptions([]),{suiteTimeoutMs:300000})
 assert.deepEqual(coverageCliOptions(['--parallel-suites','--out=somewhere','--suite-timeout-ms=900000']),{suiteTimeoutMs:900000})
 for(const value of ['','299999','900001','600000.0','6e5',' 600000','+600000','0600000','Infinity'])
  assert.throws(()=>coverageCliOptions(['--suite-timeout-ms='+value]),/integer/)
 assert.throws(()=>coverageCliOptions(['--suite-timeout-ms=600000','--suite-timeout-ms=700000']),/Usage/)
 assert.throws(()=>coverageCliOptions(['--wrong']),/Usage/)
})

test('merges real source lines without double counting across repository and Worker roots',()=>{
 const r=read(['lib/shared.ts','modern/src/a.ts','app/uninstrumented.tsx','types/raw.d.ts','ignore.ts'],[
  {name:'original',cwd:rootPath,lcov:lcov('lib/shared.ts',[[2,1],[9,0]])},
  {name:'worker',cwd:rootPath+'/modern',lcov:lcov('../lib/shared.ts',[[2,2],[9,3],[15,0]])+lcov('src/a.ts',[[3,0]])+
   lcov('../../outside.ts',[[1,8]])},
 ])
 assert.deepEqual(r.summary,{trackedFiles:3,filesWithLineRecords:2,filesWithoutLineRecords:1,filesWithNoExecutedLine:1,filesWithExecutedLines:1,
  lines:{covered:2,reported:4,percentage:50}})
 assert.equal(r.files.find(x=>x.path==='app/uninstrumented.tsx').lines.percentage,null)
 assert.deepEqual(r.files.find(x=>x.path==='lib/shared.ts').uncovered,[15])
 assert.equal(r.files.find(x=>x.path==='modern/src/a.ts').status,'not-executed')
})

test('an empty report is unknown, not zero lines missed or full coverage',()=>{
 const r=read(['app/empty.tsx'],[{name:'worker',cwd:rootPath,lcov:''}])
 assert.equal(r.summary.lines.percentage,null)
 assert.equal(r.summary.filesWithoutLineRecords,1)
})

test('rejects corrupt source-line records instead of rounding toward success',()=>{
 assert.throws(()=>read(['app/page.tsx'],[{name:'original',cwd:rootPath,lcov:'SF:app/page.tsx\nDA:one,2\nend_of_record\n'}]),/Invalid LCOV/)
})


test('the strict check does not round a missed line up to completeness',()=>{
 const summary={trackedFiles:2,filesWithoutLineRecords:0,lines:{covered:20000,reported:20001,percentage:100}}
 const report={summary,inputs:[{sourceFilesWithLineRecords:1},{sourceFilesWithLineRecords:1}]}
 const results=[{exitCode:0,tests:3},{exitCode:0,tests:2}]
 assert.equal(hasCompleteSourceLines(report,results),false)
 assert.equal(hasCompleteSourceLines({...report,summary:{...summary,lines:{...summary.lines,covered:20001}}},results),true)
 assert.equal(hasCompleteSourceLines({...report,summary:{...summary,lines:{...summary.lines,covered:20001}}},[results[0],{exitCode:0,tests:0}]),false)
})


test('coverage refuses Node releases without the required include-all switch',()=>{
 const help='  --test-coverage-include-all include source files that were never loaded'
 assert.equal(supportsCoverageRuntime('24.22.0',help),false)
 assert.equal(supportsCoverageRuntime('24.23.0',help),true)
 assert.equal(supportsCoverageRuntime('24.24.0',help),true)
 assert.equal(supportsCoverageRuntime('26.1.0','no flag'),false)
 assert.equal(supportsCoverageRuntime('26.1.0',help),true)
 assert.equal(supportsCoverageRuntime('24.23.0',help.replace('-all','-all-something')),false)
})

test('checkout evidence detects edited tests and lockfiles but ignores only its own reports',()=>{
 const checkout=mkdtempSync(join(tmpdir(),'upt-coverage-checkout-'))
 try{
  const git=(...args)=>execFileSync('git',args,{cwd:checkout,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
  git('init','-q')
  mkdirSync(join(checkout,'tests'))
  writeFileSync(join(checkout,'tests','app.test.mjs'),'baseline')
  writeFileSync(join(checkout,'package-lock.json'),'{}')
  git('add','.')
  git('-c','user.name=Coverage Fixture','-c','user.email=fixture@example.invalid','commit','-qm','Fixture')
  const dir=join(checkout,'artifacts','main-source-coverage')
  mkdirSync(dir,{recursive:true})
  const args=coverageStatusArgs(coverageReportPaths(checkout,dir))
  writeFileSync(join(dir,'summary.json'),'{}')
  assert.equal(git(...args),'')
  writeFileSync(join(checkout,'tests','app.test.mjs'),'changed expectation')
  writeFileSync(join(checkout,'tests','extra.test.mjs'),'untracked test')
  writeFileSync(join(checkout,'package-lock.json'),'{"changed":true}')
  assert.match(git(...args),/package-lock\.json/)
  assert.match(git(...args),/tests\/app\.test\.mjs/)
  assert.match(git(...args),/tests\/extra\.test\.mjs/)
  assert.doesNotMatch(git(...args),/summary\.json/)
  assert.deepEqual(coverageReportPaths(checkout,join(tmpdir(),'coverage-elsewhere')),[])
 }finally{rmSync(checkout,{recursive:true,force:true})}
})


test('an exact coverage request on a dirty checkout refuses before creating output or starting a suite',()=>{
 const nodeSupports=supportsCoverageRuntime(process.versions.node,execFileSync(process.execPath,['--help'],{encoding:'utf8'}))
 if(!nodeSupports)return // Existing CI may use Node versions without the coverage switch.
 const checkout=mkdtempSync(join(tmpdir(),'upt-coverage-exact-gate-'))
 try{
  const git=(...args)=>execFileSync('git',args,{cwd:checkout,stdio:'ignore'})
  git('init','-q')
  mkdirSync(join(checkout,'scripts'))
  for(const name of ['main-source-coverage.mjs','main-coverage-source-inventory.mjs'])
   copyFileSync(new URL('../scripts/'+name,import.meta.url),join(checkout,'scripts',name))
  writeFileSync(join(checkout,'package-lock.json'),'{}')
  git('add','.')
  git('-c','user.name=Coverage Fixture','-c','user.email=fixture@example.invalid','commit','-qm','Fixture')
  writeFileSync(join(checkout,'package-lock.json'),'{"changed":true}')
  assert.throws(()=>execFileSync(process.execPath,['scripts/main-source-coverage.mjs','--require-exact-tree','--out=proof'],{
   cwd:checkout,stdio:['ignore','pipe','pipe'],
  }),error=>error.status===1&&String(error.stderr).includes('no suites were started'))
  assert.equal(existsSync(join(checkout,'proof')),false)
 }finally{rmSync(checkout,{recursive:true,force:true})}
})

test('reports separate source-branch verdicts with explicit misses and no silent pooling',()=>{
 const branches=(path,...records)=>'SF:'+path+'\n'+records.map(r=>'BRDA:'+r).join('\n')+'\nend_of_record\n'
 const result=summarizeSuiteBranches({rootPath,files:['lib/shared.ts','app/uninstrumented.tsx'],inputs:[
  {name:'original',cwd:rootPath,lcov:branches('lib/shared.ts','7,0,0,1','7,0,1,-')+branches('lib/shared.ts','7,0,0,0')},
  {name:'worker',cwd:rootPath+'/modern',lcov:branches('../lib/shared.ts','7,0,0,0','7,0,1,3')+branches('../../outside.ts','1,0,0,5')},
  {name:'empty',cwd:rootPath,lcov:lcov('lib/shared.ts',[[7,7]])},
 ]})
 assert.deepEqual(result.map(x=>x.branches),[
  {covered:1,reported:2,percentage:50},{covered:1,reported:2,percentage:50},{covered:0,reported:0,percentage:null},
 ])
 assert.deepEqual(result.map(x=>x.trackedFilesWithoutBranchRecords),[1,1,2])
 assert.deepEqual(result[0].files[0].missed,[[7,0,1]])
 assert.deepEqual(result[1].files[0].missed,[[7,0,0]])
 assert.throws(()=>summarizeSuiteBranches({rootPath,files:['lib/shared.ts'],inputs:[
  {name:'invalid',cwd:rootPath,lcov:branches('lib/shared.ts','7,0,0,unknown')},
 ]}),/Invalid LCOV source branch/)
})

test('retains the branch count from JSX when Node omits the original source coordinate',()=>{
 const branches=(...rows)=>'SF:app/inbox.tsx\n'+rows.map(row=>'BRDA:'+row).join('\n')+'\nend_of_record\n'
 const [result]=summarizeSuiteBranches({
  rootPath,files:['app/inbox.tsx'],inputs:[{name:'original',cwd:rootPath,
   lcov:branches('9,0,0,1','undefined,0,0,0','undefined,1,0,-')+branches('undefined,0,0,3')}],
 })
 assert.deepEqual(result.branches,{covered:2,reported:3,percentage:66.67})
 assert.equal(result.unmappedBranchRecords,2)
 assert.equal(result.files[0].unmappedBranchRecords,2)
 assert.deepEqual(result.files[0].missed,[[null,1,0]])
 assert.throws(()=>summarizeSuiteBranches({rootPath,files:['app/inbox.tsx'],inputs:[{
  name:'broken',cwd:rootPath,lcov:branches('NaN,0,0,1'),
 }]}),/Invalid LCOV source branch/)
})

test('includes canonical runtime JavaScript and offline scripts without double-counting generated copies',()=>{
 const js='lib/administration/sepa-csv.mjs',sw='public/sw.js'
 const files=[js,sw,'modern/public/sw.js','modern/src/api/native-auth.generated.mjs','lib/ambient.d.ts','public/vendor/jsqr-1.4.0.js']
 assert.deepEqual(files.filter(isMainOwnedSource),[js,sw])
 const r=read(files,[{name:'original',cwd:rootPath,lcov:lcov(js,[[2,1]])+lcov('modern/public/sw.js',[[10,1]])}])
 assert.equal(r.summary.trackedFiles,2)
 assert.equal(r.summary.filesWithoutLineRecords,1)
 assert.equal(r.byDirectory.public.filesWithoutLineRecords,1)
})


test('parallel coverage balances both complete suites only where nine worker processes fit',()=>{
 assert.deepEqual(coverageSuiteWorkers(true,9),{original:7,worker:2})
 assert.deepEqual(coverageSuiteWorkers(true,16),{original:7,worker:2})
 assert.deepEqual(coverageSuiteWorkers(true,8),{original:4,worker:4})
 assert.deepEqual(coverageSuiteWorkers(false,9),{original:4,worker:4})
})

test('one missed measured line or branch never displays as 100 percent',()=>{
 const path='app/page.tsx'
 const sourceInput={name:'original',cwd:rootPath,
  lcov:lcov(path,Array.from({length:20001},(_,i)=>[i+1,i<20000?1:0]))}
 const lineReport=read([path],[sourceInput])
 assert.deepEqual(lineReport.summary.lines,{covered:20000,reported:20001,percentage:99.99})
 assert.deepEqual(lineReport.files[0].lines,lineReport.summary.lines)
 const branchInput={...sourceInput,lcov:'SF:'+path+'\n'+
  Array.from({length:20001},(_,i)=>'BRDA:'+(i+1)+',0,0,'+(i<20000?1:0)).join('\n')+'\nend_of_record\n'}
 const [branchReport]=summarizeSuiteBranches({rootPath,files:[path],inputs:[branchInput]})
 assert.deepEqual(branchReport.branches,{covered:20000,reported:20001,percentage:99.99})
})
