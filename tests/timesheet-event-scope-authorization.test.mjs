import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../app/(app)/timesheets/page.tsx',import.meta.url),'utf8')
test('timesheets cannot query event IDs outside the role-scoped event directory',()=>{
 const guard=source.indexOf('if(explicit&&(!requestedId||!eventOptions.some(event=>event.id===requestedId)))return unavailable(false,eventOptions)')
 const query=source.indexOf("s.from('timesheets').select(")
 assert.ok(guard>0&&query>guard)
 assert.match(source,/const eventId=requestedId\?\?eventOptions\[0\]\?\.id/)
 assert.match(source,/if\(error\|\|!Array\.isArray\(rows\)\|\|rows\.some\(row=>row\?\.event_id!==eventId\)\)return unavailable\(true,\[\],eventId\)/)
})
