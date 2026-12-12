import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {builtBrowserChunkEvidence,exactMappedLocations,executedMappingPoint} from '../tooling/chromium-source-evidence.mjs'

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
  const args={root,dist:join(root,'dist'),fixture:'unit-chunk',tracked:['runtime.ts'],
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
  const args={root,dist:join(root,'dist'),fixture:'unit-chunks',tracked:['entry.ts','shared.ts'],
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
