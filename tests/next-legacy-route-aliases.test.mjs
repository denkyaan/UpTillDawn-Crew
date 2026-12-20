import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks,stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'

const aliases=[
 ['app/(app)/admin/health/page.tsx','/admin'],
 ['app/(app)/admin/management/page.tsx','/admin'],
 ['app/(app)/admin/management/leadership/page.tsx','/personnel'],
 ['app/(app)/portals/administration/overview/page.tsx','/portals/administration'],
 ['app/god-mode/login/page.tsx','/login/admin'],
 ['app/god-mode/setup/page.tsx','/login/admin'],
 ['app/(app)/shifts/page.tsx','/workplaces'],
]
const urls=new Set(aliases.map(([path])=>new URL('../'+path,import.meta.url).href))
const invoiceUrl=new URL('../app/(app)/admin/management/invoices/%5Bid%5D/page.tsx',import.meta.url).href
const stub=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
const scope=Symbol.for('upt-route-alias-fixture')
const hooks=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===invoiceUrl&&id==='@/app/(app)/portals/administration/modules/invoices/[id]/page')
   return stub('export default async ({params,adminTool})=>({id:(await params).id,adminTool})')
  if(urls.has(context.parentURL)){
   if(id==='next/navigation')return stub('export const redirect=destination=>{throw Object.assign(new Error("route redirect"),{destination})}')
   if(id==='@/lib/actions/auth')return stub('export const getCurrentUser=async()=>globalThis[Symbol.for("upt-route-alias-fixture")]')
  }
  return next(id,context)
 },
 load(url,context,next){
  // These redirect-only TSX files contain plain JavaScript. Keep the exact
  // source and file URL so coverage reports the executed original lines.
  if(url===invoiceUrl)return {format:'module',source:stripTypeScriptTypes(readFileSync(new URL(url),'utf8')),shortCircuit:true}
  if(urls.has(url))return {format:'module',source:readFileSync(new URL(url),'utf8'),shortCircuit:true}
  return next(url,context)
 },
})
const [pages,invoice]=await Promise.all([Promise.all(aliases.map(([path])=>import(new URL('../'+path,import.meta.url).href))),
 import(invoiceUrl)]).finally(()=>hooks.deregister())

for(const [i,[path,destination]] of aliases.entries()){
 if(path.includes('/shifts/'))continue
 test(path+' resolves its intentional historical alias',()=>{
  assert.throws(()=>pages[i].default(),error=>error.destination===destination)
 })
}

test('the legacy shifts route opens workplaces only for a signed session',async t=>{
 const shifts=pages.at(-1).default
 t.after(()=>delete globalThis[scope])
 globalThis[scope]=null
 assert.equal(await shifts(),null)
 globalThis[scope]={id:'fixture-person'}
 await assert.rejects(shifts(),error=>error.destination==='/workplaces')
})


test('Admin invoice detail keeps the shared invoice view in Admin, with the original selected invoice',async()=>{
 const id='aa7a7f34-3850-45e8-90d8-6bdd49c08ca0'
 assert.deepEqual(await invoice.default({params:Promise.resolve({id})}),{id,adminTool:true})
 assert.equal(invoice.dynamic,'force-dynamic')
})
