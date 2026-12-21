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

test('Maker reads once for rapid refresh and shows only confirmed, matching diagnostic entries',async()=>{
 const f={locale:'nl',index:0,states:[],reads:[],downloads:[]}
 let receipt=Promise.withResolvers()
 f.diagnostics=path=>{f.reads.push(path);return receipt.promise}
 f.download=(...args)=>f.downloads.push(args)
 globalThis[slot]=f
 const render=()=>{f.index=0;return MakerDiagnostics()}
 const button=(tree,label)=>find(tree,x=>x.type==='button'&&(label===undefined||x.props.children===label))
 const sections=tree=>{
  const found=[]
  function visit(x){
   if(Array.isArray(x))x.forEach(visit)
   else if(x&&typeof x==='object'){
    if(x.type?.name==='Section')found.push(x.type(x.props))
    visit(x.props?.children)
   }
  }
  visit(tree);return found
 }
 const contains=(tree,value)=>Boolean(find(tree,x=>x.props?.children===value))
 const first=receipt
 try{
  const refresh=button(render()).props.onClick;refresh();refresh()
  assert.deepEqual(f.reads,['/api/v1/god/diagnostics'])
  assert.equal(button(render()).props.disabled,true)
  assert.equal(sections(render()).length,0)
  first.resolve({errors:[
   {name:'Action needed',route:'/ops',status:'open',severity:'critical',needsMaker:true,count:3,at:'2026-03-01T10:00:00Z'},
   {type:'Background task',severity:'low',at:'2026-03-01T11:00:00Z'},
  ],audit:[{action:'Local audit',at:'2026-03-01T10:00:00Z'}],recovery:[]})
  await new Promise(setImmediate)
  let views=sections(render())
  assert.equal(views.length,3)
  assert.ok(contains(views[0],'Action needed'))
  assert.ok(contains(views[0],'Background task'))
  assert.ok(contains(views[0],'/ops'))
  assert.ok(contains(views[2],'Local audit'))
  find(render(),x=>x.type==='input'&&x.props.type==='checkbox').props.onChange({target:{checked:true}})
  views=sections(render())
  assert.ok(contains(views[0],'Action needed'))
  assert.equal(contains(views[0],'Background task'),false)
  const search=()=>find(render(),x=>x.type==='input'&&x.props.type==='search')
  search().props.onChange({target:{value:'no matching report'}})
  const exportLabel='Exporteer afgeschermde foutlijst'
  const unavailable=button(render(),exportLabel)
  assert.equal(unavailable.props.disabled,true)
  await unavailable.props.onClick()
  assert.deepEqual(f.downloads,[])
  search().props.onChange({target:{value:'/ops'}})
  await button(render(),exportLabel).props.onClick()
  assert.deepEqual(f.downloads[0][2],[['Action needed','/ops','open','critical','Ja',3,'2026-03-01T10:00:00Z']])

  const malformed=[
   {errors:[],audit:[]},
   {errors:[{name:{unexpected:'a display field must be text'}}],recovery:[],audit:[]},
   {errors:[{name:'Unexpected count',count:-1}],recovery:[],audit:[]},
   {errors:[{name:'Invalid timestamp',at:'2026-02-29T11:00:00Z'}],recovery:[],audit:[]},
   {errors:[{name:'Unconfirmed flag',needsMaker:'false'}],recovery:[],audit:[]},
  ]
  for(const payload of malformed){
   receipt=Promise.withResolvers()
   button(render()).props.onClick()
   receipt.resolve(payload)
   await new Promise(setImmediate)
   assert.equal(sections(render()).length,0,'incomplete data never enters the browser display')
   assert.ok(find(render(),x=>x.props?.role==='alert'))
   assert.equal(button(render(),exportLabel),undefined)
  }
  assert.deepEqual(f.reads,Array(1+malformed.length).fill('/api/v1/god/diagnostics'))
 }finally{first.resolve({errors:[],audit:[],recovery:[]});receipt.resolve({errors:[],audit:[],recovery:[]});delete globalThis[slot]}
})
