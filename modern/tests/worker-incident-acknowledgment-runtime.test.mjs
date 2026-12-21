import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const source=new URL('../src/screens/operations.tsx',import.meta.url).href
const slot=Symbol.for('upt.operations.incident.ack')
const state='globalThis[Symbol.for("upt.operations.incident.ack")]'
const aliases={
 react:'export const Suspense=()=>null;export const lazy=()=>()=>null;export const useRef=current=>{const f='+state+';const i=f.index++;return f.hooks[i]??(f.hooks[i]={current})};export const useState=initial=>{const f='+state+';const i=f.index++;return [initial==="workplaces"?"incidents":f.hooks[i]??initial,value=>{f.hooks[i]=value}]}',
 '../lib/session':'export const useSession=()=>({identity:{id:"local-staff"}})',
 '../lib/use-private-query':'export const usePrivateQuery=()=>'+state+'.reply',
 '../lib/operational-reads':'export const allowedWorkplaces=()=>[],allowedInventory=()=>[],ownIncidents=()=>[]',
 '../lib/operational-mutations':'export const writesAvailable=()=>'+state+'.enabled,acknowledgeAllowedIncident=id=>'+state+'.write(id)',
 '../shared/weeztix-scan':'export const isEntranceWorkplace=()=>false,scanCopy={}',
 '../components/data-ui':'export const DataList=()=>null,Refresh=()=>null,Timestamp=()=>null,WhenLoading=()=>null',
 '../components/local-csv-export':'export const LocalCsvExport=()=>null',
 '../lib/use-locale':'export const useLocale=()=>({locale:'+state+'.locale})',
}
const hook=registerHooks({
 resolve(id,context,next){return context.parentURL===source&&Object.hasOwn(aliases,id)?{url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}:next(id,context)},
 load(url,context,next){return url===source?{format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
  target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
 }}).outputText}:next(url,context)},
})
const {default:Operations}=await import(source)
test.after(()=>hook.deregister())

function collect(tree,predicate){
 if(Array.isArray(tree))return tree.flatMap(x=>collect(x,predicate))
 if(!tree||typeof tree!=='object')return []
 return [...(predicate(tree)?[tree]:[]),...collect(tree.props?.children,predicate)]
}
function fixture(locale='nl'){
 const f={locale,index:0,hooks:[],writes:[],refreshes:0,enabled:true}
 f.reply={loading:false,error:null,data:[
  {id:'one',status:'open',description:'Fixture water leak'},
  {id:'two',status:'open',description:'Fixture lighting out'},
  {id:'closed',status:'closed',description:'Already closed'},
 ],refresh(){f.refreshes++}}
 let held=Promise.withResolvers()
 f.hold=()=>{held=Promise.withResolvers();return held}
 f.write=id=>{f.writes.push(id);return held.promise}
 const render=()=>{f.index=0;const root=Operations(),view=collect(root,x=>x.type?.name==='Incidents')[0];return view.type(view.props)}
 const buttons=()=>collect(render(),x=>x.type==='button'&&typeof x.props.onClick==='function')
 const warning=()=>collect(render(),x=>x.props?.role==='alert')[0]
 globalThis[slot]=f
 return {f,buttons,warning,held}
}

test('one attempted acknowledgement at a time; a confirmed row does not re-open from a stale list',async()=>{
 const {f,buttons,held,warning}=fixture()
 try{
  const [first,second]=buttons()
  assert.equal(buttons().length,2)
  first.props.onClick();first.props.onClick();second.props.onClick()
  assert.deepEqual(f.writes,['one'])
  assert.deepEqual(buttons().map(b=>b.props.disabled),[true,true])
  held.resolve()
  await new Promise(setImmediate)
  assert.equal(f.refreshes,1)
  assert.equal(warning(),undefined)
  assert.equal(buttons().length,1)
  first.props.onClick()
  assert.deepEqual(f.writes,['one'])
  f.enabled=false
  assert.equal(buttons().length,0)
 }finally{held.resolve();delete globalThis[slot]}
})

test('temporary acknowledgement failure requests a fresh read and explains uncertainty in all four languages',async()=>{
 for(const [locale,expected] of [
  ['nl','niet bevestigd'],['en','could not be confirmed'],['fr','n’a pas pu être confirmée'],['de','konnte nicht bestätigt werden'],
 ]){
  const {f,buttons,held,warning}=fixture(locale)
  try{
   const prior=buttons()[0]
   prior.props.onClick()
   held.reject(Error('Fixture connection interruption'))
   await new Promise(setImmediate)
   assert.equal(f.refreshes,1)
   assert.deepEqual(f.writes,['one'])
   assert.ok(warning()?.props.children.includes(expected),locale)
   assert.equal(buttons().length,1,'failed row stays disabled until genuinely fresh data')
   prior.props.onClick()
   assert.deepEqual(f.writes,['one'],'a stale button cannot send again')
   f.reply.loading=true
   assert.equal(buttons().length,0)
   f.reply.loading=false
   f.reply.error='request_failed'
   assert.equal(buttons().length,0)
   f.reply.error=null
   f.reply.data=[{id:'one',status:'open',description:'Fixture water leak'}]
   const retry=f.hold()
   try{
    buttons()[0].props.onClick()
    assert.deepEqual(f.writes,['one','one'])
    retry.resolve()
    await new Promise(setImmediate)
    assert.equal(warning(),undefined)
    assert.equal(buttons().length,0)
   }finally{retry.resolve()}
  }finally{held.resolve();delete globalThis[slot]}
 }
})
