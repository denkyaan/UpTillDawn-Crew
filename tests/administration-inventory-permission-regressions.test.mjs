import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const modulePage=readFileSync('app/(app)/portals/administration/modules/[slug]/page.tsx','utf8')
const inventoryPage=readFileSync('app/(app)/portals/administration/modules/inventory/page.tsx','utf8')
const adminInventoryPage=readFileSync('app/(app)/admin/management/inventory/page.tsx','utf8')
const disciplinePage=readFileSync('app/(app)/portals/administration/promotion-discipline/page.tsx','utf8')
const browserTest=readFileSync('scripts/administration-full-browser-e2e.mjs','utf8')

test('inventory preserves event search params and applies event scope to records and counts',()=>{
 assert.match(inventoryPage,/searchParams/)
 assert.match(inventoryPage,/AdministrationModulePage\(\{params:Promise\.resolve\(\{slug:"inventory"\}\),searchParams\}\)/)
 assert.match(modulePage,/const candidateEvent=slug==="inventory"/)
 assert.match(modulePage,/upt_administration_inventory_discrepancy_summary",selectedEvent\?\{p_event:selectedEvent\}:\{\},\{get:true\}/)
 assert.match(modulePage,/const items=supabase\.from\("inventory_items"\)\.select\("id,name,missing_quantity,damaged_quantity,event_id",\{count:"exact"\}\)/)
 assert.match(modulePage,/const window=await \(selectedEvent\?items\.eq\("event_id",selectedEvent\):items\)/)
 assert.match(modulePage,/const totals=supabase\.from\("inventory_items"\)\.select\("id",\{count:"exact",head:true\}\)/)
 assert.match(modulePage,/const confirmation=await \(selectedEvent\?totals\.eq\("event_id",selectedEvent\):totals\)/)
 assert.match(adminInventoryPage,/searchParams,adminTool:true/)
 assert.match(modulePage,/const inventoryPath=adminTool\?"\/admin\/management\/inventory":"\/portals\/administration\/modules\/inventory"/)
 assert.match(modulePage,/href=\{inventoryPath\}/)
 assert.match(modulePage,/\$\{inventoryPath\}\?event=\$\{encodeURIComponent\(event\.id\)\}/)
 assert.match(modulePage,/\$\{inventoryPath\}\?page=\$\{previousInventoryPage\}\$\{selectedEvent\?/)
 assert.match(modulePage,/\$\{inventoryPath\}\?page=\$\{inventoryPage\+1\}\$\{selectedEvent\?/)
 assert.match(browserTest,/browserDestination\(u\)===expectedClickedPath/)
})

test('office staff cannot follow admin-only promotion discipline navigation',()=>{
 assert.match(modulePage,/\(current\.realIsAdmin\|\|current\.isOwner\).*href=\{adminTool\?"\/admin\/management\/promotion-discipline":"\/portals\/administration\/promotion-discipline"\}/)
 assert.match(disciplinePage,/!actor\.realIsAdmin&&!actor\.isOwner/)
 assert.match(disciplinePage,/actor\.approved&&!actor\.isOwner/)
 assert.match(disciplinePage,/actor\.account_blocked&&!actor\.isOwner/)
})
