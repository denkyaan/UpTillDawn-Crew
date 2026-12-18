import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
import {administrationCategoryForPath,administrationNavigationGroups,administrationRoute} from '../lib/administration/navigation.ts'

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const navigation=read('components/administration/administration-navigation.tsx')

test('administration overview does not navigate again when already on overview',()=>{
 assert.match(navigation,/window\.location\.pathname===route\("dashboard"\)&&!window\.location\.search&&!window\.location\.hash\)event\.preventDefault\(\)/)
})

test('the portal layout mounts the shared navigation; every rendered link is canonical and never prefetched',()=>{
 const layout=read('app/(app)/portals/administration/layout.tsx')
 const lazy=read('components/administration/lazy-administration-navigation.tsx')
 assert.match(layout,/<LazyAdministrationNavigation\s/)
 assert.match(lazy,/import\("@\/components\/administration\/administration-navigation"\)/)
 const source=ts.createSourceFile('navigation.tsx',navigation,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
 let links=0
 function walk(node){
  if((ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node))&&node.tagName.getText(source)==='Link'){
   links++
   const attributes=new Map(node.attributes.properties.filter(ts.isJsxAttribute).map(a=>[a.name.getText(source),a.initializer?.getText(source)]))
   assert.equal(attributes.get('prefetch'),'{false}')
   assert.match(attributes.get('href'),/^\{route\((?:slug|"dashboard")\)\}$/)
  }
  ts.forEachChild(node,walk)
 }
 walk(source)
 assert.ok(links>=2)
})

test('all displayed subtabs round trip to a unique destination inside their own portal',()=>{
 const paths=new Set()
 for(const {key,slugs} of administrationNavigationGroups)for(const slug of slugs){
  const destination=administrationRoute(slug)
  assert.ok(destination==='/portals/administration'||destination.startsWith('/portals/administration/'))
  assert.equal(administrationCategoryForPath(destination),key,slug)
  assert.equal(paths.has(destination),false,slug)
  paths.add(destination)
 }
 for(const [slug,expected] of [
  ['finance','/portals/administration/finance'],
  ['profile','/portals/administration/profile'],
  ['artists','/portals/administration/modules/artists'],
 ])assert.equal(administrationRoute(slug),expected)
})
