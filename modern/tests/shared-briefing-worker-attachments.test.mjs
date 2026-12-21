import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {registerHooks} from 'node:module'

const fixtureOcr=Symbol.for('upt-worker-briefing-fixture-ocr')
const stub='data:text/javascript,'+encodeURIComponent(
  'export const recognizeLocally=(...args)=>globalThis[Symbol.for("upt-worker-briefing-fixture-ocr")](...args)',
)
const hook=registerHooks({resolve(specifier,context,nextResolve){
 if(specifier==='./administration/local-document-ocr.ts'&&context.parentURL?.endsWith('/lib/briefing-local-import.ts'))return nextResolve(stub,context)
 return nextResolve(specifier,context)
}})
let localImport
try{({importBriefingLocally:localImport}=await import('../../lib/briefing-local-import.ts'))}
finally{hook.deregister()}

const prefix='application/vnd.openxmlformats-officedocument.'
const fileFixture=async name=>await readFile(new URL('./fixtures/'+name,import.meta.url))
const fixtureOnly=()=>{throw Error('Missing local browser fixture')}
for(const [key,value] of [[fixtureOcr,fixtureOnly],['createImageBitmap',fixtureOnly],['document',{createElement:fixtureOnly}]])
 if(!(key in globalThis))Object.defineProperty(globalThis,key,{value,writable:true,configurable:true})

test('Worker briefing preview keeps actual local document and embedded image content',async t=>{
 const cases=[
  ['briefing-with-pixel.xlsx',prefix+'spreadsheetml.sheet','Sound check at 16h.',1],
  ['briefing-six-images.docx',prefix+'wordprocessingml.document','Synthetic test briefing: image order and item limit.',5],
  ['briefing-one-slide.pptx',prefix+'presentationml.presentation','',1],
 ]
 for(const [name,type,title,count] of cases)await t.test(name,async()=>{
  const bytes=await fileFixture(name)
  const uncertainType=new File([bytes],name,{lastModified:6000})
  const result=await localImport(uncertainType,'en')
  assert.deepEqual([result.title,result.instructions,result.images.length],[title,title,count])
  assert.ok(result.images.every(image=>image.size>0&&/^image\//.test(image.type)))
  assert.deepEqual([result.normalizedAttachment.name,result.normalizedAttachment.type,result.normalizedAttachment.lastModified],[name,type,6000])
  assert.deepEqual(Buffer.from(await result.normalizedAttachment.arrayBuffer()),bytes)
 })
})

test('Worker briefing PDFs use the locale, while images convert and release browser resources',async t=>{
 const pdf=new File(['%PDF synthetic contents'],'crew.pdf',{type:'application/pdf'})
 const png=new Blob([Uint8Array.of(137,80,78,71,13,10,26,10)],{type:'image/png'})
 const camera=new File([Uint8Array.of(255,216,255,224,1,2,3,4)],'arrival.jpg',{type:'image/jpeg'})
 const reports=[],draws=[],optional=new AbortController()
 let closed=0,recognition='X\r\nBring badges'
 const image={width:4000,height:2000,close(){closed++}}
 const canvas={width:0,height:0,getContext(){return {drawImage:(...args)=>draws.push(args)}},toBlob(done){done(png)}}
 t.mock.method(globalThis,fixtureOcr,async(source,language,unused1,unused2,limits)=>{
  reports.push([source,language,limits.signal])
  return {text:recognition}
 })
 t.mock.method(globalThis,'createImageBitmap',async supplied=>{assert.equal(supplied,camera);return image})
 t.mock.method(globalThis.document,'createElement',kind=>{assert.equal(kind,'canvas');return canvas})
 for(const [locale,expectedLanguage] of [['nl','nld'],['fr','fra'],['en','eng'],['de','deu']]){
  assert.deepEqual(await localImport(pdf,locale,optional.signal),{title:'crew',instructions:'X\nBring badges',images:[]})
  assert.deepEqual(reports.at(-1),[pdf,expectedLanguage,optional.signal])
 }
 recognition='Crew arrival\nCollect pass'
 assert.deepEqual(await localImport(camera,'nl'),{title:'Crew arrival',instructions:'Crew arrival\nCollect pass',images:[]})
 const [source,language]=reports.at(-1)
 assert.deepEqual([source.name,source.type,language],['arrival.png','image/png','nld'])
 assert.deepEqual(draws,[[image,0,0,2200,1100]])
 assert.deepEqual([closed,canvas.width,canvas.height],[1,0,0])
 recognition=' \r\n '
 await assert.rejects(localImport(pdf,'en'),/No readable briefing text/)
 await assert.rejects(localImport(new File([''],'crew.txt',{type:'text/plain'}),'en'),/20 MB/)
 await assert.rejects(localImport(new File(['notes'],'crew.csv',{type:'text/plain'}),'en',AbortSignal.abort()),{name:'AbortError'})
 await assert.rejects(localImport(new File(['notes'],'crew.pdf',{type:'text/plain'}),'en'),/Invalid text extension/)
 await assert.rejects(localImport(new File(['notes'],'crew.rtf'),'en'),/Unsupported briefing document/)
})

import {registerBriefingOfficeDecisions,registerBriefingCsvPickerDecisions} from '../../tests/helpers/briefing-office-decisions.mjs'
registerBriefingOfficeDecisions(test,localImport)
registerBriefingCsvPickerDecisions(test,localImport)
