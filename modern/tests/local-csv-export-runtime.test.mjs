import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const source=new URL('../src/components/local-csv-export.tsx',import.meta.url).href
const slot=Symbol.for('upt.local.csv.export')
const state='globalThis[Symbol.for("upt.local.csv.export")]'
const aliases={
 react:'export const useRef=current=>({current});export const useState=initial=>{const f='+state+';const i=f.index++;return [f.states[i]??initial,value=>{f.states[i]=value}]}',
 '../lib/use-locale':'export const useLocale=()=>({locale:'+state+'.locale})',
 '../lib/export-csv':'export const downloadCsv=(...args)=>'+state+'.download(...args)',
}
const hook=registerHooks({
 resolve(id,context,next){return context.parentURL===source&&Object.hasOwn(aliases,id)?{url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}:next(id,context)},
 load(url,context,next){return url===source?{format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
  target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
 }}).outputText}:next(url,context)},
})
const {LocalCsvExport}=await import(source)
test.after(()=>hook.deregister())

test('shift and finance CSV actions share local recovery and localized file columns without replay',async()=>{
 for(const [kind,file,rows] of [
  ['shifts','mijn-diensten.csv',[['Bar','2026-03-01T10:00:00Z','2026-03-01T11:00:00Z','accepted']]],
  ['documents','administratie-documenten.csv',[['Locally verified','sales_invoice','2026-03-01',null,'EUR',12.15,'draft',null]]],
 ])for(const [locale,buttonName,error,shiftHeader,docHeader] of [
  ['nl','CSV exporteren','De CSV kon niet worden geëxporteerd','Functie','Nummer'],
  ['en','Export CSV','Could not export the CSV','Role','Number'],
  ['fr','Exporter en CSV','Impossible d’exporter le fichier CSV','Fonction','Numéro'],
  ['de','CSV exportieren','Die CSV-Datei konnte nicht exportiert werden','Funktion','Nummer'],
 ]){
  const f={locale,index:0,states:[],downloads:[],failed:true},render=(value=rows)=>{f.index=0;return LocalCsvExport({kind,rows:value}).props.children}
  f.download=(...args)=>{f.downloads.push(args);if(f.failed)throw Error('Local browser download interrupted')}
  globalThis[slot]=f
  try{
   const [button]=render()
   assert.equal(button.props.children,buttonName)
   await Promise.all([button.props.onClick(),button.props.onClick()])
   const [,feedback]=render()
   assert.equal(feedback.props.role,'alert')
   assert.ok(feedback.props.children.startsWith(error))
   assert.deepEqual(f.downloads.map(([name,headers,values])=>[name,headers[0],values]),[[file,kind==='shifts'?shiftHeader:docHeader,rows]])
   f.failed=false
   await render()[0].props.onClick()
   assert.equal(render()[1],false)
   assert.deepEqual(f.downloads[0],f.downloads[1])
   for(const unavailable of [null,[]]){
    const [disabled]=render(unavailable)
    assert.equal(disabled.props.disabled,true)
    await disabled.props.onClick()
   }
   assert.equal(f.downloads.length,2)
  }finally{delete globalThis[slot]}
 }
})

test('verified shifts and finance documents provide only current confirmed rows to the local exporter',()=>{
 for(const [view,kind,field] of [['crew','shifts','x.scheduled_start'],['administration','documents','x.document_number']]){
  const code=readFileSync(new URL('../src/screens/'+view+'.tsx',import.meta.url),'utf8')
  const line=code.split('\n').find(x=>x.includes('<LocalCsvExport kind="'+kind+'"'))
  assert.match(line,/rows=\{r\.loading\|\|r\.error\?null:r\.data\?\.map/)
  assert.ok(line.includes(field))
 }
})
