import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {requiredPreflightChecks} from './required-preflight-checks.mjs'

test('preflight result checks every named required rule, not just the old count',()=>{
 const sql=readFileSync(new URL('../../scripts/production-preflight-readonly.sql',import.meta.url),'utf8')
 const names=[...sql.matchAll(/^\s*SELECT '([a-z0-9_]+)', true,/gmi)].map(m=>m[1])
 assert.ok(names.includes('automation_scheduler_and_timesheet_trigger_are_private'))
 const row=name=>name+'|t|t|PASS'
 const output=names.map(row).join('\n')
 assert.equal(requiredPreflightChecks(sql,'BEGIN\n'+output+'\nROLLBACK').required.length,names.length)
 assert.throws(()=>requiredPreflightChecks(sql,output.replace(row(names.at(-1)),row('unrelated'))),/PREFLIGHT_REQUIRED_NAMES/)
 assert.throws(()=>requiredPreflightChecks(sql,output.replace(row(names.at(-1)),row(names[0]))),/PREFLIGHT_DUPLICATE_RESULTS/)
 assert.throws(()=>requiredPreflightChecks(sql,output.replace(row(names[0]),names[0]+'|t|f|BLOCK RELEASE')),/PREFLIGHT_REQUIRED_FAILED/)
})
