import test from 'node:test'
import assert from 'node:assert/strict'
import {AUTOMATION_HEALTH_WINDOW_MS,makerAutomationHealth} from '../lib/maker-automation-health.ts'
const now=Date.parse('2026-12-03T20:30:00Z')
const iso=ms=>new Date(ms).toISOString()
test('Maker separates enabled rules from measured recent success',()=>{
 assert.equal(makerAutomationHealth(false,iso(now),now),'disabled')
 assert.equal(makerAutomationHealth(true,null,now),'unchecked')
 assert.equal(makerAutomationHealth(true,undefined,now),'unchecked')
 assert.equal(makerAutomationHealth(true,'invalid',now),'unavailable')
 assert.equal(makerAutomationHealth(true,now,now),'unavailable')
 assert.equal(makerAutomationHealth(true,iso(now+1),now),'unavailable')
 assert.equal(makerAutomationHealth(true,iso(now-AUTOMATION_HEALTH_WINDOW_MS),now),'recent')
 assert.equal(makerAutomationHealth(true,iso(now-AUTOMATION_HEALTH_WINDOW_MS-1),now),'stale')
})
