import {execFileSync,spawn,spawnSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {availableParallelism} from 'node:os'
import {isAbsolute,relative,resolve,sep} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {coverageExtensions,coverageSourceRoots,isMainOwnedSource as sourceFile,standaloneAppScripts} from './main-coverage-source-inventory.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const buckets=[...coverageSourceRoots,'public']
const asGitPath=(rootPath,cwd,path)=>{
 const resolved=path.startsWith('file:')?fileURLToPath(path):isAbsolute(path)?path:resolve(cwd,path)
 return relative(rootPath,resolved).split(sep).join('/')
}
// A rounded percentage must not say 100 while a recorded item is still missed.
const ratio=(n,d)=>!d?null:n===d?100:Math.min(99.99,Math.round(n/d*10000)/100)

export function summarizeSourceLines({rootPath,files,inputs}){
 const source=[...new Set(files.filter(sourceFile))].sort()
 const scope=new Set(source)
 const seen=new Map()
 const inputReports=[]
 for(const {name,cwd,lcov} of inputs){
  let current=null
  const filesSeen=new Set()
  for(const entry of lcov.split(/\r?\n/)){
   if(entry.startsWith('SF:')){
    const name=asGitPath(rootPath,cwd,entry.slice(3))
    current=scope.has(name)?name:null
    continue
   }
   if(entry==='end_of_record'){current=null;continue}
   if(!current||!entry.startsWith('DA:'))continue
   const [,line,count]=/^DA:([1-9]\d*),(\d+)(?:,.*)?$/.exec(entry)??[]
   if(!line||!Number.isSafeInteger(Number(line))||!Number.isSafeInteger(Number(count)))throw Error('Invalid LCOV source line record')
   if(!seen.has(current))seen.set(current,new Map())
   const lines=seen.get(current)
   lines.set(Number(line),Math.max(lines.get(Number(line))??0,Number(count)))
   filesSeen.add(current)
  }
  inputReports.push({name,sourceFilesWithLineRecords:filesSeen.size})
 }
 const rows=source.map(path=>{
  const lines=seen.get(path)
  const uncovered=lines?[...lines.entries()].filter(([,hits])=>hits===0).map(([line])=>line).sort((a,b)=>a-b):[]
  const reported=lines?.size??0,covered=reported-uncovered.length
  return {path,status:!reported?'not-reported':!covered?'not-executed':covered===reported?'all-reported-lines-executed':'partially-executed',
   lines:{covered,reported,percentage:ratio(covered,reported)},uncovered}
 })
 const totals=part=>{
  const covered=part.reduce((sum,row)=>sum+row.lines.covered,0)
  const reported=part.reduce((sum,row)=>sum+row.lines.reported,0)
  return {trackedFiles:part.length,filesWithLineRecords:part.filter(row=>row.lines.reported).length,
   filesWithoutLineRecords:part.filter(row=>!row.lines.reported).length,
   filesWithNoExecutedLine:part.filter(row=>row.status==='not-executed').length,
   filesWithExecutedLines:part.filter(row=>row.lines.covered).length,
   lines:{covered,reported,percentage:ratio(covered,reported)}}
 }
 return {metric:'line coverage of reported tracked app-owned sources',inputs:inputReports,summary:totals(rows),
  byDirectory:Object.fromEntries(buckets.map(dir=>[dir,totals(rows.filter(row=>row.path.startsWith(dir+'/')))])),files:rows}
}

// Branch IDs are local to the instrumented build and suite. Identical
// source paths and positions do not establish that the generated branch
// IDs represent the same control-flow decision across two test runners.
export function summarizeSuiteBranches({rootPath,files,inputs}){
 const scope=new Set(files.filter(sourceFile))
 return inputs.map(({name,cwd,lcov})=>{
  const seen=new Map()
  let current=null
  for(const entry of lcov.split(/\r?\n/)){
   if(entry.startsWith('SF:')){
    const path=asGitPath(rootPath,cwd,entry.slice(3))
    current=scope.has(path)?path:null
    continue
   }
   if(entry==='end_of_record'){current=null;continue}
   if(!current||!entry.startsWith('BRDA:'))continue
   // Node can report a hit count and branch ID without a source line at
   // generated JSX boundaries. Retain the record without inventing a line.
   const [,line,block,branch,taken]=/^BRDA:([1-9]\d*|undefined),(\d+),(\d+),(-|\d+)$/.exec(entry)??[]
   if(!line||![block,branch,...(line==='undefined'?[]:[line])].every(value=>Number.isSafeInteger(Number(value)))||
    (taken!=='-'&&!Number.isSafeInteger(Number(taken))))throw Error('Invalid LCOV source branch record')
   if(!seen.has(current))seen.set(current,new Map())
   const branches=seen.get(current)
   const id=[line==='undefined'?'unmapped':Number(line),Number(block),Number(branch)].join(':')
   const executed=taken!=='-'&&Number(taken)>0
   branches.set(id,(branches.get(id)??false)||executed)
  }
  const rows=[...seen].sort(([a],[b])=>a.localeCompare(b,'en')).map(([path,branches])=>{
   const missed=[...branches].filter(([,hit])=>!hit).map(([id])=>id.split(':').map(part=>part==='unmapped'?null:Number(part)))
    .sort(([l,b,r],[l2,b2,r2])=>(l??Infinity)-(l2??Infinity)||b-b2||r-r2)
   const unmappedBranchRecords=[...branches.keys()].filter(id=>id.startsWith('unmapped:')).length
   const reported=branches.size,covered=reported-missed.length
   return {path,covered,reported,percentage:ratio(covered,reported),unmappedBranchRecords,missed}
  })
  const reported=rows.reduce((sum,row)=>sum+row.reported,0)
  const covered=rows.reduce((sum,row)=>sum+row.covered,0)
  return {name,filesWithBranchRecords:rows.length,trackedFilesWithoutBranchRecords:scope.size-rows.length,
   unmappedBranchRecords:rows.reduce((total,row)=>total+row.unmappedBranchRecords,0),
   branches:{covered,reported,percentage:ratio(covered,reported)},files:rows}
 })
}

export function hasCompleteSourceLines({summary,inputs},results){
 return summary.trackedFiles>0&&summary.filesWithoutLineRecords===0&&summary.lines.reported>0&&
  summary.lines.covered===summary.lines.reported&&inputs.length===2&&
  inputs.every(input=>input.sourceFilesWithLineRecords>0)&&results.length===2&&
  results.every(result=>result.exitCode===0&&result.tests>0)
}

const outputNames=['original.lcov','original.log','worker.lcov','worker.log','summary.json']

export function supportsCoverageRuntime(version,help){
 const match=/^(\d+)\.(\d+)\.(\d+)$/.exec(version)
 if(!match)return false
 const major=Number(match[1]),minor=Number(match[2])
 return (major>24||(major===24&&minor>=23))&&/^\s*--test-coverage-include-all(?:\s|$)/m.test(help)
}

// Exclude only the reports this command owns. Tests, lockfiles, scripts,
// configuration and untracked sources remain part of the checkout check.
export function coverageReportPaths(rootPath,dir){
 const path=relative(rootPath,dir).split(sep).join('/')
 if(path==='..'||path.startsWith('../')||isAbsolute(path))return []
 return outputNames.map(name=>path?path+'/'+name:name)
}
export function coverageStatusArgs(reportPaths){
 return ['status','--porcelain','--untracked-files=all','--','.',
  ...reportPaths.map(path=>':(exclude,literal)'+path)]
}

// Keep the low-resource profile and the existing four/four distribution on
// smaller runners. On nine available CPU lanes, the original suite has the
// longest tail; give it seven test processes while the Worker uses two.
export function coverageSuiteWorkers(parallel,available=availableParallelism()){
 return parallel&&available>=9?{original:7,worker:2}:{original:4,worker:4}
}

const defaultSuiteTimeoutMs=300_000
const maxSuiteTimeoutMs=900_000

export function coverageCliOptions(flags){
 const standaloneFlags=['--require-complete-lines','--require-exact-tree','--parallel-suites']
 const valueFlags=['--out=','--suite-timeout-ms=']
 if(flags.some(x=>!standaloneFlags.includes(x)&&!valueFlags.some(prefix=>x.startsWith(prefix)))||
  valueFlags.some(prefix=>flags.filter(x=>x.startsWith(prefix)).length>1)||new Set(flags).size!==flags.length)
  throw Error('Usage: npm run test:coverage -- [--out=directory] [--require-complete-lines] [--require-exact-tree] [--parallel-suites] [--suite-timeout-ms=300000..900000]')
 const rawTimeout=flags.find(x=>x.startsWith('--suite-timeout-ms='))?.slice('--suite-timeout-ms='.length)
 const suiteTimeoutMs=rawTimeout===undefined?defaultSuiteTimeoutMs:Number(rawTimeout)
 if(rawTimeout!==undefined&&(!/^[1-9][0-9]{5}$/.test(rawTimeout)||suiteTimeoutMs<defaultSuiteTimeoutMs||suiteTimeoutMs>maxSuiteTimeoutMs))
  throw Error('--suite-timeout-ms must be an integer from 300000 to 900000.')
 return {suiteTimeoutMs}
}

async function main(){
 const started=performance.now()
 const elapsed=since=>Math.round(performance.now()-since)
 const flags=process.argv.slice(2)
 const {suiteTimeoutMs}=coverageCliOptions(flags)
 const help=execFileSync(process.execPath,['--help'],{encoding:'utf8'})
 if(!supportsCoverageRuntime(process.versions.node,help))
  throw Error('This coverage command needs Node.js 24.23.0 or newer with --test-coverage-include-all; regular tests are unchanged.')
 const dir=resolve(root,flags.find(x=>x.startsWith('--out='))?.slice(6)||'artifacts/main-source-coverage')
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
 if(resolve(git('rev-parse','--show-toplevel'))!==resolve(root))throw Error('Coverage requires a complete Git checkout.')
 const reportPaths=coverageReportPaths(root,dir)
 if(reportPaths.length&&git('ls-files','--',...reportPaths.map(path=>':(literal)'+path)))
  throw Error('Coverage report paths overlap tracked files. Choose a different --out directory.')
 const statusArgs=coverageStatusArgs(reportPaths)
 const sha=git('rev-parse','HEAD')
 const sourcePaths=git('ls-files','-z').split('\0')
 const scopeChanges=git(...statusArgs)
 const exactRequired=flags.includes('--require-exact-tree')||flags.includes('--require-complete-lines')
 if(exactRequired&&scopeChanges!=='')throw Error('Exact coverage requires an unchanged Git checkout; no suites were started.')
 mkdirSync(dir,{recursive:true})
 const parallel=flags.includes('--parallel-suites')
 const workers=coverageSuiteWorkers(parallel)
 const checkoutMs=elapsed(started)
 let workerSetupMs=0
 const run=async(name,cwd,tests,patterns)=>{
  const suiteStarted=performance.now()
  const lcov=resolve(dir,name+'.lcov'),log=resolve(dir,name+'.log')
  // Refuse to read leftovers when a suite fails before writing reports.
  writeFileSync(lcov,'')
  writeFileSync(log,'')
  const args=['--experimental-test-coverage','--test-coverage-include-all',
   ...patterns.map(p=>'--test-coverage-include='+p),
   '--test-reporter=spec','--test-reporter-destination='+log,
   '--test-reporter=lcov','--test-reporter-destination='+lcov,
   '--test','--test-concurrency='+workers[name],tests]
  const exitCode=await new Promise(resolve=>{
   const child=spawn(process.execPath,args,{cwd,stdio:'inherit',timeout:suiteTimeoutMs})
   child.on('error',error=>console.error(name+' coverage: '+error.message))
   child.once('close',(code,signal)=>{
    if(signal)console.error(name+' coverage stopped ('+signal+'; suite limit '+suiteTimeoutMs+'ms)')
    resolve(code??1)
   })
  })
  const logText=readFileSync(log,'utf8')
  return {name,cwd,lcov:readFileSync(lcov,'utf8'),exitCode,elapsedMs:elapsed(suiteStarted),
   tests:Number(/^ℹ tests (\d+)/m.exec(logText)?.[1]??0),passed:Number(/^ℹ pass (\d+)/m.exec(logText)?.[1]??0)}
 }
 const modern=resolve(root,'modern')
 const original=()=>run('original',root,'tests/**/*.test.mjs',[...coverageSourceRoots.map(p=>p+'/**/*.'+coverageExtensions),...standaloneAppScripts])
 const setupWorker=()=>{
  const setupStarted=performance.now()
  const setup=spawnSync(process.execPath,['scripts/build-native-auth.mjs'],{cwd:modern,stdio:'inherit',timeout:60000})
  if(setup.status!==0)throw Error('Main Worker test preparation failed; no combined coverage report was issued.')
  workerSetupMs=elapsed(setupStarted)
 }
 const worker=()=>run('worker',modern,'tests/*.test.mjs',['src/**/*.'+coverageExtensions,'../lib/**/*.'+coverageExtensions,...standaloneAppScripts.map(path=>'../'+path)])
 const executionStarted=performance.now()
 let results
 // Default keeps the lower resource profile. Parallel runs use separate
 // outputs and never overlap Worker generation.
 if(parallel){
  setupWorker()
  results=await Promise.all([original(),worker()])
 }else{
  const first=await original()
  setupWorker()
  results=[first,await worker()]
 }
 const executionMs=elapsed(executionStarted)
 const reportStarted=performance.now()
 const report=summarizeSourceLines({rootPath:root,files:sourcePaths,inputs:results})
 const complete=hasCompleteSourceLines(report,results)
 const branchesBySuite=summarizeSuiteBranches({rootPath:root,files:sourcePaths,inputs:results})
 const sameTree=scopeChanges===''&&sha===git('rev-parse','HEAD')&&git(...statusArgs)===''
 const limits=[
  'Reported line percentage uses only instrumented tracked lines. Files missing from LCOV are separately listed, not treated as covered.',
  'Branch percentages use only branch records within each Node suite; missing records are not proof of coverage, and suites are never pooled.',
  'Branches from Node without an original source line remain part of the denominator and are counted separately as unmapped.',
  'A line hit is not branch, control, workflow, provider or real-device evidence. Browser, SQL and production parity are separate.',
 ]
 const timing={parallel,workers,checkoutMs,workerSetupMs,suitesAndSetupWallMs:executionMs,aggregationMs:elapsed(reportStarted),totalBeforeWriteMs:elapsed(started)}
 const value={commit:sha,sourceTreeMatchesCommit:sameTree,node:process.version,completeReportedLineInventory:complete,timing,
  suites:results.map(({name,tests,passed,exitCode,elapsedMs})=>({name,tests,passed,exitCode,elapsedMs})),...report,branchesBySuite,limits}
 writeFileSync(resolve(dir,'summary.json'),JSON.stringify(value,null,2)+'\n')
 console.log(JSON.stringify({commit:sha,sourceTreeMatchesCommit:value.sourceTreeMatchesCommit,suites:value.suites,timing,summary:report.summary,byDirectory:report.byDirectory,completeReportedLineInventory:complete,branchesBySuite:branchesBySuite.map(({name,filesWithBranchRecords,trackedFilesWithoutBranchRecords,unmappedBranchRecords,branches})=>({name,filesWithBranchRecords,trackedFilesWithoutBranchRecords,unmappedBranchRecords,branches})),limits},null,2))
 if(results.some(suite=>suite.exitCode!==0||suite.tests===0||!suite.lcov.length)||
  (exactRequired&&!sameTree)||(flags.includes('--require-complete-lines')&&!complete))process.exitCode=1
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main()
