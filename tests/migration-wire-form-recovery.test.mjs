import test from 'node:test'
import assert from 'node:assert/strict'
import {decode,encode} from '../lib/migration/wire.ts'

test('original booking transport round-trips repeated fields, dates, distinct local files and unset defaults',async()=>{
 const form=new FormData()
 form.append('artist','Fictieve A')
 form.append('artist','Fictieve B')
 form.set('notes','')
 form.set('rider',new File(['Fixture rider'],'rider.txt',{type:'text/plain'}))
 const draft=Object.assign(Object.create(null),{
  confirmation:undefined,retained:false,guests:0,
  localTime:new Date('2026-03-29T20:00:00+02:00'),event:{name:'Fictieve nacht',room:null},
  files:[new Blob(['Venue map'],{type:'text/plain'})],form,
 })
 const files=new FormData()
 const outcome=decode(encode(draft,files),files)
 assert.deepEqual([...files.keys()],['file:0','file:1'])
 assert.equal(outcome.files[0].name,'blob')
 assert.equal(await outcome.files[0].text(),'Venue map')
 assert.equal(outcome.localTime.toISOString(),'2026-03-29T18:00:00.000Z')
 assert.equal(outcome.confirmation,undefined)
 assert.equal(outcome.retained,false)
 assert.equal(outcome.guests,0)
 assert.deepEqual(outcome.event,{name:'Fictieve nacht',room:null})
 assert.ok(outcome.form instanceof FormData)
 assert.deepEqual(outcome.form.getAll('artist'),['Fictieve A','Fictieve B'])
 assert.equal(outcome.form.get('notes'),'')
 const rider=outcome.form.get('rider')
 assert.equal(rider.name,'rider.txt')
 assert.equal(rider.type,'text/plain')
 assert.equal(await rider.text(),'Fixture rider')
})

test('an upload lost on a page retry stays missing until the real file is selected again',async()=>{
 const wire=encode(new File(['Fictieve bon'],'fixture.txt',{type:'text/plain'}),new FormData())
 assert.throws(()=>decode(wire,new FormData()),{message:'Invalid file'})
 const textOnly=new FormData()
 textOnly.append(wire[1],'placeholder shown while selecting')
 assert.throws(()=>decode(wire,textOnly),{message:'Invalid file'})
 const replacement=new FormData()
 replacement.set(wire[1],new File(['Fictieve bon'],'fixture.txt',{type:'text/plain'}))
 assert.equal(await decode(wire,replacement).text(),'Fictieve bon')
})

test('compatibility transport refuses unsupported caller values rather than creating a partial draft',()=>{
 for(const item of [NaN,Infinity,new Map(),new Set()]){
  assert.throws(()=>encode(item,new FormData()),{message:'Unsupported wire value'})
 }
 const files=new FormData()
 for(const [item,message] of [
  [['date','pending date'],'Invalid wire tag'],
  [['form',[['guests',['value',2]]]],'Invalid form field'],
  [['object',[['only one column']]],'Invalid entry'],
  [['value','fixture','extra field'],'Invalid wire'],
 ]){
  assert.throws(()=>decode(item,files),{message})
 }
 assert.equal(decode(encode('Draft remains editable',files),files),'Draft remains editable')
})
