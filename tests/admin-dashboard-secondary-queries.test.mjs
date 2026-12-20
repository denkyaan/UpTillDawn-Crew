import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync('app/(app)/admin/page.tsx','utf8')
test('secondary dashboard lookups run concurrently and first-use only needs existence',()=>{
 assert.match(source,/const \[approvedRead,historyRead,breakRead\]=await Promise\.all\(\[/)
 assert.match(source,/s\.from\('events'\)\.select\('id'\)\.limit\(1\)/)
 assert.doesNotMatch(source,/s\.from\('events'\)\.select\('id',\{count:'exact',head:true\}\)/)
 assert.match(source,/if\(historicalEventCheck\?\.error\)failedSourceNames\.push\('historicalEventCheck'\)/)
 assert.match(source,/if\(sessionBreaks\.error\)failedSourceNames\.push\('sessionBreaks'\)/)
})

test('approved check-ins, historical existence and session breaks share one dependent parallel batch',()=>{
 assert.match(source,/const \[approvedRead,historyRead,breakRead\]=await Promise\.all\(\[/)
 assert.match(source,/relevantEventIds\.length\?readOverviewDetail\(async signal=>\(\{\s*data:await readCompleteRowPages\(\(from,to\)=>s\.from\('check_ins'\)/)
 assert.match(source,/activeSessionIds\.length\?readOverviewDetail\(async signal=>\(\{\s*data:await readCompleteRowPages\(\(from,to\)=>s\.from\('break_sessions'\)\s*\.select\('id,work_session_id,started_at,ended_at',\{count:'exact'\}\)\.in\('work_session_id',activeSessionIds\)\s*\.order\('started_at'\)\.order\('id'\)\.range\(from,to\)\.retry\(false\)\.abortSignal\(signal\)/)
 assert.match(source,/primaryOverviewSources=\[events,sessions,pendingIns,pendingOuts,incidents,assignments,shifts,profiles,workplaces,syncIssues,approvedChecks/)
})

test('dependent lookups reject an unavailable result instead of fabricating empty data',()=>{
 assert.match(source,/withRequestDeadline\(3500,load\)\.catch\(\(\)=>\(\{data:null,error:new Error/)
 assert.match(source,/failedOverviewSources>0&&<p role="status" data-admin-overview-partial/)
})
