import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {readBookingNoteSearch} from '../lib/administration/booking-note-choices.ts'
const route=readFileSync("app/api/administration/assistant/booking-notes/route.ts","utf8")
const ui=readFileSync("components/administration/administration-ai-booking-notes.tsx","utf8")
test("artist search is bounded, excludes cancelled bookings and uses deterministic paging",()=>{
 assert.match(route,/const params=new URL\(request.url\)\.searchParams/)
 assert.match(route,/const selection=readBookingNoteSearch\(params\)/)
 assert.equal(readBookingNoteSearch(new URLSearchParams({search:'x'.repeat(81)})),null)
 assert.equal(readBookingNoteSearch(new URLSearchParams({page:'0.5'})),null)
 assert.equal(readBookingNoteSearch(new URLSearchParams({page:'1001'})),null)
 assert.deepEqual(readBookingNoteSearch(new URLSearchParams({search:'x'.repeat(80),page:'1000'})),{
  page:1000,term:'x'.repeat(80),
 })
 assert.match(route,/\.neq\("status","cancelled"\)/)
 assert.match(route,/\.order\("artist_name",\{ascending:true\}\)\s*\.order\("id",\{ascending:true\}\)/)
 assert.match(route,/\.slice\(0,pageSize\)/)
})
test("selector exposes localized search and bounded next/previous navigation",()=>{
 assert.match(ui,/const query=search\.trim\(\)/)
 assert.match(ui,/encodeURIComponent\(query\)/)
 assert.match(ui,/void listBookings\(page-1\)/)
 assert.match(ui,/void listBookings\(page\+1\)/)
 assert.match(ui,/setHasMore\(confirmed\.hasMore\)/)
 for(const locale of ["Zoek artiest","Rechercher un artiste","Search artist","Künstler suchen"])assert.ok(ui.includes(locale))
})
