import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedPayrollEventPage} from '../lib/administration/payroll-event-page.ts'

const event={id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',name:'Fixture event'}
const confirm=(data,error=null,max=101)=>confirmedPayrollEventPage({data,error},max)
test('a confirmed payroll page preserves real events and authoritative empty results',()=>{
 assert.deepEqual(confirm([]),[])
 assert.deepEqual(confirm([event]),[event])
 assert.equal(confirmedPayrollEventPage(null,101),null)
 assert.equal(confirm([],new Error('read unavailable')),null)
})
test('unconfirmed rows never produce export buttons or a successful empty page',()=>{
 for(const value of [null,undefined,{partial:true},[null],[{...event,id:'wrong'}],[{...event,name:' '}],
   [{...event,name:42}],[event,{...event,id:event.id.toUpperCase()}]])
  assert.equal(confirm(value),null)
 assert.equal(confirm([event],null,0),null)
})
