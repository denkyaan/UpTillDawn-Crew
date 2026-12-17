import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedNotificationInboxPage as page,confirmedNotificationInboxSample as sample} from '../lib/notification-inbox-read.ts'

const timestamp='2026-03-08T10:00:00+00:00'
const row={id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be5',title:'Fixture',kind:'task',link:null,body:null,read_at:null,created_at:timestamp}
const second={...row,id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be6',read_at:timestamp}
test('inbox validates the lookahead row and only reports genuine empty',()=>{
 assert.deepEqual(page([],1),{rows:[],hasNext:false})
 assert.deepEqual(page([row],1),{rows:[row],hasNext:false})
 assert.deepEqual(page([row,second],1),{rows:[row],hasNext:true})
 for(const data of [null,{},[null],[row,null],[row,row],[row,{...row,id:row.id.toUpperCase()}],
  [row,second,null], [{...row,id:'unknown'}], [{...row,title:{}}], [{...row,body:0}], [{...row,kind:null}],
  [{...row,link:42}], [{...row,read_at:'unknown'}], [{...row,created_at:'unknown'}]])assert.equal(page(data,1),null)
})
test('absolute inbox availability distinguishes explicit empty and invalid data',()=>{
 assert.deepEqual(sample(null),{hasRow:false})
 assert.deepEqual(sample({read_at:null}),{hasRow:true,readAt:null})
 assert.deepEqual(sample({read_at:timestamp}),{hasRow:true,readAt:timestamp})
 for(const bad of [{},undefined,[],{read_at:0},{read_at:'unknown'},false])assert.equal(sample(bad),null)
})
