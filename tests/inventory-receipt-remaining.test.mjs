import {test} from 'node:test'
import assert from 'node:assert/strict'
import {countInventoryReceiptUnits,inventoryReceiptRemaining} from '../lib/administration/inventory-receipt-remaining.ts'

test('the individual receipt respects independent quantities already booked on each line',()=>{
 const rows=[{line_id:'a',quantity:1},{line_id:'a',quantity:'2'},{line_id:'b',quantity:2}]
 const totals=countInventoryReceiptUnits(rows,['a','b','c'])
 assert.deepEqual(totals,new Map([['a',3],['b',2]]))
 assert.deepEqual(inventoryReceiptRemaining('8',totals.get('a')),{state:'available',max:5})
 assert.deepEqual(inventoryReceiptRemaining(2,totals.get('b')),{state:'complete'})
 assert.deepEqual(inventoryReceiptRemaining(0.5,totals.get('c')??0),{state:'fractional'})
 assert.deepEqual(countInventoryReceiptUnits([],['a']),new Map())
})
test('unverified ledger entries and impossible current quantities do not open a receipt form',()=>{
 assert.equal(countInventoryReceiptUnits([{line_id:'other',quantity:2}],['a']),null)
 for(const quantity of [null,'','  ',[],NaN,Infinity,-1,0,0.5,100001])assert.equal(countInventoryReceiptUnits([{line_id:'a',quantity}],['a']),null)
 for(const purchased of [undefined,0,-1,'',[],Infinity,Number.MAX_SAFE_INTEGER+1])assert.deepEqual(inventoryReceiptRemaining(purchased,0),{state:'unavailable'})
 for(const received of [NaN,-1,0.5,6])assert.deepEqual(inventoryReceiptRemaining(5,received),{state:'unavailable'})
})
test('only whole remaining stock units and the RPC quantity limit are offered',()=>{
 assert.deepEqual(inventoryReceiptRemaining(7.5,5),{state:'available',max:2})
 assert.deepEqual(inventoryReceiptRemaining(7.5,7),{state:'fractional'})
 assert.deepEqual(inventoryReceiptRemaining(280000,80000),{state:'available',max:100000})
})
