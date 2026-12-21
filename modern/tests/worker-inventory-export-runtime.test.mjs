import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const source=new URL('../src/screens/operations.tsx',import.meta.url).href
const exporter=new URL('../src/components/local-csv-export.tsx',import.meta.url).href
const slot=Symbol.for('upt.operations.inventory.export')
const state='globalThis[Symbol.for("upt.operations.inventory.export")]'
const aliases={
 react:'export const Suspense=()=>null;export const lazy=()=>()=>null;export const useRef=current=>({current});export const useState=initial=>{const f='+state+';const i=f.index++;return [initial==="workplaces"?"inventory":f.states[i]??initial,value=>{f.effects.push(value);f.states[i]=value}]}',
 '../lib/session':'export const useSession=()=>({identity:{id:"local-staff"}})',
 '../lib/use-private-query':'export const usePrivateQuery=()=>'+state+'.reply',
 '../lib/operational-reads':'export const allowedWorkplaces=()=>[],allowedInventory=()=>[],ownIncidents=()=>[]',
 '../lib/operational-mutations':'export const writesAvailable=()=>false,acknowledgeAllowedIncident=()=>{}',
 '../shared/weeztix-scan':'export const isEntranceWorkplace=()=>false,scanCopy={}',
 '../components/data-ui':'export const DataList=()=>null,Refresh=()=>null,Timestamp=()=>null,WhenLoading=()=>null',
 '../lib/use-locale':'export const useLocale=()=>({locale:'+state+'.locale})',
 '../lib/export-csv':'export const downloadCsv=(...args)=>'+state+'.download(...args)',
}
const hooks={
 resolve(id,context,next){
  if(context.parentURL===source&&id==='../components/local-csv-export')return {url:exporter,shortCircuit:true}
  return [source,exporter].includes(context.parentURL)&&Object.hasOwn(aliases,id)?{url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}:next(id,context)
 },
 load(url,context,next){return [source,exporter].includes(url)?{format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
  target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
 }}).outputText}:next(url,context)},
}
const hook=registerHooks(hooks)
const {default:Operations}=await import(source)
test.after(()=>hook.deregister())
const inventory={name:'Local cola',category:'Softs',available_quantity:12,total_quantity:15,missing_quantity:2,damaged_quantity:1}
function find(tree,predicate){
 if(Array.isArray(tree))return tree.map(x=>find(x,predicate)).find(Boolean)
 if(tree&&typeof tree==='object'){
  if(predicate(tree))return tree
  return find(tree.props?.children,predicate)
 }
}
function fixture(locale,reply={loading:false,error:null,data:[inventory]}){
 const f={locale,reply,effects:[],downloads:[],failed:false,index:0,states:[]}
 f.download=(...args)=>{f.downloads.push(args);if(f.failed)throw Error('Local download unavailable')}
 globalThis[slot]=f
 const render=()=>{f.index=0;const root=Operations(),view=find(root,x=>x.type?.name==='Inventory');const child=find(view.type(view.props),x=>x.type?.name==='LocalCsvExport');assert.equal(child.props.kind,'inventory');return child.type(child.props)}
 return {f,render,button:find(render(),x=>x.type==='button'&&typeof x.props.onClick==='function')}
}

test('Worker Inventory announces a failed CSV export in four languages, retains rows and permits explicit retry',async()=>{
 for(const [locale,buttonName,error,header] of [
  ['nl','CSV exporteren','De CSV kon niet worden geëxporteerd','Naam'],
  ['en','Export CSV','Could not export the CSV','Name'],
  ['fr','Exporter en CSV','Impossible d’exporter le fichier CSV','Nom'],
  ['de','CSV exportieren','Die CSV-Datei konnte nicht exportiert werden','Name'],
 ]){
  const {f,button,render}=fixture(locale)
  f.failed=true
  try{
   assert.equal(button.props.children,buttonName)
   await button.props.onClick()
   assert.ok(find(render(),x=>x.props?.role==='alert')?.props.children.startsWith(error),locale)
   assert.equal(f.downloads.length,1)
   f.failed=false
   await button.props.onClick()
   assert.equal(f.downloads.length,2)
   assert.deepEqual(f.downloads[0],f.downloads[1])
   assert.equal(f.downloads[1][1][0],header)
   assert.deepEqual(f.downloads[1][2],[['Local cola','Softs',12,15,2,1]])
   assert.equal(find(render(),x=>x.props?.role==='alert'),undefined)
  }finally{delete globalThis[slot]}
 }
})

test('Worker Inventory never exports when the inventory is empty, pending or unavailable',async()=>{
 for(const reply of [{loading:true,error:null,data:[inventory]},{loading:false,error:'request_failed',data:[inventory]},{loading:false,error:null,data:[]}]){
  const {f,button}=fixture('en',reply)
  try{
   assert.equal(button.props.disabled,true)
   await button.props.onClick()
   assert.deepEqual(f.downloads,[])
  }finally{delete globalThis[slot]}
 }
})

test('Worker Inventory makes one download when tapped twice during the pending export',async()=>{
 const {f,button}=fixture('en')
 try{
  await Promise.all([button.props.onClick(),button.props.onClick()])
  assert.equal(f.downloads.length,1)
  await button.props.onClick()
  assert.equal(f.downloads.length,2)
 }finally{delete globalThis[slot]}
})
