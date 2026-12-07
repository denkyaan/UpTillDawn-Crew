import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compareOwnCashCount,ownCashCountAmount} from '../lib/sales/own-cash-count.ts'

test('cash entered by hand keeps exact cents for Belgian and dot decimals',()=>{
 for(const [text,want] of [['0',0],['0,01',1],['12.4',1240],[' 12,39 ',1239],['9999999,99',999999999]])
  assert.equal(ownCashCountAmount(text),want)
 for(const value of ['','-1','1,234','1.200,50','1 234,50','1e3','1,','€5','10000000'])
  assert.equal(ownCashCountAmount(value),null)
})

test('expected cash uses one confirmed own drawer, never infers opening cash or a variance',()=>{
 const compare=(opening,counted,approved=true)=>compareOwnCashCount(1240,opening,counted,approved)
 for(const args of [['','12,40'],['0',''],['0','12,40',false],['0','12,400']])
  assert.equal(compare(...args),null)
 assert.deepEqual(compare('100,00','112.39'),{expectedCents:11240,differenceCents:-1})
 assert.deepEqual(compare('0','12,40'),{expectedCents:1240,differenceCents:0})
 assert.deepEqual(compare('0','0'),{expectedCents:1240,differenceCents:-1240})
 assert.equal(compareOwnCashCount(Number.MAX_SAFE_INTEGER,'0,01','0',true),null)
 assert.equal(compareOwnCashCount(-1,'0','0',true),null)
})
