import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
const editor=readFileSync("components/administration/administration-ai-booking-notes.tsx","utf8")
const save=editor.slice(editor.indexOf('async function save()'),editor.indexOf('return <section'))
test("confirmed booking note save reloads only the matching booking and audit history",()=>{
 assert.match(save,/payload\?\.bookingId!==targetId\|\|payload\.saved!==true/)
 assert.match(save,/jsonWithin<BookingRead>\(bookingPath\(targetId\),8000\)/)
 assert.match(save,/verifiedBooking\(payload,targetId\)/)
 assert.match(save,/if\(response\.ok&&row\)\{\s*setBooking\(row\);setNotes\(editableNotes\(row\.internal_notes\)\);setAudit\(auditRows\(payload\)\)/)
})
test("successful write is visible before a stalled read and retry cannot replay the write",()=>{
 const confirmed=save.indexOf('setSavedRefreshPending(true);setFeedback(t.success)')
 const refresh=save.indexOf('jsonWithin<BookingRead>')
 assert.ok(confirmed>=0&&confirmed<refresh)
 assert.equal(save.match(/method:"POST"/g)?.length,1)
 assert.match(save,/if\(!booking\|\|busy\|\|busyRef\.current\|\|conflict\|\|unconfirmed/)
 assert.match(editor,/savedRefreshPending&&<button[^>]*onClick=\{\(\)=>void load\(id\)\}/)
 assert.match(editor,/loadError=savedRefreshPending\?refreshError\[locale\]:t\.error/)
})
