import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {compactTranslationRows} from '../modern/tooling/compact-ui-catalog.mjs'

function evaluate(source){
 const exports={}
 const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
 runInNewContext(js,{exports,require:()=>assert.fail('Catalogs should not acquire external runtime dependencies')})
 return exports
}

test('translation row compaction keeps original text, keys, property order and object independence',()=>{
 const row="{de:'Auszahlung wurde mit Zeilenumbruch\\n und Umlaut gespeichert.',fr:'Le versement est enregistré, sans modification.',en:'The payment was recorded with this exact punctuation.'}"
 const base='"use strict";export const words = {"first":'+row+',"second":'+row+'}'
 const smaller=compactTranslationRows(base,'/lib/ui-translation-catalog-app.ts')
 assert.ok(smaller?.startsWith('"use strict";'))
 assert.ok(smaller.length<base.length)
 const original=evaluate(base).words,optimized=evaluate(smaller).words
 assert.equal(JSON.stringify(optimized),JSON.stringify(original))
 assert.notEqual(optimized.first,optimized.second)
 optimized.first.fr='Fixture mutation'
 assert.equal(optimized.second.fr,original.second.fr)
 assert.equal(compactTranslationRows(base,'/lib/other.ts'),null)
})

test('common row shapes compact unique rows in order and leave evaluated values alone',()=>{
 const keys=Array.from({length:48},(_,i)=>'word'+i)
 const source='export const words={'+keys.map((key,i)=>{
  const fields={fr:'Valeur '+i,en:'Value '+i,de:'Wert '+i}
  const order=i<24?['fr','en','de']:['de','en','fr']
  return JSON.stringify(key)+':{'+order.map(locale=>locale+': '+JSON.stringify(fields[locale])).join(', ')+'}'
 }).join(',')+",dynamic:{de:'Wert',en:String(3),fr:'Valeur'}}"
 const before=evaluate(source).words
 const compacted=compactTranslationRows(source,'lib/ui-translation-complete.ts')
 assert.ok(compacted?.includes('/* @__PURE__ */'))
 assert.ok(compacted.includes("en:String(3)"))
 assert.match(compacted,/const __uptUiRow\d+=\(de,en,fr\)=>\(\{de,en,fr\}\)/)
 const after=evaluate(compacted).words
 assert.equal(JSON.stringify(after),JSON.stringify(before))
 assert.deepEqual(Object.keys(after.word0),['fr','en','de'])
 assert.deepEqual(Object.keys(after.word24),['de','en','fr'])
 assert.notEqual(after.word0,after.word1)
 assert.equal(compactTranslationRows(compacted,'lib/ui-translation-complete.ts'),null)
})

function catalogKeys(source){
 const roots=ts.createSourceFile('catalog.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS)
 const keys=new Set(['Fixture unknown key'])
 function visit(node){
  if(ts.isPropertyAssignment(node)&&ts.isStringLiteral(node.name)&&ts.isObjectLiteralExpression(node.initializer)){
   const names=new Set(node.initializer.properties.filter(ts.isPropertyAssignment).map(prop=>prop.name.getText(roots).replace(/^['"]|['"]$/g,'')))
   if(['fr','en','de'].every(locale=>names.has(locale))){
    keys.add(node.name.text)
    for(const field of node.initializer.properties)if(ts.isPropertyAssignment(field)&&ts.isStringLiteral(field.initializer))keys.add(field.initializer.text)
   }
  }
  ts.forEachChild(node,visit)
 }
 visit(roots)
 return keys
}
test('translated catalog exports and lookup results are unchanged for every supported language',t=>{
 const files=readdirSync('lib').filter(name=>/^ui-translation-(catalog-.*|extensions|complete)\.ts$/.test(name))
 let compacted=0,lookups=0
 for(const file of files){
  const source=readFileSync('lib/'+file,'utf8')
  const transformed=compactTranslationRows(source,'lib/'+file)
  if(transformed)compacted++
  const before=evaluate(source),after=evaluate(transformed??source)
  assert.deepEqual(Object.keys(after),Object.keys(before),file)
  assert.equal(JSON.stringify(after),JSON.stringify(before),file)
  const keys=catalogKeys(source)
  for(const value of Object.values(before))if(value&&typeof value==='object')for(const key of Object.keys(value))keys.add(key)
  for(const [name,lookup] of Object.entries(before)){
   if(typeof lookup!=='function'||!/^translate.*(?:Ui|Extension)$/.test(name))continue
   for(const key of keys)for(const locale of ['nl','fr','en','de']){
    assert.equal(after[name](key,locale),lookup(key,locale),file+' / '+name+' / '+locale+' / '+key)
    lookups++
   }
  }
 }
 assert.ok(compacted>=3)
 assert.ok(lookups>=12000)
 t.diagnostic(lookups+' exact locale/key lookups matched across '+files.length+' catalogs')
})

test('base FR/EN compaction preserves repeated values and all actual lookups',()=>{
 const file='lib/ui-translations.ts'
 const source=readFileSync(file,'utf8')
 const compiled=compactTranslationRows(source,file)
 assert.ok(compiled)
 const original=evaluate(source),result=evaluate(compiled)
 assert.deepEqual(Object.keys(result),Object.keys(original))
 assert.equal(JSON.stringify(result.UI_TRANSLATIONS),JSON.stringify(original.UI_TRANSLATIONS))
 for(const [key,row] of Object.entries(original.UI_TRANSLATIONS)){
  for(const text of [key,row.fr,row.en]){
   for(const locale of ['nl','fr','en']){
    assert.equal(result.translateUiText(text,locale),original.translateUiText(text,locale))
   }
  }
 }
})

test('collapsed equal literal values retain each row shape and field order',()=>{
 const rows=Array.from({length:9},(_,i)=>{
  const label=JSON.stringify('Trilingual repeated value with punctuation '+i+' !')
  return 'row'+i+':{fr:'+label+',en:'+label+',de:"Wert '+i+'"}'
 })
 const source='export const rows={'+rows.join(',')+'};'
 const compiled=compactTranslationRows(source,'lib/ui-translation-runtime.ts')
 assert.match(compiled,/const __uptUiRow\d+=\(fr,de\)=>\(\{fr,en:fr,de\}\)/)
 const a=evaluate(source).rows,b=evaluate(compiled).rows
 assert.equal(JSON.stringify(b),JSON.stringify(a))
 assert.deepEqual(Object.keys(b.row0),['fr','en','de'])
 b.row0.en='changed after compilation'
 assert.equal(b.row0.fr,a.row0.fr)
 assert.equal(b.row1.en,a.row1.en)
})
