import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {fileURLToPath} from 'node:url'
import test from 'node:test'

const root=new URL('../',import.meta.url)
const hook=registerHooks({resolve(id,context,next){
 if(id==='@/lib/admin-administration-navigation')
  return next(new URL('lib/admin-administration-navigation.ts',root).href,context)
 return next(id,context)
}})
const [{NAV_ITEMS},nav]=await Promise.all([
 import('../components/layout/navigation-items.ts'),
 import('../lib/admin-administration-navigation.ts'),
]).finally(()=>hook.deregister())

const resolvePage=href=>existsSync(fileURLToPath(new URL('app/(app)'+(href==='/'?'':href)+'/page.tsx',root)))

test('each common navigation shortcut opens one declared local page',()=>{
 for(const field of ['href','key'])assert.equal(new Set(NAV_ITEMS.map(item=>item[field])).size,NAV_ITEMS.length,field)
 for(const item of NAV_ITEMS){
  const resolved=new URL(item.href,'https://app.invalid')
  assert.equal(resolved.origin,'https://app.invalid',item.key)
  assert.equal(resolved.pathname,item.href,item.key)
  assert.ok(resolvePage(item.href),item.href)
  assert.ok(item.label.trim(),item.key)
  assert.equal(item.icon.$$typeof,Symbol.for('react.forward_ref'),item.key)
 }
})

test('all cross-listed Administration workspaces use native Admin routes, groups and four real labels',()=>{
 const workspaceOwners=Object.values(nav.adminAdministrationGroupKeys).flat()
 const workspaceItems=NAV_ITEMS.filter(item=>item.key.startsWith('admin-'))
 assert.deepEqual(new Set(workspaceOwners),new Set(workspaceItems.map(item=>item.key)))
 assert.equal(new Set(workspaceOwners).size,workspaceOwners.length)
 for(const entry of workspaceItems){
  assert.match(entry.href,/^\/admin\/management\/[a-z-]+$/)
  assert.deepEqual(entry.roles,['admin'],entry.key)
  assert.equal(entry.href,nav.adminAdministrationHref(entry.key))
  const labels=['nl','fr','en','de'].map(locale=>nav.adminAdministrationLabel(entry.key,locale))
  assert.equal(labels[0],entry.label,entry.key)
  assert.ok(labels.every(label=>typeof label==='string'&&label.trim()),entry.key)
  assert.ok(new Set(labels).size>1,entry.key)
 }
 assert.equal(nav.adminAdministrationHref('made-up'),null)
 assert.equal(nav.adminAdministrationLabel('made-up','nl'),null)
})
