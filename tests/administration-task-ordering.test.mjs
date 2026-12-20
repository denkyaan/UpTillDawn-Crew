import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
test('administration tasks have deterministic ordering before limiting rows',()=>{
 const source=readFileSync('app/(app)/portals/administration/modules/[slug]/page.tsx','utf8')
 assert.match(source,/from\("tasks"\)\.select\("id,title,status"\)\.order\("id",\{ascending:false\}\)\.limit\(50\)/)
 assert.match(source,/const taskRequest=.*?\.order\("id",\{ascending:false\}\)\.limit\(50\)\.retry\(false\)\.abortSignal\(signal\)/)
 assert.match(source,/const confirmedTaskRows=readAutomationTasks\(taskRows\)/)
 assert.match(source,/confirmedTaskRows===null\?summaryReadAlert/)
})

test('ticket events keep stable ordering across the complete catalogue and limit only the recent list',()=>{
 const source=readFileSync('app/(app)/portals/administration/modules/[slug]/page.tsx','utf8')
 assert.match(source,/const ticketEvents=slug==="ticketing"\s*\?await withRequestDeadline\(4_500,signal=>readCompleteRowPages\(\(from,to\)=>supabase\.from\("events"\)\.select\("id,name,status,start_at",\{count:"exact"\}\)\s*\.order\("start_at",\{ascending:false,nullsFirst:false\}\)\.order\("id"\)\.range\(from,to\)\.retry\(false\)\.abortSignal\(signal\),\s*event=>event\?\.id,"ticket_event_catalogue_unavailable",signal\)/)
 assert.match(source,/ticketEvents\.slice\(0,50\)\.map/)
})
