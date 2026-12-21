import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8')
test('ticket export is guarded by live administration permissions and uses stored database summary',()=>{
 const route=read('../app/api/administration/ticketing/export/route.ts')
 assert.match(route,/administrationAccess\(request\.signal\)/)
 assert.match(route,/if\(!access\.ok\)/)
 assert.match(route,/upt_ticket_sales_summary/)
 assert.match(route,/financeCsv\(/)
 assert.match(route,/private, no-store/)
 assert.match(route,/X-Content-Type-Options/)
})
test('ticket export fails closed on malformed provider data and caps result size',()=>{
 const route=read('../app/api/administration/ticketing/export/route.ts')
 const validator=read('../lib/administration/ticket-sales-summary.ts')
 assert.match(route,/validateTicketSalesSummary\(data\)/)
 assert.match(validator,/value\.length>10000/)
 assert.match(validator,/uuid\.test\(r\.event_id\)/)
 assert.match(validator,/nonNegativeInteger\(r\.gross_cents\)/)
 assert.match(route,/invalid_report_data/)
})
test('ticket overview provides export only when valid saved sales exist and supports four languages',()=>{
 const ui=read('../components/administration/ticket-sales-overview.tsx')
 assert.match(ui,/\/api\/administration\/ticketing\/export/)
 assert.match(ui,/rows\.length>0&&/)
 assert.match(ui,/result\?\.error===null&&validateTicketSalesSummary\(result\.data\)/)
 assert.ok(ui.indexOf('if(rows===null)return')<ui.indexOf('rows.length>0&&'))
 for(const locale of ['nl','fr','en','de'])assert.match(ui,new RegExp('\\b'+locale+':\\{'))
})

test('per-event ticket exports validate the requested event and restrict rows',()=>{
 const route=read('../app/api/administration/ticketing/export/route.ts')
 assert.match(route,/new URL\(request\.url\)\.searchParams\.get\('event'\)/)
 assert.match(route,/error:'invalid_event'/)
 assert.match(route,/data\.filter\(row=>row\.event_id\.toLowerCase\(\)===eventId\.toLowerCase\(\)\)/)
 assert.match(route,/\.\.\.selected\.map\(row=>/)
})
test('per-event ticket export is linked from localized ticket rows',()=>{
 const ui=read('../components/administration/ticket-sales-overview.tsx')
 assert.match(ui,/export\?event='\+encodeURIComponent\(row\.event_id\)/)
 for(const locale of ['nl','fr','en','de'])assert.match(ui,new RegExp('\\b'+locale+':\\{[^\\n]*eventExport:'))
})
