import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {dirname,relative,resolve,sep} from 'node:path'
import {TraceMap,decodedMappings} from '@jridgewell/trace-mapping'

const digest=text=>createHash('sha256').update(text).digest('hex')
// esbuild URL-encodes the literal parentheses in Next route-group paths.
// Only those encodings are normalized; filenames still have to match
// the allowlist and sourcesContent exactly.
const unescapeRouteGroup=path=>path.replace(/%28/gi,'(').replace(/%29/gi,')')
const repoSourcePath=(root,dir,raw,allowed)=>{
 const local=path=>relative(root,resolve(dir,path)).split(sep).join('/')
 const exact=local(raw)
 return allowed.has(exact)?exact:local(unescapeRouteGroup(raw))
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
 const locations=decodedMappings(map).flatMap((segments,ln)=>{
  const start=starts[ln],end=starts[ln+1]??bundleText.length
  if(start===undefined)return []
  return segments.flatMap(segment=>{
   const offset=start+segment[0],file=original[segment[1]]
   if(segment.length<4||offset>=end||!wanted.has(file))return []
   return [{offset,file,line:segment[2]+1,hit:false}]
  })
 })
 if(!tracked.every(path=>sourceHashes.has(path)&&locations.some(loc=>loc.file===path)))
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
    const scripts=entries.filter(script=>script.url===bundleUrl)
    if(!scripts.length||scripts.some(script=>script.source!==bundleText))throw Error('BROWSER_SOURCE_EVIDENCE_WRONG_BUNDLE')
    const coverage=scripts.map(script=>script.functions.flatMap(fn=>fn.ranges))
    if(allowMappedZero&&coverage.some(ranges=>!ranges.length||ranges.some(({startOffset,endOffset,count})=>
     ![startOffset,endOffset,count].every(Number.isSafeInteger)||startOffset<0||endOffset<=startOffset||endOffset>bundleText.length||count<0)))
     throw Error('BROWSER_SOURCE_EVIDENCE_INVALID_CAPTURE')
    return ()=>{
     for(const ranges of coverage){
      for(const loc of locations)if(!loc.hit&&executedMappingPoint(loc.offset,ranges))loc.hit=true
     }
     successfulSamples++
    }
   },
   write(){
    if(!successfulSamples||(!allowMappedZero&&!tracked.every(path=>locations.some(loc=>loc.file===path&&loc.hit))))
     throw Error('BROWSER_SOURCE_EVIDENCE_NO_EXECUTION')
    const currentCheckout=checkout()
    if(!initialCheckout||!currentCheckout)throw Error('BROWSER_SOURCE_EVIDENCE_CHECKOUT_MISMATCH')
    if(initialCheckout.commit!==currentCheckout.commit||
     !tracked.every(path=>sourceHashes.get(path)===digest(readFileSync(resolve(root,path),'utf8'))))
     throw Error('BROWSER_SOURCE_EVIDENCE_CHECKOUT_CHANGED')
    const files=tracked.map(path=>{
     const items=locations.filter(loc=>loc.file===path),touched=items.filter(loc=>loc.hit)
     const lines=[...new Set(items.map(loc=>loc.line))].sort((a,b)=>a-b)
     const executedLines=[...new Set(touched.map(loc=>loc.line))].sort((a,b)=>a-b)
     return {path,sourceSha256:sourceHashes.get(path),mappedSegments:items.length,executedSegments:touched.length,
      originalLinesWithExecution:executedLines,mappedLinesWithoutExecution:lines.filter(line=>!executedLines.includes(line))}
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
export function builtBrowserChunkEvidence({root,dist,fixture,tracked,origin,allowMappedZero=false,outputDirectory=process.env.UPT_BROWSER_SOURCE_EVIDENCE_DIR}){
 if(!outputDirectory)return null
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
  async start(page){await page.coverage.startJSCoverage({resetOnNavigation:false})},
  async finish(page){
   const entries=await page.coverage.stopJSCoverage()
   // Reject the whole sample before accumulating any hits if a chunk is missing or stale.
   for(const record of plans.map(plan=>plan.prepare(entries)))record()
  },
  write(){for(const plan of plans)plan.write()},
 }
}
