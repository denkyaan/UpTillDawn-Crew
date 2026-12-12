import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {isBrowserOwnedSource as sourceFile} from './main-coverage-source-inventory.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const sha1=/^[a-f0-9]{40}$/
const sha256=/^[a-f0-9]{64}$/
const inspectError=reason=>new Error('Browser source evidence: '+reason)
const validCount=x=>Number.isSafeInteger(x)&&x>0

/** Only union original mapped lines from the same commit, never browser
 * segments from different bundles or Node coverage denominators. */
export function summarizeBrowserSourceCoverage({commit,files,readSource,receipts}){
 if(!sha1.test(commit)||!receipts.length)throw inspectError('exact commit and at least one receipt required')
 const tracked=[...new Set(files.filter(sourceFile))].sort(),allowed=new Set(tracked)
 const fixtures=new Set(),measured=new Map(),reports=[]
 for(const receipt of receipts){
  if(receipt?.scope!=='chromium-fixture-mapped-source-segments'||receipt.commit!==commit||
   receipt.sourceTreeMatchesCommit!==true||!sha256.test(receipt.bundleSha256)||
   (receipt.capture!==undefined&&receipt.capture!=='allow-mapped-zero')||
   typeof receipt.fixture!=='string'||!/^[a-z][a-z0-9-]+$/.test(receipt.fixture)||fixtures.has(receipt.fixture)||
   !validCount(receipt.browserSamplesRecorded)||!Array.isArray(receipt.files)||!receipt.files.length)
   throw inspectError('unbound or repeated fixture')
  fixtures.add(receipt.fixture)
  const observed=new Set()
  for(const entry of receipt.files){
   const path=entry?.path
   if(!allowed.has(path)||observed.has(path))throw inspectError('untracked or repeated source')
   observed.add(path)
   let evidence=measured.get(path)
   if(!evidence){
    const source=readSource(path)
    evidence={hash:createHash('sha256').update(source).digest('hex'),
     lastLine:source.split('\n').length,seen:new Set(),hit:new Set(),fixtures:[]}
    measured.set(path,evidence)
   }
   if(evidence.hash!==entry.sourceSha256)throw inspectError('stale original source: '+path)
   const hit=entry.originalLinesWithExecution,miss=entry.mappedLinesWithoutExecution
   if(!Array.isArray(hit)||!Array.isArray(miss)||!(hit.length+miss.length)||
    (!hit.length&&(receipt.capture!=='allow-mapped-zero'||entry.executedSegments!==0))||
    (hit.length&&!validCount(entry.executedSegments))||!validCount(entry.mappedSegments)||
    entry.executedSegments>entry.mappedSegments||
    entry.executedSegments<hit.length||entry.mappedSegments<hit.length+miss.length)
    throw inspectError('invalid mapped evidence: '+path)
   const lines=new Set()
   for(const line of [...hit,...miss]){
    if(!validCount(line)||line>evidence.lastLine||lines.has(line))throw inspectError('invalid mapped line: '+path)
    lines.add(line)
    evidence.seen.add(line)
   }
   for(const line of hit)evidence.hit.add(line)
   evidence.fixtures.push(receipt.fixture)
  }
  reports.push({fixture:receipt.fixture,bundleSha256:receipt.bundleSha256,samples:receipt.browserSamplesRecorded,files:observed.size})
 }
 const filesWithEvidence=tracked.filter(path=>measured.has(path)).map(path=>{
  const {seen,hit,fixtures:ids}=measured.get(path)
  return {path,mappedLines:seen.size,executedMappedLines:hit.size,fixtures:ids.sort(),
   mappedLinesWithoutExecution:[...seen].filter(line=>!hit.has(line)).sort((a,b)=>a-b)}
 })
 const mappedLines=filesWithEvidence.reduce((sum,f)=>sum+f.mappedLines,0)
 const executedMappedLines=filesWithEvidence.reduce((sum,f)=>sum+f.executedMappedLines,0)
 return {commit,scope:'observed-chromium-mapped-original-lines',reports:reports.sort((a,b)=>a.fixture.localeCompare(b.fixture)),
  summary:{trackedSourceFiles:tracked.length,filesWithBrowserMappings:measured.size,
   filesWithoutBrowserMappings:tracked.length-measured.size,mappedLines,executedMappedLines},
  filesWithEvidence,pathsMappedWithoutExecution:filesWithEvidence.filter(file=>file.executedMappedLines===0).map(file=>file.path),
  pathsWithoutBrowserMappings:tracked.filter(path=>!measured.has(path)),
  limits:'This combines observed Chromium mappings only. It does not measure source branches, every original line, all workflows, real devices, or deployed artifact parity.'}
}

function main(){
 const args=process.argv.slice(2)
 if(args.some(x=>!/^--(?:from|out)=.+/.test(x))||
  args.filter(x=>x.startsWith('--from=')).length!==1||args.filter(x=>x.startsWith('--out=')).length>1)
  throw Error('Usage: node scripts/main-browser-source-coverage.mjs --from=receipt-directory [--out=report.json]')
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trimEnd()
 if(resolve(git('rev-parse','--show-toplevel'))!==resolve(root))throw inspectError('complete Git checkout required')
 const commit=git('rev-parse','HEAD'),files=git('ls-tree','-r','--name-only','-z',commit).split('\0')
 const from=resolve(root,args.find(x=>x.startsWith('--from=')).slice(7))
 const out=args.find(x=>x.startsWith('--out='))?.slice(6)
 if(out&&dirname(resolve(root,out))===from)throw inspectError('report must be outside the receipt directory')
 const receipts=readdirSync(from,{withFileTypes:true}).filter(x=>x.isFile()&&x.name.endsWith('.json'))
  .sort((a,b)=>a.name.localeCompare(b.name)).map(x=>JSON.parse(readFileSync(resolve(from,x.name),'utf8')))
 const report=summarizeBrowserSourceCoverage({commit,files,readSource:path=>execFileSync('git',['show',commit+':'+path],{cwd:root,encoding:'utf8'}),receipts})
 if(out){
  const target=resolve(root,out)
  if(files.some(path=>resolve(root,path)===target))throw inspectError('report may not overwrite tracked files')
  mkdirSync(dirname(target),{recursive:true})
  writeFileSync(target,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
 }
 console.log(JSON.stringify({commit:report.commit,scope:report.scope,...report.summary,receipts:report.reports.length,limits:report.limits},null,2))
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main()
