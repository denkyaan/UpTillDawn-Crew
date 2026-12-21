import assert from 'node:assert/strict'
import test from 'node:test'
import {shiftResponseWindow} from '../lib/crew/shift-response-window.ts'

const shift={status:'scheduled',scheduledStart:'2034-01-02T18:00:00Z',scheduledEnd:'2034-01-02T20:00:00Z'}
test('shift confirmation includes its exact end but decline and new replacements stop at its start',()=>{
 for(const [now,canConfirm,canChange] of [
  ['2034-01-02T18:59:59.999999+01:00',true,true],
  ['2034-01-02T19:00:00+01:00',true,false],
  ['2034-01-02T19:00:00.000001+01:00',true,false],
  ['2034-01-02T21:00:00+01:00',true,false],
  ['2034-01-02T21:00:00.000001+01:00',false,false],
  ['2034-02-30T19:00:00+01:00',false,false],
 ])assert.deepEqual(shiftResponseWindow(shift,now),{canConfirm,canChange},now)
 for(const patch of [{status:'cancelled'},{scheduledStart:shift.scheduledEnd},{scheduledEnd:'infinity'}]){
  assert.deepEqual(shiftResponseWindow({...shift,...patch},'2034-01-02T17:00:00Z'),{canConfirm:false,canChange:false})
 }
})
