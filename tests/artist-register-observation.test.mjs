import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedArtistRegister} from '../lib/administration/artist-register-observation.ts'

const row={id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',artist_name:'Fixture DJ',status:'enquiry',event_id:null,
 follow_up_at:'2035-09-10T10:00:00Z',performance_at:null}
const read=(data,follow=false,error=null)=>confirmedArtistRegister({data,error},101,follow)
test('a valid DJ register accepts confirmed empty, scheduled and optional performance fields',()=>{
 assert.deepEqual(read([]),[])
 assert.deepEqual(read([row],true),[row])
 assert.deepEqual(read([row]),[row])
 const scheduled={...row,performance_at:'2035-10-10T10:00:00Z',event_id:row.id}
 assert.deepEqual(read([scheduled]),[scheduled])
})
test('unavailable, partial, duplicated, incorrect and invalid-date registers cannot appear empty',()=>{
 assert.equal(confirmedArtistRegister(null,101,false),null)
 for(const value of [null,{partial:true},[null],[row,{...row,id:row.id.toUpperCase()}],
  [{...row,artist_name:9}],[{...row,status:''}],[{...row,event_id:'missing'}],[{...row,performance_at:'bad-date'}]])
  assert.equal(read(value),null)
 assert.equal(read([{...row,follow_up_at:'bad-date'}],true),null)
 assert.equal(read([{...row,status:'confirmed'}],true),null)
 assert.equal(read([row],false,new Error('unavailable')),null)
 assert.equal(confirmedArtistRegister({data:[row],error:null},0,false),null)
})
