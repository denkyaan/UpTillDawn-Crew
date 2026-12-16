import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import ts from 'typescript'

const require=createRequire(import.meta.url)
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
function loadTypescript(path,resolve){
 const exports={}
 const {outputText}=ts.transpileModule(read(path),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}})
 runInNewContext(outputText,{exports,require:resolve})
 return exports
}
const actions=Object.fromEntries(['createCatalogItem','createCatalogWorkplace','updateCatalogItem','updateCatalogWorkplace'].map(key=>[key,()=>null]))
const {WorkplaceCatalogInventory}=loadTypescript('components/crew/workplace-catalog-inventory.tsx',id=>id==='@/lib/actions/workplace-catalog'?actions:id==='./workplace-catalog-create-form'?
 {WorkplaceCatalogCreateForm:({children})=>createElement('form',null,children)}:require(id))
const runtimeModules=new Map()
const loadRuntime=id=>{
 if(!id.startsWith('@/lib/'))return require(id)
 if(!runtimeModules.has(id))runtimeModules.set(id,loadTypescript(id.slice(2)+'.ts',loadRuntime))
 return runtimeModules.get(id)
}
const {translateRuntimeUi}=loadRuntime('@/lib/ui-translation-runtime')

const name='Merch'
const description='Bestaande omschrijving van de werkplek'
const html=renderToStaticMarkup(createElement(WorkplaceCatalogInventory,{
 workplaces:[{id:'sample',name,description,sort_order:20,is_active:true,minimum_staff:0,target_staff:0,maximum_staff:null}],
 items:[{id:'item',catalog_workplace_id:'sample',name:'Rek',category:'Kleding',default_quantity:7,is_active:true}],
}))

test('create and edit controls show accessible labels and meaning while preserving catalog values',()=>{
 assert.match(html,/<div data-no-translate="true" translate="no"[^>]*><h3[^>]*>Merch<\/h3><p[^>]*>Bestaande omschrijving van de werkplek<\/p>/)
 assert.match(html,/<label[^>]*>Werkpleknaam<input[^>]*name="name"[^>]*value="Merch"/)
 assert.match(html,/<label[^>]*>Omschrijving \(optioneel\)<input[^>]*name="description"[^>]*value="Bestaande omschrijving van de werkplek"/)
 assert.match(html,/<label[^>]*>Materiaalnaam<input[^>]*name="name"[^>]*value="Rek"/)
 assert.match(html,/<label[^>]*>Categorie \(optioneel\)<input[^>]*name="category"[^>]*value="Kleding"/)
 const numericFields=[...html.matchAll(/<label for="([^"]+)"[^>]*>([^<]+)<\/label><input id="\1" type="number"[^>]*aria-describedby="\1-help"[^>]*><p id="\1-help"[^>]*>([^<]+)<\/p>/g)]
 assert.equal(numericFields.length,10,'four settings each for create/edit and quantity each for create/edit')
 assert.equal(new Set(numericFields.map(([,id])=>id)).size,10)
 for(const [suffix,field,value] of [['order','sort_order','20'],['minimum','minimum_staff','0'],['target','target_staff','0'],['maximum','maximum_staff','']]){
  assert.match(html,new RegExp('<input id="catalog-workplace-sample-'+suffix+'"[^>]*(?=[^>]*name="'+field+'")(?=[^>]*value="'+value+'")[^>]*>'))
 }
 assert.match(html,/<input id="catalog-equipment-item-quantity"[^>]*value="7"/)
 assert.match(html,/<input id="catalog-equipment-new-sample-quantity"[^>]*value="1"/)
})

test('visible numeric labels and help use the shipped locale engine in NL, FR, EN and DE',()=>{
 const labels=[['Volgorde','Ordre','Order','Reihenfolge'],['Minimumbezetting','Effectif minimum','Minimum staffing','Mindestbesetzung'],['Doelbezetting','Effectif cible','Target staffing','Zielbesetzung'],['Maximumbezetting','Effectif maximum','Maximum staffing','Maximalbesetzung'],['Standaardaantal','Quantité standard','Default quantity','Standardanzahl']]
 const help=[...html.matchAll(/<p id="[^"]+-help"[^>]*>([^<]+)<\/p>/g)].map(([,text])=>text)
 assert.equal(new Set(help).size,5)
 for(const [i,locale] of ['nl','fr','en','de'].entries()){
  for(const [source,...rest] of labels)assert.equal(translateRuntimeUi(source,locale),[source,...rest][i])
  for(const source of new Set(help)){
   const translated=translateRuntimeUi(source,locale)
   assert.equal(translated===source,locale==='nl',source+' '+locale)
   assert.equal(translateRuntimeUi(translated,'nl'),source)
  }
 }
})
