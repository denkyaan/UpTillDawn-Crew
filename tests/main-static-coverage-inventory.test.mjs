import test from 'node:test'
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {relative,resolve} from 'node:path'
import {extraStaticByRole,extraStaticAliases,expectedExtraStaticAlias,uncoveredDynamicProtectedRoutes} from '../modern/tests/qa-extra-static-route-cases.mjs'

test('the 33 additional static cases cover all formerly unlisted protected static pages',()=>{
 const root=resolve('app/(app)')
 function pages(dir){
  return readdirSync(dir,{withFileTypes:true}).flatMap(f=>{
   const full=resolve(dir,f.name)
   if(f.isDirectory())return pages(full)
   return f.name==='page.tsx'?['/'+relative(root,full).replace(/(?:\/)?page\.tsx$/,'').replace(/\[([^\]]+)\]/g,':$1')]:[]
  })
 }
 const actual=pages(root)
 const source=readFileSync('modern/tests/qa-local-release-browser.mjs','utf8')
 const baseline=source.split('const cases=[')[1].split('assert.equal(cases.length')[0]
 const basePaths=new Set([...baseline.matchAll(/'([^']+)'/g)].map(m=>m[1]).filter(x=>x.startsWith('/')))
 const extra=Object.values(extraStaticByRole).flat()
 const routes=new Set([...basePaths,...extra,...uncoveredDynamicProtectedRoutes])
 assert.deepEqual([...routes].sort(),actual.sort())
 assert.equal(extra.length,33)
 assert.equal(uncoveredDynamicProtectedRoutes.length,8)
 assert.ok(Object.keys(extraStaticAliases).every(p=>extra.includes(p)))
 assert.equal(actual.length,81)
})

test('Head workspace preference does not reinterpret staff or responsible landings',()=>{
 assert.equal(expectedExtraStaticAlias('staff','landing','/'),undefined)
 assert.equal(expectedExtraStaticAlias('responsible','landing','/'),undefined)
 assert.equal(expectedExtraStaticAlias('head_admin','deep','/'),'/admin')
 assert.equal(expectedExtraStaticAlias('administration','deep','/portals/administration/modules/contacts'),'/portals/administration/counterparties')
 assert.equal(expectedExtraStaticAlias('administration','deep','/portals/administration/sales'),'/portals/administration')
})
