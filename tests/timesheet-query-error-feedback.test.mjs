import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../app/(app)/timesheets/page.tsx',import.meta.url),'utf8')
test('timesheets show localized errors rather than falsely claiming no data',()=>{
 for(const locale of ['nl','fr','en','de'])assert.match(source,new RegExp('\\b'+locale+':\\{[^\\n]*loadError:'))
 assert.match(source,/if\(!eventOptions\)return unavailable\(true\)/)
 assert.match(source,/transient\?copy\.loadError:scope\.missing/)
 assert.match(source,/role="alert"/)
})
test('event discovery reads complete ordered catalogues without broadening crew scope',()=>{
 assert.ok(source.includes(".select('id,name',{count:'exact'})\n    .order('start_at',{ascending:false}).order('id').range(from,to)"))
 assert.ok(source.includes(".select('event_id,events(id,name)',{count:'exact'})\n   .eq('user_id',current.id).order('event_id').range(from,to)"))
 assert.ok(source.includes('row.events.id===row.event_id'))
})
