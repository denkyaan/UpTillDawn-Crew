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
