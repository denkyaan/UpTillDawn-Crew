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

test('Unread refuses a read notification even in the lookahead, and a real read row remains available in All',()=>{
 assert.deepEqual(page([row],1,'unread'),{rows:[row],hasNext:false})
 assert.equal(page([second],1,'unread'),null)
 assert.equal(page([row,second],1,'unread'),null)
 assert.deepEqual(page([second],1,'all'),{rows:[second],hasNext:false})
})

test('invalid inbox dates do not roll into a valid day or supply false full-inbox evidence',()=>{
 for(const date of ['2026-02-31T10:00:00Z','2026-03-08T10:00:00','2026-03-08T10:00:00+34:12']){
  assert.equal(page([{...row,created_at:date}],1,'unread'),null)
  assert.equal(page([{...second,read_at:date}],1,'all'),null)
  assert.equal(sample({read_at:date}),null)
 }
 const instant='2028-02-29T10:00:00.123456+01:00'
 assert.deepEqual(sample({read_at:instant}),{hasRow:true,readAt:instant})
})
