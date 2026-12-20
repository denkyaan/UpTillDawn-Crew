import test from 'node:test'
import assert from 'node:assert/strict'
import {guestlistCounts,guestlistDisplayRows,guestlistEntryObservation,guestlistEntryList,guestlistMatchesQuery,guestlistSnapshot,guestlistTypeLabel} from '../lib/guestlist-entry-observation.ts'

const event='6cc7a796-6437-400c-bd2f-dc7ba9fc40a2'
const entry={id:'2ffaf986-e019-4f75-b76a-55df07cfff0c',event_id:event,name:'Fixture visitor',entry_type:'guest',
 spots_total:2,spots_checked_in:1,notes:null,source:'manual',source_document_name:null,
 last_checked_in_at:'2034-01-01T10:00:00Z',arrival_notified_at:null}

test('the entrance list distinguishes confirmed empty and complete rows from partial observations',()=>{
 assert.deepEqual(guestlistEntryList([],event),[])
 assert.deepEqual(guestlistEntryList([entry,{...entry,id:'36ee9432-55e6-4242-8d15-c4fbec287659',entry_type:'artist',notes:'Fixture'}],event)?.map(row=>row.entry_type),['guest','artist'])
 for(const payload of [null,{},[entry,null],[entry,entry],[entry,{...entry,id:entry.id.toUpperCase()}],
  [{...entry,id:'broken'}],[{...entry,event_id:'different event'}],[{...entry,name:''}],[{...entry,name:undefined}],
  [{...entry,entry_type:'unknown'}],[{...entry,source:null}],[{...entry,notes:[]}],[{...entry,source_document_name:2}],
  [{...entry,last_checked_in_at:0}],[{...entry,arrival_notified_at:undefined}],[{...entry,is_active:false}]])
  assert.equal(guestlistEntryList(payload,event),null)
 assert.deepEqual(guestlistEntryObservation({...entry,is_active:true},event),entry)
})

test('verified entrance counts cannot admit fractional, negative or out-of-range guests',()=>{
 assert.deepEqual(guestlistCounts(0,1),{checked:0,total:1})
 assert.deepEqual(guestlistCounts(100,100),{checked:100,total:100})
 for(const count of [['1',2],[0,'2'],[0,0],[0,101],[1.2,2],[0,1.2],[-1,2],[3,2],[1,undefined]])
  assert.equal(guestlistCounts(...count),null)
 assert.equal(guestlistEntryObservation({...entry,spots_checked_in:3},event),null)
})


test('entrance search finds names and notes without accents and uses each language’s guest type',()=>{
 const artist={...entry,name:'Élodie Noël',notes:'Côté scène',entry_type:'artist'}
 for(const [locale,artistLabel,guestLabel] of [['nl','Artiest','Gast'],['en','Artist','Guest'],['fr','Artiste','Invité'],['de','Künstler','Gast']]){
  assert.equal(guestlistTypeLabel('artist',locale),artistLabel)
  assert.equal(guestlistTypeLabel('guest',locale),guestLabel)
  assert.equal(guestlistMatchesQuery(artist,artistLabel,locale),true)
  assert.equal(guestlistMatchesQuery(entry,artistLabel,locale),false)
  assert.equal(guestlistMatchesQuery(entry,guestLabel,locale),true)
  assert.equal(guestlistMatchesQuery(artist,'elodie noel',locale),true)
  assert.equal(guestlistMatchesQuery(artist,'cote scene',locale),true)
 }
 assert.equal(guestlistMatchesQuery(artist,'  ', 'nl'),true)
 assert.equal(guestlistMatchesQuery(artist,'unknown person','nl'),false)
})

test('entrance order and filters retain only the hidden guest rows with open editors',()=>{
 const rows=[
  {...entry,id:'zg',name:'Zora'},
  {...entry,id:'zc',name:'Zora',spots_checked_in:2,entry_type:'artist'},
  {...entry,id:'ag',name:'Ana',notes:'Côté jardin'},
  {...entry,id:'za',name:'Zora',entry_type:'artist'},
  {...entry,id:'aa',name:'Ana',entry_type:'artist'},
 ]
 const show=(mode,needle='',opened=[])=>guestlistDisplayRows(rows,new Set(opened),mode,needle,'fr')
  .map(({entry:row,matches})=>[row.id,matches])
 assert.deepEqual(show('all'),[['aa',true],['za',true],['ag',true],['zg',true],['zc',true]])
 assert.deepEqual(show('artist','',['zg']),[['aa',true],['za',true],['zg',false],['zc',true]])
 assert.deepEqual(show('guest'),[['ag',true],['zg',true]])
 assert.deepEqual(show('complete'),[['zc',true]])
 assert.deepEqual(show('open','cote jardin',['aa']),[['aa',false],['ag',true]])
 assert.deepEqual(show('open','no match',['new-id','zc']),[['zc',false]])
})

test('a guestlist snapshot replaces a previous observation only when the exact total and event are confirmed',()=>{
 assert.deepEqual(guestlistSnapshot([entry],event,1),[entry])
 assert.deepEqual(guestlistSnapshot([],event,0),[])
 for(const [data,count] of [[[],null],[[],'0'],[[entry],0],[[entry],2],[[entry,entry],2],
  [[{...entry,event_id:'another event'}],1],[null,0]]){
  assert.equal(guestlistSnapshot(data,event,count),null)
 }
})
