import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
const ui=readFileSync("components/administration/administration-ai-booking-notes.tsx","utf8")
test("booking reload does not discard draft before the server confirms a replacement",()=>{
 const load=ui.slice(ui.indexOf('const load=useCallback'),ui.indexOf('useEffect(()=>{if(initialBookingId'))
 assert.match(load,/jsonWithin<BookingRead>\(bookingPath\(targetId\),8000\)/)
 assert.ok(load.indexOf('if(!response.ok||!row)')<load.indexOf('setBooking(row)'))
 assert.match(load,/setConflict\(false\);setUnconfirmed\(false\);setSavedRefreshPending\(false\)/)
 assert.match(ui,/if\(mayLeave\(\)\)void load\(booking\.id\)/)
 assert.match(ui,/if\(unconfirmed\)void load\(booking\.id,\{before:booking\.internal_notes,requested:notes\}\)/)
})
test("AI editor reports sensitive request rejection and permits retrying post-save refresh",()=>{
 assert.match(ui,/if\(response\.status===422\)\{setFeedback\(t\.sensitive\);return\}/)
 assert.match(ui,/setSavedRefreshPending\(true\)/)
 assert.match(ui,/savedRefreshPending&&<button/)
 for(const text of ["Gevoelige gegevens","Les données ou instructions sensibles","Sensitive data or instructions","Sensible Daten oder Anweisungen"])assert.ok(ui.includes(text))
})
