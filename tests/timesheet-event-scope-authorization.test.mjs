import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../app/(app)/timesheets/page.tsx',import.meta.url),'utf8')
test('timesheets cannot query event IDs outside the role-scoped event directory',()=>{
 const guard=source.indexOf('if(explicit&&(!requestedId||!eventOptions.some(event=>event.id===requestedId)))return unavailable(false,eventOptions)')
 const query=source.indexOf("s.from('timesheets').select(")
 assert.ok(guard>0&&query>guard)
 assert.match(source,/const rows=await readCompleteRowPages\(/)
 assert.match(source,/\.eq\('event_id',eventId\)/)
 assert.match(source,/team\?query:query\.eq\('user_id',current\.id\)/)
 assert.match(source,/\.order\('id'\)\.range\(from,to\)/)
 assert.match(source,/const eventId=requestedId\?\?eventOptions\[0\]\?\.id/)
 assert.match(source,/if\(!rows\|\|rows\.some\(row=>row\?\.event_id!==eventId\)\)return unavailable\(true,\[\],eventId\)/)
})
