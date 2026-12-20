import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {dirname,relative,resolve,sep} from 'node:path'
import {TraceMap,decodedMappings} from '@jridgewell/trace-mapping'
import {isBrowserOwnedSource} from '../../scripts/main-coverage-source-inventory.mjs'

const digest=text=>createHash('sha256').update(text).digest('hex')
// esbuild URL-encodes parentheses and brackets in Next route paths.
// Only those encodings are normalized; filenames still have to match
// the allowlist and sourcesContent exactly.
const unescapeNextRouteSyntax=path=>path.replace(/%28/gi,'(').replace(/%29/gi,')').replace(/%5b/gi,'[').replace(/%5d/gi,']')
const repoSourcePath=(root,dir,raw,allowed)=>{
 const local=path=>relative(root,resolve(dir,path)).split(sep).join('/')
 const exact=local(raw)
 return allowed.has(exact)?exact:local(unescapeNextRouteSyntax(raw))
}

/** Most-specific half-open interval wins: an executed outer function does
 * not make a nested never-executed function/branch into a hit. */
export function executedMappingPoint(offset,ranges){
 let selected=null
 for(const range of ranges){
  const {startOffset:start,endOffset:end,count}=range
  if(![start,end,count].every(Number.isSafeInteger)||start<0||end<=start||count<0||
   offset<start||offset>=end)continue
  if(!selected||end-start<selected.endOffset-selected.startOffset||
   (end-start===selected.endOffset-selected.startOffset&&count===0))selected=range
 }
 return Boolean(selected?.count)
}

// Sweep the mapped points once. A minimum heap selects the most-specific
// active interval without rescanning all V8 ranges for every browser point.
export function markExecutedLocations(locations,ranges){
 const ordered=ranges.filter(({startOffset:start,endOffset:end,count})=>
  [start,end,count].every(Number.isSafeInteger)&&start>=0&&end>start&&count>=0)
  .sort((a,b)=>a.startOffset-b.startOffset)
 const heap=[]
 const before=(a,b)=>{
  const left=a.endOffset-a.startOffset,right=b.endOffset-b.startOffset
  return left<right||(left===right&&a.count===0&&b.count!==0)
 }
 function push(value){
  let index=heap.length
  heap.push(value)
  while(index>0){
   const parent=Math.floor((index-1)/2)
   if(!before(value,heap[parent]))break
   heap[index]=heap[parent];index=parent
  }
  heap[index]=value
 }
 function removeTop(){
  const last=heap.pop()
  if(!heap.length)return
  let index=0
  while(index*2+1<heap.length){
   const left=index*2+1,right=left+1
   const child=right<heap.length&&before(heap[right],heap[left])?right:left
   if(!before(heap[child],last))break
   heap[index]=heap[child];index=child
  }
  heap[index]=last
 }
 let index=0
 for(const loc of locations.filter(point=>!point.hit).sort((a,b)=>a.offset-b.offset)){
  while(index<ordered.length&&ordered[index].startOffset<=loc.offset)push(ordered[index++])
  while(heap.length&&heap[0].endOffset<=loc.offset)removeTop()
  if(heap[0]?.count)loc.hit=true
 }
}

export function exactMappedLocations({root,bundleText,mapText,mapFile,tracked,loadSource}){
 const map=new TraceMap(JSON.parse(mapText))
 const wanted=new Set(tracked)
 const original=map.sources.map(path=>repoSourcePath(root,dirname(mapFile),path,wanted))
 const sourceHashes=new Map()
 for(const [index,path] of original.entries()){
  if(!wanted.has(path))continue
  const exact=map.sourcesContent?.[index]
  if(typeof exact!=='string'||exact!==loadSource(path))throw Error('BROWSER_SOURCE_EVIDENCE_STALE_MAP: '+path)
  sourceHashes.set(path,digest(exact))
 }
 const starts=[0]
 for(let offset=0;offset<bundleText.length;offset++)if(bundleText.charCodeAt(offset)===10)starts.push(offset+1)
 const mappedFiles=new Set()
 const locations=decodedMappings(map).flatMap((segments,ln)=>{
  const start=starts[ln],end=starts[ln+1]??bundleText.length
  if(start===undefined)return []
  return segments.flatMap(segment=>{
   const offset=start+segment[0],file=original[segment[1]]
   if(segment.length<4||offset>=end||!wanted.has(file))return []
   mappedFiles.add(file)
   return [{offset,file,line:segment[2]+1,hit:false}]
  })
 })
 if(!tracked.every(path=>sourceHashes.has(path)&&mappedFiles.has(path)))
  throw Error('BROWSER_SOURCE_EVIDENCE_MISSING_SOURCE')
 return {locations,sourceHashes}
}

export function browserEvidencePlan({root,fixture,tracked,bundleUrl,allowMappedZero=false,outputDirectory=process.env.UPT_BROWSER_SOURCE_EVIDENCE_DIR,bundlePath=resolve(root,'artifacts/browser-source-map',fixture,'bundle.js')}){
 if(!outputDirectory)return {buildOptions:{},track:()=>null}
 if(!/^[a-z][a-z0-9-]+$/.test(fixture)||!bundleUrl.startsWith('http://127.0.0.1:'))throw Error('BROWSER_SOURCE_EVIDENCE_SCOPE')
 return {buildOptions:{outfile:bundlePath,sourcemap:'external',sourcesContent:true},track(outputFiles){
  const bundle=outputFiles.find(file=>file.path===bundlePath)
  const map=outputFiles.find(file=>file.path===bundlePath+'.map')
  if(!bundle||!map)throw Error('BROWSER_SOURCE_EVIDENCE_MISSING_BUNDLE')
  const bundleText=bundle.text
  const {locations,sourceHashes}=exactMappedLocations({root,bundleText,mapText:map.text,mapFile:map.path,tracked,
   loadSource:path=>readFileSync(resolve(root,path),'utf8')})
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
  function checkout(){
   try{
    if(resolve(git('rev-parse','--show-toplevel'))!==resolve(root))return null
    return {commit:git('rev-parse','HEAD'),clean:git('status','--porcelain','--',...tracked)===''}
   }catch{return null}
  }
  // An in-flight browser test must never acquire a different checkout's
  // revision merely because it finished after an unrelated local commit.
  const initialCheckout=checkout()
  let successfulSamples=0
  return {
   async start(page){await page.coverage.startJSCoverage({resetOnNavigation:false})},
   async finish(page){this.prepare(await page.coverage.stopJSCoverage())()},
   prepare(entries){
    // Chromium can report the same URL again after navigation without source.
    // Never use that entry's ranges. At least one byte-matched entry is required,
    // and any supplied but different source still invalidates the whole sample.
    const scripts=entries.filter(script=>script.url===bundleUrl&&script.source!==undefined)
    if(!scripts.length||scripts.some(script=>script.source!==bundleText))throw Error('BROWSER_SOURCE_EVIDENCE_WRONG_BUNDLE')
    const coverage=scripts.map(script=>script.functions.flatMap(fn=>fn.ranges))
    if(allowMappedZero&&coverage.some(ranges=>!ranges.length||ranges.some(({startOffset,endOffset,count})=>
     ![startOffset,endOffset,count].every(Number.isSafeInteger)||startOffset<0||endOffset<=startOffset||endOffset>bundleText.length||count<0)))
     throw Error('BROWSER_SOURCE_EVIDENCE_INVALID_CAPTURE')
    return ()=>{
     for(const ranges of coverage)markExecutedLocations(locations,ranges)
     successfulSamples++
    }
   },
   write(){
    if(!successfulSamples)throw Error('BROWSER_SOURCE_EVIDENCE_NO_EXECUTION')
    const summaries=new Map(tracked.map(path=>[path,{mapped:0,executed:0,lines:new Set(),hits:new Set()}]))
    // One pass over mapping segments, including repeated generated locations
    // for the same original line; a line counts as hit if any segment ran.
    for(const {file,line,hit} of locations){
     const summary=summaries.get(file)
     summary.mapped++
     summary.lines.add(line)
     if(hit){summary.executed++;summary.hits.add(line)}
    }
    if(!allowMappedZero&&[...summaries.values()].some(entry=>!entry.executed))
     throw Error('BROWSER_SOURCE_EVIDENCE_NO_EXECUTION')
    const currentCheckout=checkout()
    if(!initialCheckout||!currentCheckout)throw Error('BROWSER_SOURCE_EVIDENCE_CHECKOUT_MISMATCH')
    if(initialCheckout.commit!==currentCheckout.commit||
     !tracked.every(path=>sourceHashes.get(path)===digest(readFileSync(resolve(root,path),'utf8'))))
     throw Error('BROWSER_SOURCE_EVIDENCE_CHECKOUT_CHANGED')
    const files=tracked.map(path=>{
     const {mapped,executed,lines,hits}=summaries.get(path)
     return {path,sourceSha256:sourceHashes.get(path),mappedSegments:mapped,executedSegments:executed,
      originalLinesWithExecution:[...hits].sort((a,b)=>a-b),
      mappedLinesWithoutExecution:[...lines].filter(line=>!hits.has(line)).sort((a,b)=>a-b)}
    })
    const out=resolve(root,outputDirectory,fixture+'.json')
    mkdirSync(dirname(out),{recursive:true})
    writeFileSync(out,JSON.stringify({scope:'chromium-fixture-mapped-source-segments',fixture,commit:initialCheckout.commit,
     sourceTreeMatchesCommit:initialCheckout.clean&&currentCheckout.clean,bundleSha256:digest(bundleText),
     browserSamplesRecorded:successfulSamples,...(allowMappedZero?{capture:'allow-mapped-zero'}:{}),files,
     limits:'Only mapped browser execution points from this fixture and exact bundle. Not whole-file or app-wide line, branch, device or provider coverage.'},null,2)+'\n')
   },
  }
 }}
}

// Instrument the existing routed Vite fixture only when requested. A generated
// or unmapped source is deliberately not accepted as an original source match.
export function builtBrowserChunkEvidence({
 root,dist,fixture,tracked,origin,allowMappedZero=false,resetOnNavigation=false,
 allSources=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='all'||process.env.UPT_BROWSER_EVIDENCE_ALL==='1',
 outputDirectory=process.env.UPT_BROWSER_SOURCE_EVIDENCE_DIR,
}){
 if(!outputDirectory)return null
 if(allSources)
  return observedBrowserBundleEvidence({root,dist,fixture,origin,outputDirectory,resetOnNavigation})
 const assets=resolve(dist,'assets')
 const pathToChunk=new Map(),allowed=new Set(tracked)
 for(const file of readdirSync(assets).filter(name=>/^[A-Za-z0-9_.-]+\.js\.map$/.test(name))){
  const path=resolve(assets,file),text=readFileSync(path,'utf8')
  const map=new TraceMap(JSON.parse(text))
  const sources=new Set(map.sources.map(source=>repoSourcePath(root,assets,source,allowed)))
  const chunk={file,path,text}
  for(const source of tracked.filter(source=>sources.has(source))){
   if(pathToChunk.has(source))throw Error('BROWSER_SOURCE_EVIDENCE_BUILT_CHUNK_UNRESOLVED: '+source)
   pathToChunk.set(source,chunk)
  }
 }
 if(!tracked.length||pathToChunk.size!==tracked.length)throw Error('BROWSER_SOURCE_EVIDENCE_BUILT_CHUNK_UNRESOLVED')
 const groups=new Map()
 for(const source of tracked){
  const chunk=pathToChunk.get(source)
  if(!groups.has(chunk))groups.set(chunk,[])
  groups.get(chunk).push(source)
 }
 const plans=[...groups].map(([{file,path,text},sources],i)=>{
  const bundlePath=path.slice(0,-4),bundleUrl=origin+'/assets/'+file.slice(0,-4)
  const plan=browserEvidencePlan({root,fixture:groups.size===1?fixture:fixture+'-'+(i+1),
   tracked:sources,bundleUrl,bundlePath,outputDirectory,allowMappedZero})
  return plan.track([{path,text},{path:bundlePath,text:readFileSync(bundlePath,'utf8')}])
 })
 return {
  async start(page){await page.coverage.startJSCoverage({resetOnNavigation})},
  async finish(page){
   const entries=await page.coverage.stopJSCoverage()
   // Reject the whole sample before accumulating any hits if a chunk is missing or stale.
   for(const record of plans.map(plan=>plan.prepare(entries)))record()
  },
  write(){for(const plan of plans)plan.write()},
 }
}

export function assertBrowserAssetParity(dist,referenceDist){
 if(!referenceDist||resolve(dist)===resolve(referenceDist))throw Error('BROWSER_SOURCE_EVIDENCE_REFERENCE_BUILD_REQUIRED')
 const list=directory=>{
  const assets=resolve(directory,'assets')
  return new Map(readdirSync(assets).filter(name=>/^[A-Za-z0-9_.-]+\.(?:js|css)$/.test(name))
   .map(name=>[name,digest(readFileSync(resolve(assets,name)))]))
 }
 const instrumented=list(dist),standard=list(referenceDist)
 if(!standard.size||instrumented.size!==standard.size||
  [...instrumented].some(([name,hash])=>standard.get(name)!==hash))throw Error('BROWSER_SOURCE_EVIDENCE_ASSET_PARITY_FAILED')
 return standard.size
}

// Report every app-owned source we can verify in the bundles *observed* in a
// successful loopback fixture. Unvisited bundles never count as exercised.
export function observedBrowserBundleEvidence({
 root,dist,fixture,origin,resetOnNavigation=false,referenceDist=process.env.UPT_REFERENCE_BROWSER_ASSETS,
 outputDirectory=process.env.UPT_BROWSER_SOURCE_EVIDENCE_DIR,
}){
 if(!outputDirectory)return null
 if(!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin)||!/^[a-z][a-z0-9-]+$/.test(fixture))
  throw Error('BROWSER_SOURCE_EVIDENCE_SCOPE')
 const verifiedAssets=assertBrowserAssetParity(dist,referenceDist)
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
 if(resolve(git('rev-parse','--show-toplevel'))!==resolve(root))throw Error('BROWSER_SOURCE_EVIDENCE_CHECKOUT_MISMATCH')
 const commit=git('rev-parse','HEAD')
 const allowed=new Set(git('ls-tree','-r','--name-only','-z',commit).split('\0').filter(isBrowserOwnedSource))
 const assets=resolve(dist,'assets'),inventory=new Set(),definitions=new Map(),plans=new Map()
 for(const file of readdirSync(assets).filter(name=>/^[A-Za-z0-9_.-]+\.js\.map$/.test(name)).sort()){
  const path=resolve(assets,file),map=new TraceMap(JSON.parse(readFileSync(path,'utf8')))
  const mappedIndices=new Set(decodedMappings(map).flatMap(segments=>segments.filter(segment=>segment.length>=4).map(segment=>segment[1])))
  const tracked=[...new Set(map.sources.flatMap((source,index)=>{
   const canonical=repoSourcePath(root,assets,source,allowed)
   if(!mappedIndices.has(index)||!allowed.has(canonical)||
    map.sourcesContent?.[index]!==readFileSync(resolve(root,canonical),'utf8'))return []
   inventory.add(canonical)
   return [canonical]
  }))]
  if(tracked.length)definitions.set(origin+'/assets/'+file.slice(0,-4),{path,tracked})
 }
 if(!definitions.size)throw Error('BROWSER_SOURCE_EVIDENCE_MISSING_SOURCE')
 return {
  verifiedAssets,mappableSources:inventory.size,
  async start(page){await page.coverage.startJSCoverage({resetOnNavigation})},
  async finish(page){
   const entries=await page.coverage.stopJSCoverage(),records=[]
   for(const url of new Set(entries.map(entry=>entry.url))){
    const chunk=definitions.get(url)
    if(!chunk)continue
    let plan=plans.get(url)
    if(!plan){
     const {path,tracked}=chunk,bundlePath=path.slice(0,-4)
     plan=browserEvidencePlan({root,fixture:fixture+'-'+(plans.size+1),tracked,
      bundleUrl:url,bundlePath,outputDirectory,allowMappedZero:true}).track([
      {path,text:readFileSync(path,'utf8')},{path:bundlePath,text:readFileSync(bundlePath,'utf8')},
     ])
     plans.set(url,plan)
    }
    records.push(plan.prepare(entries))
   }
   for(const record of records)record()
  },
  write(){
   if(git('rev-parse','HEAD')!==commit)throw Error('BROWSER_SOURCE_EVIDENCE_CHECKOUT_CHANGED')
   if(!plans.size)throw Error('BROWSER_SOURCE_EVIDENCE_NO_EXECUTION')
   for(const plan of plans.values())plan.write()
  },
 }
}
