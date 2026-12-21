import test from 'node:test'
import assert from 'node:assert/strict'
import {salesInstant,salesExportTime,salesExportPeriod} from '../lib/sales/recorded-time.ts'

test('Excel uses Belgian wall time across midnight, while preserving the original instant',()=>{
 for(const [input,wallClock,utc] of [
  ['2026-12-05T23:30:00Z','2026-12-06T00:30:00.000Z','2026-12-05T23:30:00.000Z'],
  ['2026-07-03T22:30:00.123456+00:00','2026-07-04T00:30:00.123Z','2026-07-03T22:30:00.123456Z'],
  ['2026-03-29T00:30:00Z','2026-03-29T01:30:00.000Z','2026-03-29T00:30:00.000Z'],
  ['2026-03-29T01:30:00Z','2026-03-29T03:30:00.000Z','2026-03-29T01:30:00.000Z'],
  ['2026-10-25T02:30:00+02:00','2026-10-25T02:30:00.000Z','2026-10-25T00:30:00.000Z'],
  ['2026-10-25T02:30:00+01:00','2026-10-25T02:30:00.000Z','2026-10-25T01:30:00.000Z'],
 ]){
  assert.deepEqual(salesExportTime(input),{wallClock:new Date(wallClock),utc})
 }
})

test('sale timestamps cannot silently use the browser or server timezone',()=>{
 for(const invalid of [null,'','2026-10-25T02:30:00','2026-10-25','2026-03-22T25:30:00Z','2026-03-22T01:30:00+99:00']){
  assert.equal(salesInstant(invalid),null)
  assert.equal(salesExportTime(invalid),null)
 }
})

test('impossible calendar dates must not move receipts into another accounting day',()=>{
 for(const value of [
  '2026-02-29T12:00:00Z',
  '2026-02-30T12:00:00+01:00',
  '2026-04-31T23:59:59-05:00',
  '1900-02-29T12:00:00Z',
  '2026-00-01T12:00:00Z',
  '2026-01-00T12:00:00Z',
  '2026-13-01T12:00:00Z',
 ]){
  assert.equal(salesInstant(value),null,value)
  assert.equal(salesExportTime(value),null,value)
 }
})

test('valid leap days and offset crossings preserve the receipt timestamp',()=>{
 for(const [input,utc] of [
  ['2024-02-29T23:59:59.999999-01:00','2024-03-01T00:59:59.999Z'],
  ['2000-02-29T00:00:00+14:00','2000-02-28T10:00:00.000Z'],
  ['2026-04-30T23:59:59Z','2026-04-30T23:59:59.000Z'],
  ['2026-12-31T23:59:59-03:30','2027-01-01T03:29:59.000Z'],
 ]) assert.equal(salesInstant(input)?.toISOString(),utc,input)
})

test('The audit column keeps distinct sub-millisecond sales while their spreadsheet wall clock remains identical',()=>{
 const first=salesExportTime('2026-12-31T23:59:59.001001-03:30')
 const next=salesExportTime('2026-12-31T23:59:59.001002-03:30')
 const same=salesExportTime('2027-01-01T04:29:59.001001+01:00')
 assert.equal(first.wallClock.getTime(),next.wallClock.getTime())
 assert.equal(first.utc,'2027-01-01T03:29:59.001001Z')
 assert.equal(next.utc,'2027-01-01T03:29:59.001002Z')
 assert.equal(same.utc,first.utc)
 assert.equal(salesExportTime('2026-12-31T24:00:00Z'),null)
})

test('cashier exports sort event periods by actual time across DST, including same-minute receipts',()=>{
 const start='2026-10-25T02:55:00.000123+02:00'
 const end='2026-10-25T02:05:00.000124+01:00'
 const expected={start:{wallClock:new Date('2026-10-25T02:55:00Z'),utc:'2026-10-25T00:55:00.000123Z'},
  end:{wallClock:new Date('2026-10-25T02:05:00Z'),utc:'2026-10-25T01:05:00.000124Z'}}
 assert.deepEqual(salesExportPeriod(start,end),expected)
 assert.equal(salesExportPeriod(end,start),null)
 const now='2026-04-15T20:30:01.000122Z'
 const next='2026-04-15T22:30:01.000123+02:00'
 assert.deepEqual(salesExportPeriod(now,next),{start:salesExportTime(now),end:salesExportTime(next)})
 assert.equal(salesExportPeriod(next,now),null)
 assert.deepEqual(salesExportPeriod(now,now),{start:salesExportTime(now),end:salesExportTime(now)})
 for(const [a,b] of [[null,now],[now,null],['2026-02-31T12:00:00Z',now],[now,'2026-04-15T22:30:01']])
  assert.equal(salesExportPeriod(a,b),null)
})
