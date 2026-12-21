import test from 'node:test'
import assert from 'node:assert/strict'
import {importBriefingLocally} from '../lib/briefing-local-import.ts'
import {validateUploadSecurity} from '../lib/upload-security.ts'

function officeText(text,littleEndian){
 const bytes=new Uint8Array(2+text.length*2)
 bytes.set(littleEndian?[0xff,0xfe]:[0xfe,0xff])
 const view=new DataView(bytes.buffer)
 for(let i=0;i<text.length;i++)view.setUint16(2+i*2,text.charCodeAt(i),littleEndian)
 return bytes
}

test('standard Office Unicode exports retain briefing text and produce an uploadable attachment',async()=>{
 const contents='Équipe 🧰\r\nOuverture\t18:30\r\nRemettre le badge à Zoë.'
 for(const [littleEndian,name,type,normalizedType] of [
  [true,'programme.txt','text/plain','text/plain'],
  [false,'programm.csv','application/octet-stream','text/csv'],
 ]){
  const source=new File([officeText(contents,littleEndian)],name,{type,lastModified:1234})
  const result=await importBriefingLocally(source,'fr')
  assert.equal(result.title,'Équipe 🧰')
  assert.equal(result.instructions,contents.replaceAll('\r\n','\n'))
  assert.deepEqual(result.images,[])
  assert.equal(result.normalizedAttachment.name,name)
  assert.equal(result.normalizedAttachment.lastModified,1234)
  assert.equal(result.normalizedAttachment.type,normalizedType)
  assert.equal(await result.normalizedAttachment.text(),contents,'normalization changes encoding, not content')
  assert.equal((await validateUploadSecurity(result.normalizedAttachment)).mime,normalizedType)
 }
})

test('normal UTF-8 keeps the original attachment and broken exports are not partially imported',async()=>{
 const utf8=new File(['Équipe\nOuverture'],'programme.txt',{type:'text/plain'})
 assert.deepEqual(await importBriefingLocally(utf8,'fr'),{title:'Équipe',instructions:'Équipe\nOuverture',images:[]})
 const truncated=officeText('Équipe🧰',true).slice(0,-1)
 const missingBom=officeText('Équipe',true).slice(2)
 for(const bytes of [truncated,missingBom,officeText('Équipe\u0000suite',false)]){
  await assert.rejects(importBriefingLocally(new File([bytes],'programme.txt',{type:'text/plain'}),'fr'))
 }
})

test('briefing instructions and fallback titles never end in half of an emoji',async()=>{
 const title='A'.repeat(119)+'🧰'
 const firstLine='Entrance briefing'
 const lines=firstLine+'\n'+'X'.repeat(24_999-firstLine.length-1)+'🧰 signs'
 const titleDraft=await importBriefingLocally(
  new File(['GO\nCollect passes.'],title+'.txt',{type:'text/plain'}),'en')
 assert.equal(titleDraft.title,'A'.repeat(119))
 assert.equal(titleDraft.instructions,'GO\nCollect passes.')
 const longDraft=await importBriefingLocally(new File([lines],'doors.txt',{type:'text/plain'}),'en')
 assert.equal(longDraft.title,firstLine)
 assert.equal(longDraft.instructions.length,24_999)
 assert.equal(longDraft.instructions,lines.slice(0,24_999))
})

test('normalizing an oversized Unicode export never returns instructions with an unusable attachment',async()=>{
 // A UTF-16 file can fit within the input limit while taking more UTF-8 bytes.
 const characters='界'.repeat(7*1024*1024)
 const source=new File([officeText(characters,true)],'crew.txt',{type:'text/plain'})
 assert.ok(source.size<20*1024*1024)
 await assert.rejects(importBriefingLocally(source,'en'),/Briefing must be 20 MB or smaller/)
})

test('a cancelled local import never reopens a selected briefing file',async()=>{
 const controller=new AbortController()
 const source=new File(['Entrance notes'],'crew.txt',{type:'text/plain'})
 let reads=0
 source.arrayBuffer=async()=>{reads++;return new ArrayBuffer(0)}
 controller.abort()
 await assert.rejects(importBriefingLocally(source,'en',controller.signal),{name:'AbortError'})
 assert.equal(reads,0)
})

import {registerBriefingOfficeDecisions} from './helpers/briefing-office-decisions.mjs'
registerBriefingOfficeDecisions(test,importBriefingLocally)
