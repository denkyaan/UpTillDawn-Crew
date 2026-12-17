import {readFile} from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import {maxAutomationDelayMinutes,parseAutomationDelayMinutes} from '../lib/automation-engine.ts'

test('proposal delay matches the persisted whole-minute range exactly',async()=>{
 const migration=await readFile(new URL('../supabase/migrations/20260929084633_persistent_admin_automation_engine.sql',import.meta.url),'utf8')
 assert.match(migration,new RegExp('delay_minutes>=0 and delay_minutes<='+maxAutomationDelayMinutes+'\\b'))
 for(const [input,expected] of [['0',0],['024',24],['1',1],['43200',43200]])assert.equal(parseAutomationDelayMinutes(input),expected)
 for(const input of ['', ' ', '-1', '+1', '0.5', '1e2', '43201', '999999999999', 'NaN'])assert.equal(parseAutomationDelayMinutes(input),null,input)
})
