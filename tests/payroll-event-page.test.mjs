import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedPayrollEventPage} from '../lib/administration/payroll-event-page.ts'

const event={id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',name:'Fixture event'}
const confirm=(data,error=null,max=101,count=Array.isArray(data)?data.length:null,offset=0)=>confirmedPayrollEventPage({data,error,count},max,offset)
test('a confirmed payroll page preserves real events and authoritative empty results',()=>{
 assert.deepEqual(confirm([]),[])
 assert.deepEqual(confirm([event]),[event])
 assert.equal(confirmedPayrollEventPage(null,101,0),null)
 assert.equal(confirm([],new Error('read unavailable')),null)
})
test('unconfirmed rows never produce export buttons or a successful empty page',()=>{
 for(const value of [null,undefined,{partial:true},[null],[{...event,id:'wrong'}],[{...event,name:' '}],
   [{...event,name:42}],[event,{...event,id:event.id.toUpperCase()}]])
  assert.equal(confirm(value),null)
 assert.equal(confirm([event],null,0),null)
})

test('payroll count verifies the exact current window and tolerates a confirmed vanished tail',()=>{
 assert.deepEqual(confirm([],null,101,5,100),[])
 assert.equal(confirm([],null,101,1),null)
 assert.equal(confirm([event],null,101,null),null)
 assert.equal(confirm([event],null,101,Infinity),null)
 assert.equal(confirm([],null,101,-1),null)
 assert.deepEqual(confirm([event],null,101,101,100),[event])
})
