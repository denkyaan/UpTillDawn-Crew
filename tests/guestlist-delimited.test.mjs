import test from 'node:test'
import assert from 'node:assert/strict'
import {guestlistEntriesFromMatrix,hasGuestlistHeader,parseGuestlistDelimited} from '../lib/events/guestlist-delimited.ts'
import {parseCsv} from '../lib/administration/ticket-import.ts'

test('guestlist detects comma, semicolon and tab outside quotes in the first nonempty record',()=>{
 assert.deepEqual(parseGuestlistDelimited('\uFEFF\r\n"DJ; One",artist,2,"First, note"\r\n'),[['DJ; One','artist','2','First, note']])
 assert.deepEqual(parseGuestlistDelimited('  \nname\tspots\tnotes\n DJ\t2\t"Quiet; room"\n'),[['name','spots','notes'],[' DJ','2','Quiet; room']])
 assert.deepEqual(parseGuestlistDelimited('name;spots\n "DJ; Duo" ;2\n'),[['name','spots'],['DJ; Duo','2']])
 assert.deepEqual(parseGuestlistDelimited('DJ Test\r\nCrew Test\n'),[['DJ Test'],['Crew Test']])
 assert.deepEqual(parseGuestlistDelimited('\uFEFF\n \n'),[])
})
test('CSV quote errors and guestlist limits reject the entire document',()=>{
 assert.throws(()=>parseGuestlistDelimited('name;spots\nCrew;2\n"Unclosed;1'),/aanhalingstekens/)
 assert.throws(()=>parseGuestlistDelimited('name;spots\n"Crew"x;2'),/aanhalingstekens/)
 assert.throws(()=>parseGuestlistDelimited('name\n'+('Guest\n'.repeat(1001))),/1000 regels/)
 assert.throws(()=>parseGuestlistDelimited(Array(257).fill('col').join(';')),/te veel kolommen/)
 assert.equal(parseGuestlistDelimited('name\n'+('Guest\n'.repeat(1000))).length,1001)
})
test('ticket and invoice CSV retain their strict comma-only defaults',()=>{
 assert.deepEqual(parseCsv('a;b,c\r\n"d,e",f'),[['a;b','c'],['d,e','f']])
 assert.throws(()=>parseCsv(' "bad",sample'),/Unexpected quote/)
 assert.throws(()=>parseCsv('"bad" ,sample'),/Unexpected characters/)
})

test('guestlist positional rows do not turn artist or guest types into headers',()=>{
 for(const first of [
  ['dj mira','artist','2','water','stage'],
  ['jade','gast'],
  ['dj','performer','1','tea'],
 ])assert.equal(hasGuestlistHeader(first),false)
 for(const first of [['naam','type','plaatsen'],['artist','spots','notes'],['guest','drinks'],['name','guest'],['naam','artiest'],['','','name']]){
  assert.equal(hasGuestlistHeader(first),true)
 }
})

test('repeated column values never erase or silently replace a confirmed entry',async()=>{
 const {guestlistCellValues}=await import('../lib/events/guestlist-delimited.ts')
 assert.equal(guestlistCellValues(['naam','naam'],['Eerste','']).name,'Eerste')
 assert.equal(guestlistCellValues(['naam','naam'],['','Tweede']).name,'Tweede')
 assert.equal(guestlistCellValues(['naam','naam'],['Eerste',' Eerste ']).name,'Eerste')
 assert.throws(()=>guestlistCellValues(['naam','naam'],['Eerste','Tweede']),/Dubbele kolom/)
})


test('localized aliases retain positional rows and reject conflicting values for one field',()=>{
 const rows=guestlistEntriesFromMatrix([['Fictief Écho','Artiste','3'],['Fictieve gast','Gast','2'],['Kunst Duo','Künstler','1']])
 assert.deepEqual(rows.map(({name,type,spots})=>[name,type,spots]),[
  ['Fictief Écho','artist','3'],['Fictieve gast','guest','2'],['Kunst Duo','artist','1'],
 ])
 assert.deepEqual(guestlistEntriesFromMatrix([['Nom','Nom complet','Nombre de places','Anzahl der Plätze'],['Pivot','Pivot','','3']]),[
  {name:'Pivot',type:'guest',spots:'3',drinks:'',notes:'',hospitality_notes:''},
 ])
 for(const values of [['Pivot','Anders','1','1'],['Pivot','Pivot','1','2']]){
  assert.throws(()=>guestlistEntriesFromMatrix([['Nom','Nom complet','Nombre de places','Anzahl der Plätze'],values]),/Dubbele kolom/)
 }
})

test('mixed artist and guest lists keep their role but never silently drop a second name on the same row',()=>{
 for(const headers of [['Artiest','Gast','Plaatsen'],['Artist','Guest','Spots'],['Artiste','Invité','Places'],['Künstler','Gast','Plätze']]){
  assert.throws(()=>guestlistEntriesFromMatrix([headers,['DJ Fixture','Guest Fixture','2']]),/niet beide/)
  assert.throws(()=>guestlistEntriesFromMatrix([headers,['Same Name','Same Name','2']]),/niet beide/)
  assert.deepEqual(guestlistEntriesFromMatrix([headers,['DJ Fixture','','2'],['','Guest Fixture','1']]).map(({name,type,spots})=>[name,type,spots]),
   [['DJ Fixture','artist','2'],['Guest Fixture','guest','1']])
 }
})

test('positional details alone are not headings, but true identity headings can follow custom columns',()=>{
 assert.equal(hasGuestlistHeader(['romy fixture','','2','water','notes']),false)
 assert.equal(hasGuestlistHeader(['romy fixture','','2.5','water','notes']),false)
 for(const label of ['nom','artiesten','gaste']){
  assert.equal(hasGuestlistHeader(['registration code','','team',label,'notes']),true)
 }
})
