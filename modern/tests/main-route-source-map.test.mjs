import {readFileSync,mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {TraceMap,decodedMappings} from '@jridgewell/trace-mapping'
import {clientSource,mainSourcePlugin,root} from '../tooling/main-source.mjs'
import {assertBrowserAssetParity} from '../tooling/chromium-source-evidence.mjs'

const file='components/administration/artist-contract-roster.tsx'
const local={command:'build',build:{sourcemap:'hidden'},env:{
 VITE_SUPABASE_URL:'http://127.0.0.1:54321',VITE_SUPABASE_ANON_KEY:'sb_publishable_loopback_only',
 VITE_MIGRATION_ALLOW_WRITES:'false',
}}

test('routed coverage opt-in requires a hidden map, loopback and no writes',()=>{
 const plugin=mainSourcePlugin({sourceMapPilot:true})
 assert.doesNotThrow(()=>plugin.configResolved(local))
 for(const wrong of [{...local,command:'serve'},{...local,build:{sourcemap:true}},...[
  ['VITE_SUPABASE_URL','https://fixture.invalid'],['VITE_SUPABASE_ANON_KEY','not-a-fixture'],
  ['VITE_MIGRATION_ALLOW_WRITES','true'],
 ].map(([k,v])=>({...local,env:{...local.env,[k]:v}}))])
  assert.throws(()=>plugin.configResolved(wrong),/LOOPBACK_BUILD_REQUIRED/)
 const standard=mainSourcePlugin({sourceMapPilot:false})
 const id=standard.resolveId('main-source/'+file)
 assert.equal(standard.load(id).map,null)
 assert.equal(standard.load(id).code,plugin.load(plugin.resolveId('main-source/'+file)).code)
})

test('the byte-identical route module maps the actual original verification and retry statements',()=>{
 const emitted=clientSource(file,{sourceMap:true})
 const source=readFileSync(resolve(root,file),'utf8')
 assert.equal(emitted.code,clientSource(file))
 assert.deepEqual(emitted.map.sources,[resolve(root,file)])
 assert.deepEqual(emitted.map.sourcesContent,[source])
 const mappings=decodedMappings(new TraceMap(emitted.map))
 const js=emitted.code.split('\n'), ts=source.split('\n')
 for(const anchor of ['const scoped =','const query =','const failed =']){
  const j=js.findIndex(line=>line.includes(anchor))
  const t=ts.findIndex(line=>line.includes(anchor.replace(' =','=')))
  assert.ok(j>=0&&t>=0,anchor)
  assert.ok(mappings[j].some(s=>s.length>=4&&s[2]===t),anchor)
 }
})

test('Administration contract entry, shared page and draft map their original files without changing emitted code',()=>{
 const plugin=mainSourcePlugin({sourceMapPilot:true})
 for(const path of [
  'app/(app)/portals/administration/modules/contracts/page.tsx',
  'app/(app)/portals/administration/modules/[slug]/page.tsx',
  'app/(app)/portals/administration/modules/artists/new/page.tsx',
 ]){
  const id=plugin.resolveId('main-source/'+path)
  assert.equal(id,resolve(root,path)+'?upt-local-route-map')
  const {code,map}=plugin.load(id)
  assert.equal(code,clientSource(path))
  assert.deepEqual(map.sources,[resolve(root,path)])
  assert.deepEqual(map.sourcesContent,[readFileSync(resolve(root,path),'utf8')])
 }
 assert.equal(plugin.resolveId('main-source/app/(app)/events/page.tsx'),'\0main-source/app/(app)/events/page.tsx')
})

test('assignment scope fields emit exact unchanged JavaScript and original maps',()=>{
 const plugin=mainSourcePlugin({sourceMapPilot:true})
 for(const path of ['components/crew/assignment-scope-fields.tsx']){
  const {code,map}=plugin.load(plugin.resolveId('main-source/'+path))
  assert.equal(code,clientSource(path))
  assert.deepEqual(map.sources,[resolve(root,path)])
  assert.deepEqual(map.sourcesContent,[readFileSync(resolve(root,path),'utf8')])
 }
})

test('Admin register and paper token controls map only in the opt-in build',()=>{
 const pilot=mainSourcePlugin({sourceMapPilot:true}),standard=mainSourcePlugin({sourceMapPilot:false})
 for(const path of [
  'components/administration/live-register-catalog.tsx',
  'components/administration/paper-token-settings-form.tsx',
  'components/administration/paper-token-settings-workspace.tsx',
 ]){
  const sourceId='main-source/'+path
  const emitted=pilot.load(pilot.resolveId(sourceId))
  assert.equal(standard.load(standard.resolveId(sourceId)).map,null)
  assert.equal(emitted.code,clientSource(path))
  assert.deepEqual(emitted.map.sourcesContent,[readFileSync(resolve(root,path),'utf8')])
 }
})


test('broad source mapping uses only an opt-in hidden loopback build in a temporary directory',()=>{
 const plugin=mainSourcePlugin({sourceMapPilot:false,sourceMapAll:true})
 const config={...local,root,build:{...local.build,outDir:resolve(tmpdir(),'example-mapped-build')}}
 assert.doesNotThrow(()=>plugin.configResolved(config))
 for(const outDir of ['modern/dist',resolve(root,'modern/dist'),root])
  assert.throws(()=>plugin.configResolved({...config,build:{...config.build,outDir}}),/EXTERNAL_OUTPUT_REQUIRED/)
 assert.throws(()=>plugin.configResolved({...config,env:{...config.env,VITE_MIGRATION_ALLOW_WRITES:'true'}}),/LOOPBACK_BUILD_REQUIRED/)
 const path='components/error-report-button.tsx'
 const emitted=plugin.load(plugin.resolveId('main-source/'+path))
 assert.equal(emitted.code,clientSource(path))
 assert.deepEqual(emitted.map.sourcesContent,[readFileSync(resolve(root,path),'utf8')])
 for(const excluded of ['lib/administration/roster-local-time.ts','components/god-mode/god-studio.tsx']){
  const name='main-source/'+excluded
  assert.equal(plugin.resolveId(name),'\0'+name)
  assert.equal(plugin.load(plugin.resolveId(name)).map,null)
 }
})

test('broad evidence rejects a changed executable asset or absent reference',()=>{
 const base=mkdtempSync(resolve(tmpdir(),'upt-asset-parity-'))
 const standard=resolve(base,'standard'),mapped=resolve(base,'mapped')
 try{
  for(const directory of [standard,mapped]){
   mkdirSync(resolve(directory,'assets'),{recursive:true})
   writeFileSync(resolve(directory,'assets','root.js'),'export const example=1')
   writeFileSync(resolve(directory,'assets','root.css'),'.example{}')
  }
  writeFileSync(resolve(mapped,'assets','root.js.map'),'a hidden map is not executable')
  assert.equal(assertBrowserAssetParity(mapped,standard),2)
  assert.throws(()=>assertBrowserAssetParity(mapped),/REFERENCE_BUILD_REQUIRED/)
  assert.throws(()=>assertBrowserAssetParity(mapped,mapped),/REFERENCE_BUILD_REQUIRED/)
  writeFileSync(resolve(mapped,'assets','root.js'),'export const example=2')
  assert.throws(()=>assertBrowserAssetParity(mapped,standard),/ASSET_PARITY_FAILED/)
 }finally{rmSync(base,{recursive:true,force:true})}
})
