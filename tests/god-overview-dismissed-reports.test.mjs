import test from 'node:test'
import assert from 'node:assert/strict'
import {godOverviewProductionReportQuery,summarizeGodOverviewReports,parseGodOverviewProductionReportRows} from '../lib/god-overview-report-evidence.ts'

const row=(status,maker_action_required=false)=>({status,maker_action_required})
test('closed, auto-closed and dismissed reports never count as work for Maker',()=>{
 const rows=[row('resolved',true),row('auto_resolved',true),row('dismissed',true),row('dismissed'),row('reported'),
  row('needs_maker',true),row('maker_working'),row('failed',true),row('processing')]
 assert.deepEqual(summarizeGodOverviewReports(rows),{checked:9,open:5,needsMaker:2,failed:1})
})
test('only dismissed history is valid and does not create open issues',()=>{
 assert.deepEqual(summarizeGodOverviewReports([row('dismissed',true)]),{checked:1,open:0,needsMaker:0,failed:0})
 assert.deepEqual(summarizeGodOverviewReports([]),{checked:0,open:0,needsMaker:0,failed:0})
 for(const bad of [null,[null],[row('unknown')],[row('dismissed',null)],Array(101).fill(row('dismissed'))]){
  assert.equal(summarizeGodOverviewReports(bad),null)
 }
})
test('the separate read-only Production aggregate uses the same exclusions in both counters',()=>{
 const filters=[...godOverviewProductionReportQuery.matchAll(/status not in \(([^)]+)\)/g)].map(m=>m[1].split(',').map(s=>s.trim().replaceAll("'",'')).sort())
 const exclusions=['auto_resolved','dismissed','resolved']
 assert.deepEqual(filters,[exclusions,exclusions])
 assert.deepEqual(parseGodOverviewProductionReportRows([{checked:1,open:0,needs_maker:0,failed:0}]),{checked:1,open:0,needsMaker:0,failed:0})
})
