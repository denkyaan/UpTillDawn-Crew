import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFile} from 'node:fs/promises'
import {BriefingZipFixture as Zip} from './helpers/briefing-zip-fixture.mjs'
import {verifiedOcrFileType} from '../lib/administration/cloudmersive-ocr.ts'

const officeFixtures=new URL('../modern/tests/fixtures/',import.meta.url)
const marker='__uptBriefingFixtureRecognize'
const stub='data:text/javascript,'+encodeURIComponent('export const recognizeLocally=(...args)=>globalThis.'+marker+'(...args)')
const hook=registerHooks({resolve(specifier,context,nextResolve){
 if(specifier==='./administration/local-document-ocr.ts'&&context.parentURL?.endsWith('/lib/briefing-local-import.ts'))
  return nextResolve(stub,context)
 return nextResolve(specifier,context)
}})
let importBriefingLocally
try{({importBriefingLocally}=await import('../lib/briefing-local-import.ts'))}
finally{hook.deregister()}

const png=[137,80,78,71,13,10,26,10]
const jpeg=[255,216,255,224,1,2,3,4]
const webp=[82,73,70,70,4,0,0,0,87,69,66,80]
const file=(name,type,signature)=>new File([new Uint8Array(signature)],name,{type})

function browserFixture(t,{width=4400,height=2200,context=true,converted=new Blob([new Uint8Array(png)],{type:'image/png'}),text='Fixture briefing\nVeilige ingang'}={}){
 const calls=[]
 const bitmap={width,height,close:()=>calls.push(['close'])}
 const canvas={width:0,height:0,
  getContext(kind){calls.push(['context',kind]);return context?{drawImage:(...args)=>calls.push(['draw',...args])}:null},
  toBlob(callback,type){calls.push(['encode',type,this.width,this.height]);callback(converted)},
 }
 t.mock.method(globalThis,'createImageBitmap',async value=>{calls.push(['decode',value]);return bitmap})
 t.mock.method(globalThis.document,'createElement',name=>{calls.push(['element',name]);return canvas})
 t.mock.method(globalThis,marker,async (...args)=>{
  calls.push(['recognize',...args])
  const source=args[0],signature=new Uint8Array(await source.slice(0,8).arrayBuffer())
  if(!verifiedOcrFileType(signature,source.type,source.name))throw Error('local_ocr_unsupported_file')
  return {text}
 })
 return {calls,canvas,bitmap}
}

// Node has no canvas or browser decoder; install only the rendering primitives
// needed by the real import implementation and keep OCR local and synthetic.
const unused=()=>{throw Error('Missing local browser fixture')}
for(const [key,value] of [['createImageBitmap',unused],['document',{createElement:unused}],[marker,unused]])if(!(key in globalThis))
 Object.defineProperty(globalThis,key,{value,writable:true,configurable:true})

test('image briefing imports downsize recognized formats and send the PNG to the selected local OCR language',async t=>{
 const cases=[
  ['nl','nld',file('crew.webp','image/webp',webp),'crew.png'],
  ['fr','fra',file('crew.png','image/png',png),'crew.png'],
  ['en','eng',file('crew.jpg','image/jpeg',jpeg),'crew.png'],
  ['de','deu',file('crew.jpeg','image/jpeg',jpeg),'crew.png'],
 ]
 for(const [locale,language,original,encodedName] of cases){
  await t.test(locale,async sub=>{
   const {calls,bitmap,canvas}=browserFixture(sub)
   assert.deepEqual(await importBriefingLocally(original,locale),{title:'Fixture briefing',instructions:'Fixture briefing\nVeilige ingang',images:[]})
   assert.deepEqual(calls[0],['decode',original])
   assert.deepEqual(calls.find(c=>c[0]==='draw'),['draw',bitmap,0,0,2200,1100])
   assert.deepEqual(calls.find(c=>c[0]==='encode'),['encode','image/png',2200,1100])
   assert.equal(calls.filter(c=>c[0]==='close').length,1)
   const [,source,selected,,,limits]=calls.find(c=>c[0]==='recognize')
   assert.equal(source.type,'image/png')
   assert.equal(source.name,encodedName)
   assert.notEqual(source,original)
   assert.equal(selected,language)
   assert.deepEqual(limits,{maxBytes:20*1024*1024,signal:undefined})
   assert.deepEqual([canvas.width,canvas.height],[0,0])
  })
 }
})

test('oversized decodes and missing canvas or output release resources without running OCR',async t=>{
 const original=file('crew.webp','image/webp',webp)
 for(const [label,opts,error] of [
  ['too many decoded pixels',{width:9000,height:9000},/Image dimensions too large/],
  ['missing 2D context',{context:false},/Canvas unavailable/],
  ['failed image encoding',{converted:null},/conversion too large/],
 ]){
  await t.test(label,async sub=>{
   const {calls,canvas}=browserFixture(sub,opts)
   await assert.rejects(importBriefingLocally(original,'en'),error)
   assert.equal(calls.filter(c=>c[0]==='close').length,1)
   assert.equal(calls.some(c=>c[0]==='recognize'),false)
   assert.deepEqual([canvas.width,canvas.height],[0,0])
  })
 }
})

test('invalid file signatures stop before decode while a PDF goes straight to the local reader',async t=>{
 const {calls}=browserFixture(t)
 await assert.rejects(importBriefingLocally(file('crew.gif','image/png',png),'nl'),/Invalid image signature/)
 await assert.rejects(importBriefingLocally(file('png','image/png',png),'nl'),/Invalid image signature/)
 assert.deepEqual(calls,[])
 const pdf=new File(['%PDF-fixture'],'crew.pdf',{type:'application/pdf'})
 assert.equal((await importBriefingLocally(pdf,'de')).title,'Fixture briefing')
 assert.equal(calls.length,1)
 assert.equal(calls[0][0],'recognize')
 assert.equal(calls[0][1],pdf)
 assert.equal(calls[0][2],'deu')
})

test('a mobile file picker may omit MIME metadata but may not bypass format verification',async t=>{
 const {calls}=browserFixture(t)
 const source=file('crew.PNG','',png)
 const result=await importBriefingLocally(source,'nl')
 assert.equal(result.title,'Fixture briefing')
 assert.equal(result.normalizedAttachment.type,'image/png')
 assert.equal(result.normalizedAttachment.name,source.name)
 assert.equal(result.normalizedAttachment.lastModified,source.lastModified)
 assert.deepEqual(new Uint8Array(await result.normalizedAttachment.arrayBuffer()),new Uint8Array(png))
 assert.equal(calls.find(c=>c[0]==='decode')[1].type,'image/png')
 assert.equal((await importBriefingLocally(file('crew.webp','application/octet-stream',webp),'de')).title,'Fixture briefing')
 assert.equal((await importBriefingLocally(new File(['A local briefing'],'crew.txt'),'en')).title,'A local briefing')
 const previous=calls.length
 await assert.rejects(importBriefingLocally(file('crew.png','',jpeg),'en'),/Invalid image signature/)
 await assert.rejects(importBriefingLocally(file('crew.exe','',png),'en'),/Unsupported briefing document/)
 await assert.rejects(importBriefingLocally(file('crew.png','image/jpeg',png),'en'),/Invalid image signature/)
 assert.equal(calls.length,previous)
})

test('a late bitmap after timeout is closed without reaching canvas or OCR',async t=>{
 const {calls,bitmap}=browserFixture(t)
 const schedule=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>schedule(fn,ms===15_000?20:ms,...args))
 let finish
 const decoding=new Promise(resolve=>{finish=resolve})
 t.mock.method(globalThis,'createImageBitmap',()=>decoding)
 await assert.rejects(importBriefingLocally(file('crew.jpg','image/jpeg',jpeg),'en'),{name:'TimeoutError'})
 finish(bitmap)
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(calls,[['close']])
})

test('an encoding timeout clears the canvas and releases the bitmap once',async t=>{
 const {calls,canvas}=browserFixture(t)
 const schedule=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>schedule(fn,ms===15_000?20:ms,...args))
 let finish
 canvas.toBlob=callback=>{finish=callback}
 await assert.rejects(importBriefingLocally(file('crew.jpg','image/jpeg',jpeg),'en'),{name:'TimeoutError'})
 assert.equal(typeof finish,'function')
 assert.deepEqual([canvas.width,canvas.height],[0,0])
 finish(new Blob([new Uint8Array(png)],{type:'image/png'}))
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(calls.filter(c=>c[0]==='close').length,1)
 assert.equal(calls.some(c=>c[0]==='recognize'),false)
})

test('a stalled local briefing file read releases the import without returning late draft data',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 for(const [name,type] of [
  ['crew.txt','text/plain'],
  ['crew.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
 ]){
  const source=new File(['Crew briefing'],name,{type})
  const started=Promise.withResolvers(),pending=Promise.withResolvers()
  source.arrayBuffer=()=>{started.resolve();return pending.promise}
  let failure
  const result=importBriefingLocally(source,'en').catch(error=>{failure=error})
  try{
   await started.promise
   t.mock.timers.tick(15_000)
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(failure?.name,'TimeoutError',name)
  }finally{
   pending.resolve(new TextEncoder().encode('Late briefing draft').buffer)
   await result
  }
 }
})

test('a late image header cannot start image decoding or OCR after a cancelled briefing import',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const {calls}=browserFixture(t)
 const held=Promise.withResolvers(),entered=Promise.withResolvers()
 const source=file('crew.png','image/png',png)
 source.slice=(start,end)=>{
  assert.deepEqual([start,end],[0,12])
  return {arrayBuffer(){entered.resolve();return held.promise}}
 }
 const read=importBriefingLocally(source,'nl')
 const expired=assert.rejects(read,{name:'TimeoutError'})
 try{
  await entered.promise
  t.mock.timers.tick(15_000)
  await expired
  assert.deepEqual(calls,[])
 }finally{
  held.resolve(new Uint8Array(png).buffer)
  await read.catch(()=>{})
 }
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(calls,[])
 const retry=file('crew.png','image/png',png)
 assert.equal((await importBriefingLocally(retry,'nl')).title,'Fixture briefing')
 assert.deepEqual(calls.filter(([kind])=>kind==='decode'),[['decode',retry]])
})

test('cancelling an image import releases a late decoder result without starting OCR',async t=>{
 const {calls,bitmap}=browserFixture(t)
 const started=Promise.withResolvers(),pending=Promise.withResolvers()
 t.mock.method(globalThis,'createImageBitmap',()=>{started.resolve();return pending.promise})
 const controller=new AbortController()
 const run=importBriefingLocally(file('crew.jpg','image/jpeg',jpeg),'en',controller.signal)
 await started.promise
 controller.abort()
 await assert.rejects(run,{name:'AbortError'})
 pending.resolve(bitmap)
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(calls,[['close']])
})

test('Office files locally preserve exact extracted briefing text and up to five embedded images',async()=>{
 const prefix='application/vnd.openxmlformats-officedocument.'
 const fixtures=new URL('../modern/tests/fixtures/',import.meta.url)
 for(const [name,type,title,count] of [
  ['briefing-with-pixel.xlsx',prefix+'spreadsheetml.sheet','Sound check at 16h.',1],
  ['briefing-six-images.docx',prefix+'wordprocessingml.document','Synthetic test briefing: image order and item limit.',5],
  ['briefing-one-slide.pptx',prefix+'presentationml.presentation','',1],
 ]){
  const bytes=await readFile(new URL(name,fixtures))
  const original=new File([bytes],name,{type:'application/octet-stream',lastModified:46000})
  const result=await importBriefingLocally(original,'en')
  assert.equal(result.title,title)
  assert.equal(result.instructions,title)
  assert.equal(result.images.length,count)
  assert.ok(result.images.every(image=>image.size>0))
  assert.equal(result.normalizedAttachment.type,type)
  assert.equal(result.normalizedAttachment.lastModified,46000)
  assert.deepEqual(Buffer.from(await result.normalizedAttachment.arrayBuffer()),bytes)
 }
 const onlySpaces=new File(['  \n  '],'blank.txt',{type:'text/plain'})
 await assert.rejects(importBriefingLocally(onlySpaces,'nl'),/No readable briefing text found/)
})

test('styled empty spreadsheet cells never consume the next instruction in a local briefing import',async()=>{
 const bytes=await readFile(new URL("briefing-styled-cells.xlsx",officeFixtures))
 const input=new File([bytes],'crew-planning.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
 const result=await importBriefingLocally(input,'en')
 assert.equal(result.title,'Opening checklist | Collect crew passes')
 assert.equal(result.instructions,'Opening checklist | Collect crew passes\nBring the radio | 12')
 assert.deepEqual(result.images,[])
})

test('Original local briefing draft handles mobile text attachments, blank pages, fallback titles and long instructions',async t=>{
 const {calls}=browserFixture(t)
 for(const [name,type,content,want] of [
  ['night-shift.txt','text/plain','  A  \r\n  Call before doors open ',{title:'night shift',instructions:'A  \n  Call before doors open'}],
  ['.txt','','Go\rText', {title:'Crewbriefing',instructions:'Go\nText'}],
  ['day-plan.CSV','application/octet-stream','\ufeffAgenda\r\nFood;Drinks',{title:'Agenda',instructions:'Agenda\nFood;Drinks'}],
  ['setup_day.txt','text/plain','A'.repeat(121)+'\nSecond line',{title:'setup day',instructions:'A'.repeat(121)+'\nSecond line'}],
  ['boundary.txt','text/plain','Z'.repeat(120)+'\n'+'F'.repeat(25000),{title:'Z'.repeat(120),instructions:'Z'.repeat(120)+'\n'+'F'.repeat(24879)}],
 ]){
  const original=new File([content],name,{type,lastModified:1234})
  const result=await importBriefingLocally(original,'en')
  assert.deepEqual({title:result.title,instructions:result.instructions,images:result.images},{...want,images:[]})
  if(type==='application/octet-stream'||!type){
   assert.equal(result.normalizedAttachment.type,name.endsWith('.CSV')?'text/csv':'text/plain')
   assert.equal(result.normalizedAttachment.lastModified,1234)
   assert.deepEqual(await result.normalizedAttachment.arrayBuffer(),await original.arrayBuffer())
  }else assert.equal(result.normalizedAttachment,undefined)
 }
 for(const [original,error] of [
  [new File([' \r\n \u007f '],'blank.txt',{type:'text/plain'}),/No readable briefing text/],
  [new File([],'empty.txt',{type:'text/plain'}),/20 MB or smaller/],
  [new File(['ordinary text'],'notes.doc',{type:'text/plain'}),/Invalid text extension/],
  [new File(['A\u0000B'],'truncated-note.txt',{type:'text/plain'}),/Invalid text file/],
 ]){
  await assert.rejects(importBriefingLocally(original,'en'),error)
 }
 assert.deepEqual(calls,[],'no text import needs camera, canvas or OCR')
})

test('Original local image preview rejects a zero-dimension decoder and accepts native image sizes without unnecessary enlargement',async t=>{
 for(const [name,opts] of [
  ['zero width',{width:0,height:480}],['zero height',{width:512,height:0}],
  ['portrait',{width:660,height:880}],['landscape',{width:1024,height:650}],
 ]){
  await t.test(name,async sub=>{
   const {calls,canvas,bitmap}=browserFixture(sub,opts)
   const image=file('opening-plan.webp','image/webp',webp)
   if(opts.width===0||opts.height===0){
    await assert.rejects(importBriefingLocally(image,'fr'),/Image dimensions too large/)
    assert.equal(calls.some(([type])=>type==='element'||type==='recognize'),false)
   }else{
    const preview=await importBriefingLocally(image,'fr')
    assert.equal(preview.title,'Fixture briefing')
    assert.deepEqual(calls.find(([kind])=>kind==='draw'),['draw',bitmap,0,0,opts.width,opts.height])
   }
   assert.equal(calls.filter(([kind])=>kind==='close').length,1)
   assert.deepEqual([canvas.width,canvas.height],[0,0])
  })
 }
})

test('Original local OCR receives the language for a PDF and never returns a late draft after the import window is closed',async t=>{
 browserFixture(t)
 for(const [locale,expected] of [['nl','nld'],['de','deu']]){
  const pdf=new File(['%PDF-fixture'],'crew-note.pdf',{type:'application/pdf'})
  const view=new AbortController(),started=Promise.withResolvers(),pending=Promise.withResolvers()
  t.mock.method(globalThis,marker,async (...args)=>{started.resolve(args);return pending.promise})
  const active=importBriefingLocally(pdf,locale,view.signal)
  const rejected=assert.rejects(active,{name:'AbortError'})
  const args=await started.promise
  assert.equal(args[0],pdf)
  assert.equal(args[1],expected)
  assert.equal(args[4].signal,view.signal)
  view.abort()
  pending.resolve({text:'Late material that must not become a draft'})
  await rejected
 }
})

test('Original local spreadsheet briefing keeps rich text, cached calculations and tab order in both ordinary storage formats',async t=>{
 const {calls}=browserFixture(t)
 for(const compression of ['DEFLATE','STORE']){
  const bytes=await readFile(new URL('briefing-roster-'+compression.toLowerCase()+'.xlsx',officeFixtures))
  const name='crew_avondplanning.xlsx'
  const result=await importBriefingLocally(new File([bytes],name,{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'nl')
  assert.deepEqual(result,{
   title:'Draai & controleer 🎧 | Voor 18 uur',
   instructions:'Draai & controleer 🎧 | Voor 18 uur\nCrew tellen | 10 | 0\nÔ entrée | Répéter',
   images:[],
  })
 }
 assert.deepEqual(calls,[],'normal workbook import stays offline and needs no camera or OCR')
})


test('Word briefing drafts preserve intentional line breaks and tabs inside a paragraph',async()=>{
 const archive=new Zip()
 archive.file('word/document.xml',`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
 <w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="1800"/></w:tabs></w:pPr><w:r><w:t>Opening checklist</w:t><w:br/><w:t>Collect the radio</w:t><w:cr/><w:t>Gate</w:t><w:tab/><w:t>East</w:t></w:r></w:p>
 <w:p><w:r><w:t>Check &amp; confirm exits</w:t></w:r></w:p>
 </w:body></w:document>`)
 const bytes=await archive.generateAsync({type:'uint8array',compression:'DEFLATE'})
 const input=new File([bytes],'opening-briefing.docx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'})
 assert.deepEqual(await importBriefingLocally(input,'en'),{
  title:'Opening checklist',instructions:'Opening checklist\nCollect the radio\nGate\tEast\nCheck & confirm exits',images:[],
 })
})

test('Office briefing previews decode XML once, preserving literal entity examples in crew instructions',async()=>{
 const office='application/vnd.openxmlformats-officedocument.'
 const expected=['Départ & retour','Literal &amp; and &lt; in the instructions','Literal &#233; and a genuine é','Speaker’s note: "OK" 🎧']
 const encoded=['Départ &amp; retour','Literal &#38;amp; and &#x26;lt; in the instructions',
  'Literal &amp;#233; and a genuine &#233;','Speaker&#8217;s note: &quot;OK&quot; &#x1F3A7;']
 for(const [name,type,path,body,instructions] of [
  ['walkthrough.docx',office+'wordprocessingml.document','word/document.xml',
   '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+
   encoded.map(line=>'<w:p><w:r><w:t>'+line+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>',expected],
  ['walkthrough.pptx',office+'presentationml.presentation','ppt/slides/slide1.xml',
   '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'+
   encoded.map(line=>'<a:p><a:r><a:t>'+line+'</a:t></a:r></a:p>').join('')+'</p:sld>',expected],
  ['walkthrough.xlsx',office+'spreadsheetml.sheet','xl/worksheets/sheet1.xml',
   '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+
   encoded.map((line,i)=>'<row r="'+(i+1)+'"><c r="A'+(i+1)+'" t="inlineStr"><is><t>'+line+'</t></is></c></row>').join('')+
   '</sheetData></worksheet>',expected],
 ]){
  const archive=new Zip()
  archive.file(path,body)
  for(const compression of ['STORE','DEFLATE']){
   const bytes=await archive.generateAsync({type:'uint8array',compression})
   const result=await importBriefingLocally(new File([bytes],name,{type}),'fr')
   assert.deepEqual(result,{title:expected[0],instructions:instructions.join('\n'),images:[]},name+' '+compression)
  }
 }
})

test('PowerPoint briefing drafts preserve intentional soft breaks in slide text and presenter notes',async()=>{
 const type='application/vnd.openxmlformats-officedocument.presentationml.presentation'
 const namespace='xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
 for(const [path,root] of [['slides/slide1.xml','sld'],['notesSlides/notesSlide1.xml','notes']]){
  for(const softBreak of ['<a:br/>','<a:br />','<a:br></a:br>','<a:br><a:rPr lang="fr-BE"/></a:br>']){
   const archive=new Zip()
   archive.file('ppt/'+path,`<p:${root} xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ${namespace}>
   <p:sp><p:txBody><a:p><a:r><a:t>Ouverture</a:t></a:r>${softBreak}<a:r><a:t>Préparer les radios</a:t></a:r></a:p>
   <a:p><a:r><a:t>Confirmer la liste</a:t></a:r></a:p></p:txBody></p:sp></p:${root}>`)
   const bytes=await archive.generateAsync({type:'uint8array',compression:'DEFLATE'})
   const file=new File([bytes],'consignes.pptx',{type})
   assert.deepEqual(await importBriefingLocally(file,'fr'),{
    title:'Ouverture',instructions:'Ouverture\nPréparer les radios\nConfirmer la liste',images:[],
   },path+' '+softBreak)
  }
 }
})

test('offline Office briefings read equivalent Word and PowerPoint namespace spellings',async t=>{
 const office='application/vnd.openxmlformats-officedocument.'
 const word='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
 const drawing='http://schemas.openxmlformats.org/drawingml/2006/main'
 for(const [name,path,mime,contents] of [
  ['word-alias','word/document.xml','wordprocessingml.document',
   `<crew:document xmlns:crew="${word}"><crew:body><crew:p><crew:r><crew:t>Opening checklist</crew:t><crew:br/><crew:t>Radio ready</crew:t><crew:tab/><crew:t>Door</crew:t></crew:r></crew:p><crew:p><crew:r><crew:t>Confirm staff</crew:t></crew:r></crew:p></crew:body></crew:document>`],
  ['word-default','word/document.xml','wordprocessingml.document',
   `<document xmlns="${word}"><body><p><r><t>Opening checklist</t><br/><t>Radio ready</t><tab/><t>Door</t></r></p><p><r><t>Confirm staff</t></r></p></body></document>`],
  ['slide-alias','ppt/slides/slide1.xml','presentationml.presentation',
   `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:drawing="${drawing}"><drawing:p><drawing:r><drawing:t>Opening checklist</drawing:t></drawing:r><drawing:br/><drawing:r><drawing:t>Radio ready</drawing:t></drawing:r></drawing:p><drawing:p><drawing:r><drawing:t>Confirm staff</drawing:t></drawing:r></drawing:p></p:sld>`],
 ])for(const compression of ['STORE','DEFLATE'])await t.test(name+' '+compression,async()=>{
  const archive=new Zip()
  archive.file(path,contents)
  const bytes=await archive.generateAsync({type:'uint8array',compression})
  const file=new File([bytes],name+(path.startsWith('word')?'.docx':'.pptx'),{type:office+mime})
  const line=path.startsWith('word')?'Radio ready\tDoor':'Radio ready'
  assert.deepEqual(await importBriefingLocally(file,'en'),{
   title:'Opening checklist',instructions:'Opening checklist\n'+line+'\nConfirm staff',images:[],
  })
 })
})

test('offline Office briefings read Strict Open XML Word, PowerPoint and Excel text',async t=>{
 const office='application/vnd.openxmlformats-officedocument.'
 const word='http://purl.oclc.org/ooxml/wordprocessingml/main'
 const drawing='http://purl.oclc.org/ooxml/drawingml/main'
 for(const [name,path,mime,contents] of [
  ['word-alias','word/document.xml','wordprocessingml.document',
   `<crew:document xmlns:crew="${word}"><crew:body><crew:p><crew:r><crew:t>Opening checklist</crew:t><crew:br/><crew:t>Radio ready</crew:t><crew:tab/><crew:t>Door</crew:t></crew:r></crew:p><crew:p><crew:r><crew:t>Confirm staff</crew:t></crew:r></crew:p></crew:body></crew:document>`],
  ['word-default','word/document.xml','wordprocessingml.document',
   `<document xmlns="${word}"><body><p><r><t>Opening checklist</t><br/><t>Radio ready</t><tab/><t>Door</t></r></p><p><r><t>Confirm staff</t></r></p></body></document>`],
  ['slide-alias','ppt/slides/slide1.xml','presentationml.presentation',
   `<p:sld xmlns:p="http://purl.oclc.org/ooxml/presentationml/main" xmlns:drawing="${drawing}"><drawing:p><drawing:r><drawing:t>Opening checklist</drawing:t></drawing:r><drawing:br/><drawing:r><drawing:t>Radio ready</drawing:t></drawing:r></drawing:p><drawing:p><drawing:r><drawing:t>Confirm staff</drawing:t></drawing:r></drawing:p></p:sld>`],
  ['sheet-alias','xl/worksheets/sheet1.xml','spreadsheetml.sheet',
   '<x:worksheet xmlns:x="http://purl.oclc.org/ooxml/spreadsheetml/main"><x:sheetData><x:row><x:c t="inlineStr"><x:is><x:t>Opening checklist</x:t></x:is></x:c></x:row><x:row><x:c t="inlineStr"><x:is><x:t>Confirm staff</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>'],
 ])for(const compression of ['STORE','DEFLATE'])await t.test(name+' '+compression,async()=>{
  const archive=new Zip()
  archive.file(path,contents)
  const bytes=await archive.generateAsync({type:'uint8array',compression})
  const file=new File([bytes],name+(path.startsWith('word')?'.docx':path.startsWith('xl')?'.xlsx':'.pptx'),{type:office+mime})
  const line=path.startsWith('word')?'Radio ready\tDoor':'Radio ready'
  assert.deepEqual(await importBriefingLocally(file,'en'),{
   title:'Opening checklist',instructions:path.startsWith('xl')?'Opening checklist\nConfirm staff':'Opening checklist\n'+line+'\nConfirm staff',images:[],
  })
 })
})

test('PowerPoint briefing headings come from the slides before presenter notes',async()=>{
 const archive=new Zip()
 const drawing='http://schemas.openxmlformats.org/drawingml/2006/main'
 const presentation='http://schemas.openxmlformats.org/presentationml/2006/main'
 for(const [path,root,line] of [
  ['notesSlides/notesSlide10.xml','notes','Check last gate with the lead'],
  ['slides/slide10.xml','sld','Close crew gate'],
  ['notesSlides/notesSlide2.xml','notes','Speaker reminder: radio check'],
  ['slides/slide2.xml','sld','Open crew gate'],
 ]){
  archive.file('ppt/'+path,`<p:${root} xmlns:p="${presentation}" xmlns:a="${drawing}"><p:sp><a:p><a:r><a:t>${line}</a:t></a:r></a:p></p:sp></p:${root}>`)
 }
 const bytes=await archive.generateAsync({type:'uint8array',compression:'DEFLATE'})
 const draft=await importBriefingLocally(new File([bytes],'gates.pptx',{type:'application/vnd.openxmlformats-officedocument.presentationml.presentation'}),'en')
 assert.deepEqual(draft,{
  title:'Open crew gate',
  instructions:'Open crew gate\nClose crew gate\nSpeaker reminder: radio check\nCheck last gate with the lead',
  images:[],
 })
})

test('XLSX briefing keeps display names without pronunciation notes in shared or inline cells',async()=>{
 const type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 for(const [prefix,namespace,compression] of [
  ['', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main','STORE'],
  ['m:', 'http://purl.oclc.org/ooxml/spreadsheetml/main','DEFLATE'],
 ]){
  const archive=new Zip()
  const declaration=prefix?'xmlns:m':'xmlns'
  const E=(tag,text,attrs='')=>`<${prefix}${tag}${attrs?' '+attrs:''}>${text}</${prefix}${tag}>`
  const annotated=E('t','受付・入口')+E('rPh',E('t','うけつけ・いりぐち'),'sb="0" eb="5"')
  archive.file('xl/sharedStrings.xml',E('sst',E('si',annotated),declaration+'="'+namespace+'"'))
  const desk=E('r',E('t','案内'))+E('rPh',E('t','あんない'),'sb="0" eb="2"')+E('r',E('t','確認'))
  const row=E('row',E('c',E('v','0'),'t="s"')+E('c',E('is',desk),'t="inlineStr"'))
  archive.file('xl/worksheets/sheet1.xml',E('worksheet',E('sheetData',row),declaration+'="'+namespace+'"'))
  const bytes=await archive.generateAsync({type:'uint8array',compression})
  assert.deepEqual(await importBriefingLocally(new File([bytes],'opening.xlsx',{type}),'fr'),{
   title:'受付・入口 | 案内確認',
   instructions:'受付・入口 | 案内確認',
   images:[],
  })
 }
})

test('embedded notes never exhaust the bounded PowerPoint scan before primary slides',async()=>{
 const archive=new Zip()
 for(let n=100;n>=1;n--){
  archive.file('ppt/notesSlides/notesSlide'+n+'.xml','<a:p><a:r><a:t>Reminder '+n+'</a:t></a:r></a:p>')
 }
 archive.file('ppt/slides/slide24.xml','<a:p><a:r><a:t>Confirmed shift plan</a:t></a:r></a:p>')
 const bytes=await archive.generateAsync({type:'uint8array',compression:'STORE'})
 const result=await importBriefingLocally(new File([bytes],'shift.pptx',{
  type:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
 }),'nl')
 const lines=result.instructions.split('\n')
 assert.equal(result.title,'Confirmed shift plan')
 assert.equal(lines.length,100)
 assert.equal(lines[1],'Reminder 1')
 assert.equal(lines.at(-1),'Reminder 99')
})

test('PowerPoint briefing uses the presentation’s actual slide order, not the original numbered slide parts',async()=>{
 const type='application/vnd.openxmlformats-officedocument.presentationml.presentation'
 for(const [main,links,compression] of [
  ['http://schemas.openxmlformats.org/presentationml/2006/main','http://schemas.openxmlformats.org/officeDocument/2006/relationships','STORE'],
  ['http://purl.oclc.org/ooxml/presentationml/main','http://purl.oclc.org/ooxml/officeDocument/relationships','DEFLATE'],
 ]){
  const archive=new Zip()
  archive.file('ppt/presentation.xml','<?xml version="1.0"?>'+
   '<m:presentation xmlns:m="'+main+'" xmlns:wire="'+links+'"><m:sldIdLst>'+
   '<m:sldId id="258" wire:id="rId3"/><m:sldId id="256" wire:id="rId1"/><m:sldId id="259" wire:id="rId4"/></m:sldIdLst></m:presentation>')
  archive.file('ppt/_rels/presentation.xml.rels','<p:Relationships xmlns:p="http://schemas.openxmlformats.org/package/2006/relationships">'+
   '<p:Relationship Id="rId1" Type="'+links+'/slide" Target="slides/slide1.xml"/>'+
   '<p:Relationship Id="rId3" Type="'+links+'/slide" Target="/ppt/slides/slide4.xml"/>'+
   '<p:Relationship Id="rId4" Type="'+links+'/slide" Target="./slides/slide7.xml"/></p:Relationships>')
  for(const [path,text] of [['slides/slide1.xml','Second gate lead'],['slides/slide4.xml','First: briefing opening'],
   ['slides/slide7.xml','Third: count radios'],['slides/slide9.xml','Unused draft slide'],
   ['notesSlides/notesSlide1.xml','Presenter reminder']])
   archive.file('ppt/'+path,'<a:p><a:r><a:t>'+text+'</a:t></a:r></a:p>')
  const bytes=await archive.generateAsync({type:'uint8array',compression})
  assert.deepEqual(await importBriefingLocally(new File([bytes],'reordered.pptx',{type}),'en'),{
   title:'First: briefing opening',
   instructions:'First: briefing opening\nSecond gate lead\nThird: count radios\nPresenter reminder',
   images:[],
  })
 }
})

test('declared PowerPoint order uses the existing 100-part scan limit before notes',async()=>{
 const archive=new Zip()
 const main='http://schemas.openxmlformats.org/presentationml/2006/main'
 const links='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
 const slides=Array.from({length:101},(_,index)=>101-index)
 archive.file('ppt/presentation.xml','<presentation xmlns="'+main+'"><sldIdLst>'+
  slides.map(n=>'<sldId id="'+(n+255)+'" xmlns:rel="'+links+'" rel:id="rId'+n+'"/>').join('')+'</sldIdLst></presentation>')
 archive.file('ppt/_rels/presentation.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
  slides.map(n=>'<Relationship Id="rId'+n+'" Type="'+links+'/slide" Target="slides/slide'+n+'.xml"/>').join('')+'</Relationships>')
 for(const n of slides)archive.file('ppt/slides/slide'+n+'.xml','<a:p><a:t>Instruction '+n+'</a:t></a:p>')
 archive.file('ppt/notesSlides/notesSlide1.xml','<a:p><a:t>Notes after slides</a:t></a:p>')
 const bytes=await archive.generateAsync({type:'uint8array',compression:'STORE'})
 const result=await importBriefingLocally(new File([bytes],'bounded.pptx',{
  type:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
 }),'nl')
 const lines=result.instructions.split('\n')
 assert.equal(result.title,'Instruction 101')
 assert.equal(lines.length,100)
 assert.equal(lines.at(-1),'Instruction 2')
 assert.ok(!result.instructions.includes('Notes after slides'))
})

test('incomplete declared presentation order does not silently substitute a different slide',async()=>{
 const archive=new Zip()
 const main='http://schemas.openxmlformats.org/presentationml/2006/main'
 const links='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
 archive.file('ppt/presentation.xml','<presentation xmlns="'+main+'" xmlns:r="'+links+'"><sldIdLst><sldId id="256" r:id="rId1"/></sldIdLst></presentation>')
 archive.file('ppt/_rels/presentation.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
  '<Relationship Id="rId1" Type="'+links+'/slide" Target="slides/slide2.xml"/></Relationships>')
 archive.file('ppt/slides/slide1.xml','<a:p><a:t>Wrong leftover slide</a:t></a:p>')
 const bytes=await archive.generateAsync({type:'uint8array',compression:'STORE'})
 await assert.rejects(importBriefingLocally(new File([bytes],'incomplete.pptx',{
  type:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
 }),'nl'),/Presentation slide is unavailable/)
})

test('declared PowerPoint slide parts can have descriptive export filenames',async()=>{
 const archive=new Zip()
 const main='http://schemas.openxmlformats.org/presentationml/2006/main'
 const links='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
 const draw='http://schemas.openxmlformats.org/drawingml/2006/main'
 archive.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
  '<Override PartName="/ppt/slides/crew-opening.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'+
  '<Override PartName="/ppt/slides/radio_channel.2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>')
 archive.file('ppt/presentation.xml','<p:presentation xmlns:p="'+main+'" xmlns:r="'+links+'"><!-- opening order -->'+
  '<p:sldIdLst><p:sldId id="256" r:id="crew-opening"></p:sldId><p:sldId id="257" r:id="radios"/></p:sldIdLst></p:presentation>')
 archive.file('ppt/_rels/presentation.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
  '<Relationship Id="radios" Type="'+links+'/slide" Target="/ppt/slides/radio_channel.2.xml"/>'+
  '<Relationship Id="theme" Type="'+links+'/theme" Target="theme/theme1.xml"/>'+
  '<Relationship Id="crew-opening" Type="'+links+'/slide" TargetMode="Internal" Target="slides/crew-opening.xml"/></Relationships>')
 for(const [name,value] of [['radio_channel.2','Channel 2'],['crew-opening','Open crew gate'],['undeclared-copy','Do not import']]){
  archive.file('ppt/slides/'+name+'.xml','<p:sld xmlns:p="'+main+'" xmlns:d="'+draw+'">'+
   '<p:cSld><p:spTree><p:sp><p:txBody><d:p><d:r><d:t>'+value+'</d:t></d:r></d:p>'+
   '</p:txBody></p:sp></p:spTree></p:cSld></p:sld>')
 }
 const bytes=await archive.generateAsync({type:'uint8array',compression:'DEFLATE'})
 assert.deepEqual(await importBriefingLocally(new File([bytes],'crew-export.pptx',{
  type:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
 }),'nl'),{title:'Open crew gate',instructions:'Open crew gate\nChannel 2',images:[]})
})

test('incomplete or empty PowerPoint metadata never promotes a leftover slide to the briefing',async(t)=>{
 const main='http://schemas.openxmlformats.org/presentationml/2006/main'
 const links='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
 const base='<presentation xmlns="'+main+'" xmlns:r="'+links+'">'
 const relationship='<Relationship Id="opening" Type="'+links+'/slide" Target="slides/slide2.xml"/>'
 for(const [name,slides,list,error] of [
  ['no relationship file','<sldIdLst><sldId id="256" r:id="opening"/></sldIdLst>',null,/Incomplete presentation metadata/],
  ['no presentation file',null,relationship,/Incomplete presentation metadata/],
  ['empty deck','<sldIdLst/>',relationship,/No slides declared in presentation/],
  ['lost slide reference','<sldIdLst><sldId id="256"/></sldIdLst>',relationship,/Invalid presentation slide reference/],
  ['only unrelated relationships','<sldIdLst><sldId id="256" r:id="opening"/></sldIdLst>',
   '<Relationship Id="theme" Type="'+links+'/theme" Target="theme/theme1.xml"/>',/Presentation slide is unavailable/],
  ['unexpectedly wrong relationship type','<sldIdLst><sldId id="256" r:id="opening"/></sldIdLst>',
   relationship.replace('/slide"', '/slideLayout"'),/Invalid presentation slide relationship/],
  ['duplicate slide choice','<sldIdLst><sldId id="256" r:id="opening"/><sldId id="257" r:id="opening"/></sldIdLst>',
   relationship,/Presentation slide is unavailable/],
 ]){
  await t.test(name,async()=>{
   const archive=new Zip()
   if(slides!==null)archive.file('ppt/presentation.xml',base+slides+'</presentation>')
   if(list!==null)archive.file('ppt/_rels/presentation.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+list+'</Relationships>')
   archive.file('ppt/slides/slide2.xml','<a:p><a:t>Unconfirmed opening</a:t></a:p>')
   const bytes=await archive.generateAsync({type:'uint8array',compression:'STORE'})
   await assert.rejects(importBriefingLocally(new File([bytes],'needs-resave.pptx',{
    type:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
   }),'nl'),error)
  })
 }
})

test('Office briefing suggestions skip editorial comments and keep literal CDATA in visible text',async t=>{
 const word='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
 const drawing='http://schemas.openxmlformats.org/drawingml/2006/main'
 for(const [extension,part,xml,mime] of [
  ['docx','word/document.xml',`<word:document xmlns:word="${word}"><word:body><!-- <w:p><w:t>Old route</w:t></w:p> --><word:p><word:r><word:t>Gate <![CDATA[A & B <route>]]></word:t></word:r></word:p><word:p><!-- <w:t>Old meeting point</w:t> --><word:r><word:t>Meet at stage</word:t></word:r></word:p></word:body></word:document>`,'wordprocessingml.document'],
  ['pptx','ppt/slides/slide1.xml',`<deck xmlns:slide="${drawing}"><!-- <a:p><a:t>Old route</a:t></a:p> --><slide:p><slide:r><slide:t>Gate <![CDATA[A & B <route>]]></slide:t></slide:r></slide:p><slide:p><!-- <a:t>Old meeting point</a:t> --><slide:r><slide:t>Meet at stage</slide:t></slide:r></slide:p></deck>`,'presentationml.presentation'],
 ])await t.test(extension,async()=>{
  const archive=new Zip().file(part,xml)
  const data=await archive.generateAsync({type:'uint8array'})
  const result=await importBriefingLocally(new File([data],'operations.'+extension,{type:'application/vnd.openxmlformats-officedocument.'+mime}),'en')
  assert.equal(result.title,'Gate A & B <route>')
  assert.equal(result.instructions,'Gate A & B <route>\nMeet at stage')
 })
})

test('offline XLSX briefing uses actual workbook tab order and skips chart-only or undeclared parts',async t=>{
 const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 for(const [namespace,office,compression] of [
  ['http://schemas.openxmlformats.org/spreadsheetml/2006/main','http://schemas.openxmlformats.org/officeDocument/2006/relationships','STORE'],
  ['http://purl.oclc.org/ooxml/spreadsheetml/main','http://purl.oclc.org/ooxml/officeDocument/relationships','DEFLATE'],
 ])await t.test(compression,async()=>{
  const archive=new Zip()
  archive.file('xl/workbook.xml','<book:workbook xmlns:book="'+namespace+'" xmlns:wire="'+office+'"><book:sheets>'+
   '<book:sheet name="Charts" sheetId="2" wire:id="chart"/><book:sheet name="First shift" sheetId="5" wire:id="opening"/>'+
   '<book:sheet name="Second shift" sheetId="1" wire:id="second"/></book:sheets></book:workbook>')
  archive.file('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
   '<Relationship Id="second" Type="'+office+'/worksheet" Target="worksheets/sheet1.xml"/>'+
   '<Relationship Id="opening" Type="'+office+'/worksheet" TargetMode="Internal" Target="/xl/worksheets/crew-opening.xml"/>'+
   '<Relationship Id="chart" Type="'+office+'/chartsheet" Target="chartsheets/sheet2.xml"/>'+
   '<Relationship Id="settings" Type="'+office+'/styles" Target="styles.xml"/></Relationships>')
  archive.file('xl/sharedStrings.xml','<sst xmlns="'+namespace+'"><si><t>Opening crew briefing</t></si></sst>')
  const sheet=value=>'<worksheet xmlns="'+namespace+'"><sheetData><row>'+value+'</row></sheetData></worksheet>'
  archive.file('xl/worksheets/crew-opening.xml',sheet('<c t="s"><v>0</v></c>'))
  archive.file('xl/worksheets/sheet1.xml',sheet('<c t="inlineStr"><is><t>Verify radios second</t></is></c>'))
  archive.file('xl/worksheets/sheet4.xml',sheet('<c t="inlineStr"><is><t>Undeclared reserve copy</t></is></c>'))
  archive.file('xl/chartsheets/sheet2.xml','<chartsheet xmlns="'+namespace+'"/>')
  const bytes=await archive.generateAsync({type:'uint8array',compression})
  assert.deepEqual(await importBriefingLocally(new File([bytes],'crew-workbook.xlsx',{type:mime}),'en'),{
   title:'Opening crew briefing',instructions:'Opening crew briefing\nVerify radios second',images:[],
  })
 })
})

test('incomplete XLSX workbook order cannot silently import an undeclared worksheet as a title',async()=>{
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
 const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
 const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 for(const mode of ['missing metadata','missing worksheet','chart only']){
  const archive=new Zip()
  archive.file('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="'+office+'"><sheets><sheet name="Opening" sheetId="3" r:id="primary"/></sheets></workbook>')
  if(mode!=='missing metadata')archive.file('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
   '<Relationship Id="primary" Type="'+office+(mode==='chart only'?'/chartsheet" Target="chartsheets/sheet3.xml':'/worksheet" Target="worksheets/sheet3.xml')+'"/></Relationships>')
  archive.file('xl/worksheets/sheet1.xml','<worksheet><sheetData><row><c t="inlineStr"><is><t>Undeclared draft</t></is></c></row></sheetData></worksheet>')
  const bytes=await archive.generateAsync({type:'uint8array',compression:'STORE'})
  const result=importBriefingLocally(new File([bytes],'crew-workbook.xlsx',{type:mime}),'en')
  await assert.rejects(result,mode==='missing metadata'?/Incomplete workbook metadata/:mode==='chart only'?/No worksheets declared/:/Workbook worksheet is unavailable/)
 }
})

test('XLSX declared order still respects the 100 XML part budget including shared text',async()=>{
 const archive=new Zip()
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
 const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
 const ids=Array.from({length:101},(_,index)=>101-index)
 archive.file('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="'+office+'"><sheets>'+
  ids.map(n=>'<sheet name="Day '+n+'" sheetId="'+n+'" r:id="rId'+n+'"/>').join('')+'</sheets></workbook>')
 archive.file('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
  ids.map(n=>'<Relationship Id="rId'+n+'" Type="'+office+'/worksheet" Target="worksheets/sheet'+n+'.xml"/>').join('')+'</Relationships>')
 archive.file('xl/sharedStrings.xml','<sst><si><t>Opening crew briefing</t></si></sst>')
 for(const n of ids)archive.file('xl/worksheets/sheet'+n+'.xml','<worksheet><sheetData><row>'+
  (n===101?'<c t="s"><v>0</v></c>':'<c t="inlineStr"><is><t>Instruction '+n+'</t></is></c>')+'</row></sheetData></worksheet>')
 const bytes=await archive.generateAsync({type:'uint8array',compression:'STORE'})
 const result=await importBriefingLocally(new File([bytes],'bounded.xlsx',{
  type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 }),'nl')
 const lines=result.instructions.split('\n')
 assert.equal(result.title,'Opening crew briefing')
 assert.equal(lines.length,99)
 assert.equal(lines.at(-1),'Instruction 3')
})

test('Office briefing XML accepts standard BOM-marked Unicode parts without replacing accents or emoji',async t=>{
 const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
 const pkg='http://schemas.openxmlformats.org/package/2006/relationships'
 const word='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
 const slides='http://schemas.openxmlformats.org/presentationml/2006/main'
 const drawing='http://schemas.openxmlformats.org/drawingml/2006/main'
 const sheet='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
 function encoded(xml,little){
  const payload=Buffer.from('<?xml version="1.0" encoding="UTF-16"?>'+xml,'utf16le')
  return little?Buffer.concat([Buffer.from([0xff,0xfe]),payload]):
   Buffer.concat([Buffer.from([0xfe,0xff]),payload.swap16()])
 }
 const wordPart='<w:document xmlns:w="'+word+'"><w:body><w:p><w:r><w:t>Équipe 🧰</w:t></w:r></w:p><w:p><w:r><w:t>Entrée 19:00</w:t></w:r></w:p></w:body></w:document>'
 const wordType='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
 const cases=[
  ['briefing.docx',wordType,[['word/document.xml',encoded(wordPart,true)]]],
  ['slides.pptx','application/vnd.openxmlformats-officedocument.presentationml.presentation',[
   ['ppt/presentation.xml',encoded('<presentation xmlns="'+slides+'" xmlns:r="'+office+'"><sldIdLst><sldId id="256" r:id="main"/></sldIdLst></presentation>',false)],
   ['ppt/_rels/presentation.xml.rels','<Relationships xmlns="'+pkg+'"><Relationship Id="main" Type="'+office+'/slide" Target="slides/opening.xml"/></Relationships>'],
   ['ppt/slides/opening.xml',encoded('<p:sld xmlns:p="'+slides+'" xmlns:a="'+drawing+'"><a:p><a:r><a:t>Équipe 🧰</a:t></a:r></a:p><a:p><a:r><a:t>Entrée 19:00</a:t></a:r></a:p></p:sld>',true)],
  ]],
  ['roster.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',[
   ['xl/workbook.xml','<workbook xmlns="'+sheet+'" xmlns:r="'+office+'"><sheets><sheet name="Crew" sheetId="1" r:id="main"/></sheets></workbook>'],
   ['xl/_rels/workbook.xml.rels',encoded('<Relationships xmlns="'+pkg+'"><Relationship Id="main" Type="'+office+'/worksheet" Target="worksheets/crew.xml"/></Relationships>',false)],
   ['xl/sharedStrings.xml',encoded('<sst xmlns="'+sheet+'"><si><t>Équipe 🧰</t></si></sst>',false)],
   ['xl/worksheets/crew.xml','<worksheet xmlns="'+sheet+'"><sheetData><row><c t="s"><v>0</v></c></row><row><c t="inlineStr"><is><t>Entrée 19:00</t></is></c></row></sheetData></worksheet>'],
  ]],
 ]
 const file=async(name,type,parts)=>{
  const archive=new Zip()
  for(const [path,value] of parts)archive.file(path,value)
  return new File([await archive.generateAsync({type:'uint8array',compression:'DEFLATE'})],name,{type})
 }
 for(const [name,type,parts] of cases)await t.test(name,async()=>{
  const result=await importBriefingLocally(await file(name,type,parts),'fr')
  assert.deepEqual(result,{title:'Équipe 🧰',instructions:'Équipe 🧰\nEntrée 19:00',images:[]})
 })
 await t.test('a truncated Unicode part is not partially imported',async()=>{
  const unsafe=encoded(wordPart,true).subarray(0,-1)
  await assert.rejects(importBriefingLocally(await file('briefing.docx',wordType,[['word/document.xml',unsafe]]),'fr'))
 })
})

test('Excel checklist booleans remain readable without turning adjacent numerical counts into booleans',async()=>{
 const bytes=await readFile(new URL("briefing-checklist-booleans.xlsx",officeFixtures))
 const workbook=new File([bytes],'crew-checklist.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
 for(const [locale,yes,no] of [
  ['nl','WAAR','ONWAAR'],['fr','VRAI','FAUX'],['en','TRUE','FALSE'],['de','WAHR','FALSCH'],
 ]){
  assert.deepEqual(await importBriefingLocally(workbook,locale),{
   title:'Crew sign-in checklist',
   instructions:['Crew sign-in checklist','Radio checked | '+yes+' | 1','Water stocked | '+no+' | 0','Lights tested | '+yes+' | 1'].join('\n'),
   images:[],
  },locale)
 }
})

import {registerBriefingCsvPickerDecisions} from './helpers/briefing-office-decisions.mjs'
registerBriefingCsvPickerDecisions(test,importBriefingLocally)


test('both text and Office briefing previews declare when operational instructions would be clipped',async()=>{
 const title='Entrance opening briefing'
 const near=title+'\n'+'X'.repeat(25000-title.length-2)
 const archive=new Zip()
 archive.file('word/document.xml','<w:document><w:p><w:t>'+title+'</w:t></w:p><w:p><w:t>'+'X'.repeat(25001)+' tail</w:t></w:p></w:document>')
 const docx=new File([await archive.generateAsync({type:'uint8array'})],'fixtures.docx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'})
 for(const [input,clipped] of [
  [new File([' '+near+'Y '],'instructions.txt',{type:'text/plain'}),undefined],
  [new File([near+'🧰','Last gate check'],'instructions.txt',{type:'text/plain'}),true],
  [docx,true],
 ]){
  const imported=await importBriefingLocally(input,'en')
  assert.equal(imported.title,title)
  assert.equal(imported.sourceTextClipped,clipped)
  assert.ok(imported.instructions.length<=25000)
  assert.ok(!/[\uD800-\uDBFF]$/u.test(imported.instructions))
  assert.equal(await input.arrayBuffer().then(data=>data.byteLength),input.size)
 }
})

test('mislabelled mobile photo exports fail with the standard format error before decoder or OCR',async t=>{
 const {calls}=browserFixture(t)
 for(const [locale,declared,bytes] of [
  ['nl','image/webp',jpeg],
  ['fr','',png],
  ['en','application/octet-stream',[82,73,70,70,4,0,0,0,255,216,255,224]],
  ['de','image/webp',[82,73,70,70,4,0,0,0]],
 ]){
  await assert.rejects(importBriefingLocally(file('crew.webp',declared,bytes),locale),{message:'Invalid image signature'})
 }
 assert.deepEqual(calls,[])
})

test('compressed Office briefings keep good media after an unreadable optional photo',async()=>{
 const type='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
 const archive=new Zip().file('word/document.xml','<w:document><w:p><w:r><w:t>Collect radios at the entrance</w:t></w:r></w:p></w:document>')
  .file('word/media/photo1.webp',Buffer.from(jpeg))
  .file('word/media/photo2.webp',Buffer.from(webp))
  .file('word/media/photo3.png',Buffer.from(png))
 const bytes=await archive.generateAsync({type:'uint8array',compression:'DEFLATE'})
 const draft=await importBriefingLocally(new File([bytes],'arrival.docx',{type}),'en')
 assert.equal(draft.instructions,'Collect radios at the entrance')
 assert.deepEqual(draft.images.map(image=>[image.name,image.type]),[['photo2.webp','image/webp'],['photo3.png','image/png']])
 assert.deepEqual(new Uint8Array(await draft.images[0].arrayBuffer()),new Uint8Array(webp))
})
