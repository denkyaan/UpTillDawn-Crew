import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const admin=read('app/(app)/inventory/page.tsx')
const receipt=read('components/administration/inventory-receipts.tsx')
const focus=read('components/administration/inventory-receipt-focus.tsx')
const office=read('app/(app)/portals/administration/modules/[slug]/page.tsx')

test('Admin Inventory offers a single localized contextual link, not a second receipt workflow',()=>{
 assert.match(admin,/const locale=await requestUiLocale\(\)/)
 assert.match(admin,/const receiptLocale=isAdmin&&current\.realIsAdmin\?locale:null/)
 assert.equal([...admin.matchAll(/href="\/admin\/management\/inventory#inventory-receipts"/g)].length,1)
 assert.match(admin,/\{receiptLocale&&<Link prefetch=\{false\} href="\/admin\/management\/inventory#inventory-receipts"/)
 for(const copy of ['Aankopen ontvangen','Réceptionner les achats','Receive purchases','Einkäufe übernehmen'])assert.ok(admin.includes(copy))
 assert.doesNotMatch(admin,/upt_receive_invoice_inventory|<InventoryReceipts\b|\?event=[^"']*#inventory-receipts/)
 assert.equal([...office.matchAll(/<InventoryReceipts\b/g)].length,1)
})

test('the existing, signed receipt panel can receive focus after Main route navigation',()=>{
 assert.match(receipt,/<section id="inventory-receipts" tabIndex=\{-1\} aria-labelledby="inventory-receipts-heading"/)
 assert.match(receipt,/<InventoryReceiptFocus\/>.*<h2 id="inventory-receipts-heading"/)
 assert.match(focus,/if\(window\.location\.hash!=='#inventory-receipts'\)return/)
 assert.match(focus,/document\.getElementById\('inventory-receipts'\)/)
 assert.match(focus,/panel\.focus\(\{preventScroll:true\}\)/)
 assert.match(focus,/panel\.scrollIntoView\(\{block:'start'\}\)/)
})

test('opening the purchase panel is independent of permission to post a receipt',()=>{
 assert.match(receipt,/const access=await administrationAccess\(\)\s+if\(!access\.ok&&access\.status===503\)throw Error\('Administration access temporarily unavailable'\)\s+if\(!access\.ok\|\|!access\.user\.realIsAdmin\)redirect/)
 assert.equal([...receipt.matchAll(/\.rpc\('upt_receive_invoice_inventory'/g)].length,1)
 assert.match(receipt,/\.in\('event_id',events\)\.eq\('is_active',true\)/)
 assert.match(receipt,/items\.every\(row=>events\.includes\(row\.event_id\)/)
 assert.match(receipt,/catalogue\.set\(item\.event_id,options\)/)
 assert.match(receipt,/catalogue\.get\(invoice\.event_id\)\?\?\[\]/)
 assert.match(receipt,/<InventoryPurchaseReceiptForm [^>]+receiveAction=\{receive\}/)
})
