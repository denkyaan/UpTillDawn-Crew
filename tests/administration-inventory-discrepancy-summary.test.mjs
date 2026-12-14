import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import test from "node:test"
import {readAdministrationInventorySummary} from "../lib/administration/inventory-discrepancy-summary.ts"

const group = {event_id:null,event_name:null,items:"9007199254740993",damaged:"0",missing:"99"}

test("accepts exact decimal text counts and distinguishes empty from unavailable inventory",()=>{
 assert.deepEqual(readAdministrationInventorySummary({total_items:"0",groups:[]}),{totalItems:"0",groups:[]})
 const result=readAdministrationInventorySummary({total_items:group.items,groups:[group]})
 assert.equal(result?.totalItems,group.items)
 assert.equal(result?.groups[0].eventId,null)
 assert.equal(result?.groups[0].missing,"99")
})

test("rejects malformed, duplicate or incomplete aggregates rather than reporting false totals",()=>{
 assert.equal(readAdministrationInventorySummary(null),null)
 assert.equal(readAdministrationInventorySummary({total_items:"1",groups:[]}),null)
 assert.equal(readAdministrationInventorySummary({total_items:group.items,groups:[group,group]}),null)
 assert.equal(readAdministrationInventorySummary({total_items:group.items,groups:[{...group,missing:-1}]}),null)
})

test("the canonical shared inventory page requests one signed read and keeps paged detail",()=>{
 const page=readFileSync(new URL("../app/(app)/portals/administration/modules/[slug]/page.tsx",import.meta.url),"utf8")
 assert.match(page,/rpc\("upt_administration_inventory_discrepancy_summary",selectedEvent\?\{p_event:selectedEvent\}:\{\},\{get:true\}\)/)
 assert.match(page,/inventoryPageSize=100/)
 assert.match(page,/\.range\(inventoryStart,inventoryStart\+inventoryPageSize\)/)
 // Guard against reintroducing a capped mass inventory read, not unrelated
 // numerical timeouts in the shared documents section.
 assert.doesNotMatch(page,/summaryRows|\.limit\(5_?000\)|\.range\(0,\s*4_?999\)/)
})
