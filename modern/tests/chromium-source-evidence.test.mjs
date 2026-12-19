import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {browserEvidencePlan,builtBrowserChunkEvidence,exactMappedLocations,executedMappingPoint,markExecutedLocations} from '../tooling/chromium-source-evidence.mjs'

test('inner zero-count ranges mask executed outer ranges using half-open offsets',()=>{
 const ranges=[{startOffset:0,endOffset:100,count:1},{startOffset:10,endOffset:20,count:0},
  {startOffset:12,endOffset:15,count:1}]
 assert.equal(executedMappingPoint(10,ranges),false)
 assert.equal(executedMappingPoint(12,ranges),true)
 assert.equal(executedMappingPoint(15,ranges),false)
 assert.equal(executedMappingPoint(20,ranges),true)
 assert.equal(executedMappingPoint(100,ranges),false)
})

test('only exact source contents map to an allowlisted repository path',()=>{
 const opts={root:'/project',bundleText:'xy',mapFile:'/project/local/bundle.js.map',tracked:['app/page.tsx'],
  mapText:JSON.stringify({version:3,sources:['../app/page.tsx'],sourcesContent:['ab'],names:[],mappings:'AAAA,CAAC'}),
  loadSource:()=> 'ab'}
 const {locations}=exactMappedLocations(opts)
 assert.deepEqual(locations.map(x=>[x.file,x.offset,x.line]),[['app/page.tsx',0,1],['app/page.tsx',1,1]])
 assert.throws(()=>exactMappedLocations({...opts,loadSource:()=> 'stale'}),/STALE_MAP/)
 assert.throws(()=>exactMappedLocations({...opts,tracked:['app/other.tsx']}),/MISSING_SOURCE/)
})

test('a routed browser sample accepts one exact local built chunk, not a stale or ambiguous map',async()=>{
 const root=mkdtempSync(join(tmpdir(),'upt-browser-chunk-'))
 try{
  const args={allSources:false,root,dist:join(root,'dist'),fixture:'unit-chunk',tracked:['runtime.ts'],
   origin:'http://127.0.0.1:7777',outputDirectory:join(root,'out')}
  const dir=join(args.dist,'assets')
  mkdirSync(dir,{recursive:true})
  const map=source=>JSON.stringify({version:3,sources:['../../runtime.ts'],sourcesContent:[source],names:[],mappings:'AAAA'})
  writeFileSync(join(root,'runtime.ts'),'original')
  writeFileSync(join(dir,'route.js.map'),map('original'))
  writeFileSync(join(dir,'route.js'),'abc')
  assert.equal(builtBrowserChunkEvidence({...args,outputDirectory:null}),null)
  assert.throws(()=>builtBrowserChunkEvidence({...args,tracked:['unmapped.ts']}),/BUILT_CHUNK_UNRESOLVED/)
  const evidence=builtBrowserChunkEvidence(args)
  const script={url:args.origin+'/assets/route.js',source:'abc',
   functions:[{ranges:[{startOffset:0,endOffset:3,count:1}]}]}
  await assert.rejects(evidence.finish({coverage:{stopJSCoverage:async()=>[{...script,source:'unrelated'}]}}),/WRONG_BUNDLE/)
  await evidence.finish({coverage:{stopJSCoverage:async()=>[script]}})
  writeFileSync(join(dir,'route.js.map'),map('stale'))
  assert.throws(()=>builtBrowserChunkEvidence(args),/STALE_MAP/)
  writeFileSync(join(dir,'second.js.map'),map('original'))
  assert.throws(()=>builtBrowserChunkEvidence(args),/BUILT_CHUNK_UNRESOLVED/)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('one routed browser sample measures distinct chunks and rejects an incomplete sample',async()=>{
 const root=mkdtempSync(join(tmpdir(),'upt-browser-chunks-'))
 try{
  const args={allSources:false,root,dist:join(root,'dist'),fixture:'unit-chunks',tracked:['entry.ts','shared.ts'],
   origin:'http://127.0.0.1:7777',outputDirectory:join(root,'out')}
  const dir=join(args.dist,'assets')
  mkdirSync(dir,{recursive:true})
  const entries=['entry','shared'].map(name=>{
   writeFileSync(join(root,name+'.ts'),name)
   writeFileSync(join(dir,name+'.js.map'),JSON.stringify({
    version:3,sources:['../../'+name+'.ts'],sourcesContent:[name],names:[],mappings:'AAAA',
   }))
   writeFileSync(join(dir,name+'.js'),name.toUpperCase())
   return {url:args.origin+'/assets/'+name+'.js',source:name.toUpperCase(),
    functions:[{ranges:[{startOffset:0,endOffset:name.length,count:1}]}]}
  })
  let starts=0,stops=0,snapshot=entries.slice(0,1)
  const page={coverage:{
   startJSCoverage:async options=>{assert.deepEqual(options,{resetOnNavigation:false});starts++},
   stopJSCoverage:async()=>{stops++;return snapshot},
  }}
  const evidence=builtBrowserChunkEvidence(args)
  await evidence.start(page)
  await assert.rejects(evidence.finish(page),/WRONG_BUNDLE/)
  assert.throws(()=>evidence.write(),/NO_EXECUTION/)
  snapshot=entries
  await evidence.start(page)
  await evidence.finish(page)
  assert.deepEqual([starts,stops],[2,2])
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('esbuild route-group paths map to exact original source, not a lookalike or stale file',()=>{
 const source='app/(app)/operations/operations-client.tsx'
 const relative='../app/%28app%29/operations/operations-client.tsx'
 const opts={root:'/project',bundleText:'xy',mapFile:'/project/local/bundle.js.map',tracked:[source],
  mapText:JSON.stringify({version:3,sources:[relative],sourcesContent:['ab'],names:[],mappings:'AAAA,CAAC'}),
  loadSource:path=>{assert.equal(path,source);return 'ab'}}
 assert.deepEqual(exactMappedLocations(opts).locations.map(row=>row.file),[source,source])
 assert.throws(()=>exactMappedLocations({...opts,loadSource:()=> 'different'}),/STALE_MAP/)
 assert.throws(()=>exactMappedLocations({...opts,tracked:['app/(auth)/operations/operations-client.tsx']}),/MISSING_SOURCE/)
})

test('esbuild dynamic route paths map to exact original source, not a lookalike or stale file',()=>{
 const source='app/(app)/login/[portal]/page.tsx'
 const relative='../app/%28app%29/login/%5Bportal%5D/page.tsx'
 const opts={root:'/project',bundleText:'xy',mapFile:'/project/local/bundle.js.map',tracked:[source],
  mapText:JSON.stringify({version:3,sources:[relative],sourcesContent:['ab'],names:[],mappings:'AAAA,CAAC'}),
  loadSource:path=>{assert.equal(path,source);return 'ab'}}
 assert.deepEqual(exactMappedLocations(opts).locations.map(row=>row.file),[source,source])
 assert.throws(()=>exactMappedLocations({...opts,loadSource:()=> 'different'}),/STALE_MAP/)
 assert.throws(()=>exactMappedLocations({...opts,tracked:['app/(app)/login/portal/page.tsx']}),/MISSING_SOURCE/)
})

test('the exact captured bundle can explicitly record a mapped file with zero hits',async()=>{
 const root=mkdtempSync(join(tmpdir(),'upt-browser-zero-'))
 try{
  const args={allSources:false,root,dist:join(root,'dist'),fixture:'unit-zero',tracked:['app/runtime.ts'],
   origin:'http://127.0.0.1:7777',outputDirectory:join(root,'out')}
  const dir=join(args.dist,'assets')
  mkdirSync(dir,{recursive:true})
  mkdirSync(join(root,'app'))
  writeFileSync(join(root,'app/runtime.ts'),'ab\ncd')
  writeFileSync(join(dir,'route.js.map'),JSON.stringify({
   version:3,sources:['../../app/runtime.ts'],sourcesContent:['ab\ncd'],names:[],mappings:'AAAA,CACA',
  }))
  writeFileSync(join(dir,'route.js'),'abc')
  const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:'ignore'})
  git('init','-q')
  git('add','app/runtime.ts')
  git('-c','user.name=Coverage Test','-c','user.email=coverage@example.invalid','commit','-qm','Fixture')
  const script={url:args.origin+'/assets/route.js',source:'abc',functions:[{ranges:[{startOffset:0,endOffset:3,count:0}]}]}
  let entries=[]
  const page={coverage:{stopJSCoverage:async()=>entries}}
  const permitted=builtBrowserChunkEvidence({...args,allowMappedZero:true})
  const strict=builtBrowserChunkEvidence(args)
  await assert.rejects(permitted.finish(page),/WRONG_BUNDLE/)
  assert.throws(()=>permitted.write(),/NO_EXECUTION/)
  entries=[{...script,functions:[]}]
  await assert.rejects(permitted.finish(page),/INVALID_CAPTURE/)
  const withoutSource={url:script.url,functions:[{ranges:[{startOffset:0,endOffset:3,count:7}]}]}
  entries=[withoutSource]
  await assert.rejects(permitted.finish(page),/WRONG_BUNDLE/)
  entries=[withoutSource,script,{...script,source:'abd'}]
  await assert.rejects(permitted.finish(page),/WRONG_BUNDLE/)
  entries=[withoutSource,script]
  // The byte-matched entry hits nothing; the unverified entry must not add hits.
  await strict.finish(page)
  assert.throws(()=>strict.write(),/NO_EXECUTION/)
  await permitted.finish(page)
  permitted.write()
  const receipt=JSON.parse(readFileSync(join(args.outputDirectory,'unit-zero.json'),'utf8'))
  assert.equal(receipt.capture,'allow-mapped-zero')
  assert.equal(receipt.browserSamplesRecorded,1)
  assert.equal(receipt.sourceTreeMatchesCommit,true)
  assert.equal(receipt.files[0].executedSegments,0)
  assert.deepEqual(receipt.files[0].originalLinesWithExecution,[])
  assert.deepEqual(receipt.files[0].mappedLinesWithoutExecution,[1,2])
  // The mapped-file bytes did not change; even an unrelated commit must
  // not absorb measurements that began on another revision.
  git('-c','user.name=Coverage Test','-c','user.email=coverage@example.invalid','commit','--allow-empty','-qm','Different fixture revision')
  assert.throws(()=>permitted.write(),/BROWSER_SOURCE_EVIDENCE_CHECKOUT_CHANGED/)
 }finally{rmSync(root,{recursive:true,force:true})}
})


test('batched browser marking matches the exact narrowest-interval rule',()=>{
 let seed=173
 const next=()=>{seed=(seed*1664525+1013904223)>>>0;return seed}
 for(let trial=0;trial<20;trial++){
  const ranges=Array.from({length:80},()=>{
   const startOffset=next()%180
   return {startOffset,endOffset:startOffset+1+next()%50,count:next()%3}
  })
  ranges.push(
   {startOffset:5,endOffset:9,count:5},{startOffset:5,endOffset:9,count:0},
   {startOffset:-1,endOffset:100,count:1},{startOffset:70,endOffset:70,count:1},
  )
  const points=Array.from({length:220},(_,i)=>({offset:219-i,hit:i%13===0}))
  const wanted=points.map(point=>point.hit||executedMappingPoint(point.offset,ranges))
  markExecutedLocations(points,ranges)
  assert.deepEqual(points.map(point=>point.hit),wanted)
 }
})

test('a shared chunk preserves segment counts and groups original line hits across samples',()=>{
 const root=mkdtempSync(join(tmpdir(),'upt-browser-shared-chunk-'))
 try{
  const tracked=['app/first.ts','app/second.ts']
  mkdirSync(join(root,'app'))
  for(const path of tracked)writeFileSync(join(root,path),'one\ntwo')
  const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:'ignore'})
  git('init','-q')
  git('add','app')
  git('-c','user.name=Coverage Test','-c','user.email=coverage@example.invalid','commit','-qm','Fixture')
  const outputDirectory=join(root,'out'),bundlePath=join(root,'shared.js')
  const bundleUrl='http://127.0.0.1:7777/shared.js'
  const bundle='abcd',map=JSON.stringify({
   version:3,sources:tracked,sourcesContent:['one\ntwo','one\ntwo'],names:[],mappings:'AAAA,CAAC,CCAD,CACA',
  })
  const plan=browserEvidencePlan({root,fixture:'unit-shared-chunk',tracked,bundleUrl,bundlePath,outputDirectory}).track([
   {path:bundlePath,text:bundle},{path:bundlePath+'.map',text:map},
  ])
  const submit=ranges=>plan.prepare([{url:bundleUrl,source:bundle,functions:[{ranges}]}])()
  submit([{startOffset:0,endOffset:4,count:0},{startOffset:1,endOffset:2,count:1}])
  assert.throws(()=>plan.write(),/NO_EXECUTION/)
  submit([{startOffset:0,endOffset:4,count:0},{startOffset:3,endOffset:4,count:1}])
  plan.write()
  const receipt=JSON.parse(readFileSync(join(outputDirectory,'unit-shared-chunk.json'),'utf8'))
  assert.equal(receipt.browserSamplesRecorded,2)
  assert.equal(receipt.sourceTreeMatchesCommit,true)
  const {files}=receipt
  assert.deepEqual(files.map(({path,mappedSegments,executedSegments,originalLinesWithExecution,mappedLinesWithoutExecution})=>
   [path,mappedSegments,executedSegments,originalLinesWithExecution,mappedLinesWithoutExecution]),[
    [tracked[0],2,1,[1],[]],
    [tracked[1],2,1,[2],[1]],
   ])
 }finally{rmSync(root,{recursive:true,force:true})}
})
