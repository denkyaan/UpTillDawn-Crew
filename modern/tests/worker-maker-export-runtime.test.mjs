import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const source=new URL('../src/screens/maker-diagnostics.tsx',import.meta.url).href
const slot=Symbol.for('upt.maker.csv.fixture')
const state='globalThis[Symbol.for("upt.maker.csv.fixture")]'
const aliases={
 react:'export const useRef=current=>({current});export const useMemo=fn=>fn();export const useState=initial=>{const f='+state+';const id=f.index++;return [f.states[id]??initial,value=>{f.states[id]=value}]}',
 '../lib/use-locale':'export const useLocale=()=>({locale:'+state+'.locale})',
 '../lib/owner-api':'export const protectedCandidateGet=path=>'+state+'.diagnostics(path)',
 '../lib/export-csv':'export const downloadCsv=(...args)=>'+state+'.download(...args)',
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL!==source)return next(id,context)
  if(Object.hasOwn(aliases,id))return {url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}
  if(id.startsWith('../shared/')&&!id.endsWith('.ts'))return next(new URL(id+'.ts',source).href,context)
  return next(id,context)
 },
 load(url,context,next){return url===source?{format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
  target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
 }}).outputText}:next(url,context)},
})
const {default:MakerDiagnostics}=await import(source)
test.after(()=>hook.deregister())

function find(tree,predicate){
 if(Array.isArray(tree))return tree.map(x=>find(x,predicate)).find(Boolean)
 if(tree&&typeof tree==='object'){
  if(predicate(tree))return tree
  return find(tree.props?.children,predicate)
 }
}

test('Maker export errors are separate from diagnostic reads and an explicit retry exports the same visible rows',async()=>{
 for(const [locale,exportLabel,feedback] of [
  ['nl','Exporteer afgeschermde foutlijst','De foutlijst kon niet worden geëxporteerd'],
  ['en','Export sanitized error list','Could not export the error list'],
  ['fr','Exporter la liste d’erreurs protégées','Impossible d’exporter la liste d’erreurs'],
  ['de','Bereinigte Fehlerliste exportieren','Die Fehlerliste konnte nicht exportiert werden'],
 ]){
  const f={locale,index:0,states:[],reads:[],downloads:[],failed:true}
  f.diagnostics=async path=>{f.reads.push(path);return {errors:[{name:'Local signal',severity:'medium',at:'2026-03-01T10:00:00Z'}],audit:[],recovery:[]}}
  f.download=(...args)=>{f.downloads.push(args);if(f.failed)throw Error('Local browser download interrupted')}
  globalThis[slot]=f
  const render=()=>{f.index=0;return MakerDiagnostics()}
  const button=(tree,label)=>find(tree,x=>x.type==='button'&&(label===undefined||x.props.children===label))
  try{
   assert.equal(button(render(),exportLabel),undefined,'no export without loaded diagnostics')
   await button(render()).props.onClick()
   const first=button(render(),exportLabel)
   assert.ok(first)
   await Promise.all([first.props.onClick(),first.props.onClick()])
   const view=render()
   assert.ok(find(view,x=>x.props?.role==='alert'&&x.props.children.startsWith(feedback)))
   assert.equal(f.downloads.length,1)
   assert.equal(f.downloads[0][0],'maker-errors-sanitized.csv')
   assert.equal(f.downloads[0][2][0][0],'Local signal')
   f.failed=false
   await button(view,exportLabel).props.onClick()
   assert.equal(find(render(),x=>x.props?.role==='alert'),undefined)
   assert.deepEqual(f.downloads[0],f.downloads[1])
   assert.deepEqual(f.reads,['/api/v1/god/diagnostics'])
  }finally{delete globalThis[slot]}
 }
})
