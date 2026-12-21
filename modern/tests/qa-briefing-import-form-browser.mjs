import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {readFile} from 'node:fs/promises'
import {deflateRawSync} from 'node:zlib'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

function makeZip(files){
 const local=[],central=[]
 let offset=0
 for(const [name,source] of files){
  const filename=Buffer.from(name)
  const uncompressed=Buffer.from(source)
  const compressed=deflateRawSync(uncompressed)
  const header=Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50,0)
  header.writeUInt16LE(20,4)
  header.writeUInt16LE(8,8)
  header.writeUInt32LE(compressed.length,18)
  header.writeUInt32LE(uncompressed.length,22)
  header.writeUInt16LE(filename.length,26)
  local.push(header,filename,compressed)
  const entry=Buffer.alloc(46)
  entry.writeUInt32LE(0x02014b50,0)
  entry.writeUInt16LE(20,4)
  entry.writeUInt16LE(20,6)
  entry.writeUInt16LE(8,10)
  entry.writeUInt32LE(compressed.length,20)
  entry.writeUInt32LE(uncompressed.length,24)
  entry.writeUInt16LE(filename.length,28)
  entry.writeUInt32LE(offset,42)
  central.push(entry,filename)
  offset+=header.length+filename.length+compressed.length
 }
 const directory=Buffer.concat(central)
 const end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50,0)
 end.writeUInt16LE(files.length,8)
 end.writeUInt16LE(files.length,10)
 end.writeUInt32LE(directory.length,12)
 end.writeUInt32LE(offset,16)
 return Buffer.concat([...local,directory,end])
}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRysAAAAASUVORK5CYII=','base64')
const docx={name:'images.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 buffer:makeZip([['word/document.xml','<w:p><w:r><w:t>Office title</w:t></w:r></w:p>'],
  ...Array.from({length:5},(_,i)=>['word/media/embedded-'+i+'.png',png])])}
const wordBlankRuns={name:'crew-blank-runs.docx',mimeType:'application/octet-stream',
 buffer:makeZip([['word/document.xml','<w:document><w:p/><w:p><w:t/><w:t>Instructions for the crew</w:t></w:p><w:p><w:r><w:t>Bring </w:t><w:t/><w:t>the radio.</w:t><w:br/><w:t>Gate</w:t><w:tab/><w:t>East</w:t></w:r></w:p></w:document>']])}
const imageOnly={name:'slides.pptx',mimeType:'application/octet-stream',
 buffer:await readFile(new URL('./fixtures/briefing-one-slide.pptx',import.meta.url))}
const imageOnlyCopy={
 nl:'Afbeeldingen toegevoegd als bijlage. Er is geen tekst geïmporteerd.',
 fr:'Images ajoutées en pièces jointes. Aucun texte n’a été importé.',
 en:'Images attached. No text was imported.',
 de:'Bilder hinzugefügt. Es wurde kein Text importiert.',
}
const spreadsheet={name:'crew-planning.xlsx',mimeType:'application/octet-stream',
 buffer:await readFile(new URL('./fixtures/briefing-styled-cells.xlsx',import.meta.url))}
const checklistSpreadsheet={name:'crew-checklist.xlsx',mimeType:'application/octet-stream',
 buffer:await readFile(new URL('./fixtures/briefing-checklist-booleans.xlsx',import.meta.url))}
const checklistBooleanCopy={nl:['WAAR','ONWAAR'],fr:['VRAI','FAUX'],en:['TRUE','FALSE'],de:['WAHR','FALSCH']}
const checklistSpreadsheetOnly=process.env.QA_CHECKLIST_BOOLEAN_ONLY==='1'
const sharedSpreadsheet={name:'crew-shared-text.xlsx',mimeType:'application/octet-stream',
 buffer:makeZip([
  ['xl/sharedStrings.xml','<x:sst xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:si/><x:si><x:t>Opening steps</x:t></x:si><x:si><x:t>Unlock staff entrance</x:t></x:si><x:si><x:t>Pick up the radios</x:t></x:si></x:sst>'],
  ['xl/worksheets/sheet1.xml','<s:worksheet xmlns:s="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><s:sheetData><s:row r="1"/><s:row r="2"><s:c r="A2" t="s"><s:v>0</s:v></s:c><s:c r="B2" t="s"><s:v>1</s:v></s:c><s:c r="C2" t="s"><s:v>2</s:v></s:c></s:row><s:row r="3"><s:c r="A3" t="s"><s:v>3</s:v></s:c></s:row></s:sheetData></s:worksheet>'],
 ])}
const incompleteSpreadsheetOnly=process.env.QA_INCOMPLETE_WORKSHEET_ONLY==='1'
const incompleteSpreadsheet={name:'crew-missing-text.xlsx',mimeType:'application/octet-stream',
 buffer:makeZip([['xl/worksheets/sheet1.xml','<worksheet><sheetData><row><c t="inlineStr"><is><t>Opening steps</t></is></c><c t="s"><v>0</v></c></row></sheetData></worksheet>']])}
const incompleteCopy={
 nl:'In het Excel-bestand ontbreekt tekst waarnaar een cel verwijst.',
 fr:'Dans le fichier Excel, il manque du texte référencé par une cellule.',
 en:'The Excel file is missing text referenced by a cell.',
 de:'In der Excel-Datei fehlt Text, auf den eine Zelle verweist.',
}
const manual={name:'manual.png',mimeType:'image/png',buffer:png}
const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39599',bundleUrl=origin+'/bundle.js'
const copy={
 nl:['Dit bestand opnieuw lezen','Tekst te lang','Importbijlagen losmaken (tekst behouden)','Te veel bijlagen'],
 fr:['Relire ce fichier','Texte trop long','Retirer les pièces jointes importées (garder le texte)','Trop de pièces jointes'],
 en:['Read this file again','Text too long','Remove imported attachments (keep text)','Too many attachments'],
 de:['Diese Datei erneut lesen','Text zu lang','Importierte Anhänge entfernen (Text behalten)','Zu viele Anhänge'],
}
const timeouts={nl:"Het lezen duurt te lang",fr:"La lecture prend trop de temps",en:"Reading is taking too long",de:"Das Lesen dauert zu lange"}
const cancelCopy={nl:'Import annuleren',fr:'Annuler l’importation',en:'Cancel import',de:'Import abbrechen'}
const preserveCopy={
 nl:'Je wijzigingen zijn behouden.',
 fr:'Vos modifications ont été conservées.',
 en:'Your edits were kept.',
 de:'Deine Änderungen wurden beibehalten.',
}
const templateCopy={nl:'Gebruik crewbriefing-sjabloon',fr:'Utiliser le modèle de briefing',en:'Use crew briefing template',de:'Crewbriefing-Vorlage verwenden'}
const fieldLabels={
 nl:['Briefingbestand','Titel','Instructies'],
 fr:['Fichier du briefing','Titre','Instructions'],
 en:['Briefing file','Title','Instructions'],
 de:['Briefingdatei','Titel','Anweisungen'],
}
const plan=browserEvidencePlan({root,fixture:'briefing-import-form',tracked:['components/crew/briefing-media-input.tsx','components/crew/briefing-analysis-fields.tsx','lib/briefing-local-import.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {BriefingAnalysisFields} from './components/crew/briefing-analysis-fields'
 import {BriefingMediaInput} from './components/crew/briefing-media-input'
 const locale=new URL(location.href).searchParams.get('locale')
 document.cookie='uptilldawn-language='+locale
 window.submitted=[]
 createRoot(document.querySelector('main')).render(<form onSubmit={event=>{
  event.preventDefault()
  const data=new FormData(event.currentTarget)
  window.submittedMime=data.get('briefing_document')?.type
  window.submitted.push([data.get('body'),data.get('briefing_document')?.name,data.getAll('photos').filter(f=>f.size>0).map(f=>f.name)])
 }}><BriefingAnalysisFields defaultTitle="Existing title" defaultBody="Existing instructions"/><BriefingMediaInput/><button type="submit">Save fixture</button></form>)
 `},
 plugins:[{name:'fixture-ocr',setup(b){
  b.onResolve({filter:/^\.\/administration\/local-document-ocr\.ts$/},()=>({path:'ocr-fixture',namespace:'stub'}))
  b.onLoad({filter:/.*/,namespace:'stub'},()=>({loader:'js',contents:`
   export function isSupportedLocalOcrLanguage(){return true}
   export async function recognizeLocally(file,_language,_progress,_isCancelled,options){
    window.ocr.push(file.name)
    if(file.name==='cancel-briefing.pdf')return await new Promise(resolve=>{
     window.cancelSignal=options.signal
     window.finishCancelled=()=>resolve({text:'Cancelled title\\nCancelled draft'})
    })
    if(file.name==='slow-briefing.pdf')return await new Promise(resolve=>{window.finishBriefing=()=>resolve({text:'Stale title\\nStale draft'})})
    if(window.ocr.length===1)throw new Error('Temporary OCR error')
    return {text:'Imported title\\n'+('Instructions. '.repeat(1550))}
   }
  `}))
 }}],define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const wordLayoutOnly=process.argv.includes('--word-layout-only')
const unicodeOfficeOnly=process.argv.includes('--unicode-office-only')
const unicodeWordXml='<?xml version="1.0" encoding="UTF-16"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Équipe 🧰</w:t></w:r></w:p><w:p><w:r><w:t>Entrée à 19:00</w:t></w:r></w:p></w:body></w:document>'
const unicodeWord={name:'programme.docx',mimeType:docx.mimeType,
 buffer:makeZip([['word/document.xml',Buffer.concat([Buffer.from([0xfe,0xff]),Buffer.from(unicodeWordXml,'utf16le').swap16()])]])}
const unicodeTextOnly=process.argv.includes('--unicode-text-only')
const unicodeText='Équipe 🧰\r\nOuverture\t18:30\r\nRemettre le badge à Zoë.'
const unicodeTextFile={name:'programme.txt',mimeType:'application/octet-stream',
 buffer:Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from(unicodeText,'utf16le')])}
async function verifyWordDraft(page,input,body,save,mobile,manualImages){
 const value='Instructions for the crew\nBring the radio.\nGate\tEast'
 await input.setInputFiles(wordBlankRuns)
 await page.waitForFunction(()=>document.querySelector('[name=title]')?.value==='Instructions for the crew')
 assert.equal(await body.inputValue(),value)
 await (mobile?save.tap():save.click())
 assert.deepEqual(await page.evaluate(()=>window.submitted.at(-1)),[value,'crew-blank-runs.docx',manualImages])
}
async function verifyChecklistSpreadsheet(page,input,body,save,mobile,locale,manualImages){
 const [yes,no]=checklistBooleanCopy[locale]
 const instructions=['Crew sign-in checklist','Radio checked | '+yes+' | 1','Water stocked | '+no+' | 0','Lights tested | '+yes+' | 1'].join('\n')
 await input.setInputFiles(checklistSpreadsheet)
 await page.waitForFunction(()=>document.querySelector('[name=title]')?.value==='Crew sign-in checklist')
 assert.equal(await body.inputValue(),instructions)
 assert.equal(await input.evaluate(field=>field.files[0]?.type),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
 await (mobile?save.tap():save.click())
 assert.deepEqual(await page.evaluate(()=>window.submitted.at(-1)),[instructions,'crew-checklist.xlsx',manualImages])
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[retry,warning,remove,mediaWarning]] of Object.entries(copy))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   page.setDefaultTimeout(2800)
   const unexpected=[]
   await page.route('**/*',r=>{
    const url=r.request().url()
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url===origin+'/briefing?locale='+locale)return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script>'})
    unexpected.push(url);return r.abort()
   })
   await page.addInitScript(()=>{window.ocr=[]})
   await evidence?.start(page)
   await page.goto(origin+'/briefing?locale='+locale)
   const [fileLabel,titleLabel,bodyLabel]=fieldLabels[locale]
   const input=page.getByLabel(fileLabel,{exact:true}), body=page.getByRole('textbox',{name:bodyLabel,exact:true})
   await input.waitFor()
   assert.equal(await page.getByRole('textbox',{name:titleLabel,exact:true}).inputValue(),'Existing title')
   assert.equal(await body.inputValue(),'Existing instructions')
   assert.equal(await page.getByText(bodyLabel,{exact:true}).isVisible(),true)
   assert.match(await input.evaluate(control=>document.getElementById(control.getAttribute('aria-describedby')).textContent),/20/)
   assert.ok((await body.evaluate(control=>document.getElementById(control.getAttribute('aria-describedby')).textContent)).length>20)
   if(process.env.QA_CLIPPED_BRIEFING_ONLY==='1'){
    const title=page.getByRole('textbox',{name:titleLabel,exact:true})
    const issue=page.getByRole('status').filter({hasText:{nl:'De bron is te lang voor een volledige import',fr:'Le fichier est trop long pour être importé en entier',en:'The source is too long to import in full',de:'Die Quelle ist zu lang für einen vollständigen Import'}[locale]})
    for(const source of [
     {name:'many-sheets.xlsx',mimeType:'application/octet-stream',buffer:makeZip(Array.from({length:101},(_,index)=>[
      'xl/worksheets/sheet'+(index+1)+'.xml','<worksheet><sheetData><row><c t="inlineStr"><is><t>Step '+(index+1)+'</t></is></c></row></sheetData></worksheet>',
     ]))},
     {name:'large.txt',mimeType:'text/plain',buffer:Buffer.from('New briefing title\n'+'X'.repeat(25001)+' tail')},
     {name:'large.docx',mimeType:'application/octet-stream',buffer:makeZip([['word/document.xml','<w:document><w:p><w:t>New briefing title</w:t></w:p><w:p><w:t>'+'X'.repeat(25001)+' tail</w:t></w:p></w:document>']])},
    ]){
     await input.setInputFiles(source)
     await issue.waitFor({timeout:1500})
     assert.equal(await title.inputValue(),'Existing title')
     assert.equal(await body.inputValue(),'Existing instructions')
     const detach=page.getByRole('button',{name:remove,exact:true})
     await (mobile?detach.tap():detach.click())
     await issue.waitFor({state:'hidden'})
     assert.equal(await input.evaluate(field=>field.files.length),0)
    }
    await input.setInputFiles({name:'short.txt',mimeType:'text/plain',buffer:Buffer.from('Correct briefing\nOpen the second gate')})
    await page.waitForFunction(()=>document.querySelector('[name=title]')?.value==='Correct briefing')
    assert.equal(await body.inputValue(),'Correct briefing\nOpen the second gate')
    assert.deepEqual(await page.evaluate(()=>window.submitted),[])
    assert.deepEqual(unexpected,[])
    console.log(JSON.stringify({locale,mobile,oversizedSourcePreservesDraft:true}))
    continue
   }
   if(incompleteSpreadsheetOnly){
    await input.setInputFiles(incompleteSpreadsheet)
    const issue=page.getByRole('status').filter({hasText:incompleteCopy[locale]})
    await issue.waitFor()
    assert.equal(await page.getByRole('textbox',{name:titleLabel,exact:true}).inputValue(),'Existing title')
    assert.equal(await body.inputValue(),'Existing instructions')
    assert.equal(await page.getByRole('button',{name:retry,exact:true}).isEnabled(),true)
    assert.deepEqual(await page.evaluate(()=>window.submitted),[])
    await input.setInputFiles(sharedSpreadsheet)
    await issue.waitFor({state:'hidden'})
    await page.waitForFunction(()=>document.querySelector('[name=title]')?.value==='Opening steps | Unlock staff entrance')
    assert.equal(await body.inputValue(),'Opening steps | Unlock staff entrance\nPick up the radios')
    assert.deepEqual(await page.evaluate(()=>window.ocr),[])
    assert.deepEqual(unexpected,[])
    await evidence?.finish(page)
    console.log(JSON.stringify({locale,mobile,worksheetRecovery:true,externalRequests:0}))
    continue
   }
   if(checklistSpreadsheetOnly){
    await verifyChecklistSpreadsheet(page,input,body,page.getByRole('button',{name:'Save fixture',exact:true}),mobile,locale,[])
    assert.deepEqual(await page.evaluate(()=>window.ocr),[])
    assert.deepEqual(unexpected,[])
    await evidence?.finish(page)
    console.log(JSON.stringify({locale,mobile,checklistBooleanVerified:true,externalRequests:0}))
    continue
   }
   if(unicodeTextOnly){
    await input.setInputFiles(unicodeTextFile)
    await page.waitForFunction(()=>document.querySelector('[name=title]')?.value==='Équipe 🧰')
    const instructions=unicodeText.replaceAll('\r\n','\n')
    assert.equal(await body.inputValue(),instructions)
    assert.equal(await input.evaluate(field=>field.files[0]?.text()),unicodeText)
    const save=page.getByRole('button',{name:'Save fixture',exact:true})
    await (mobile?save.tap():save.click())
    assert.equal(await page.evaluate(()=>window.submittedMime),'text/plain')
    assert.deepEqual(await page.evaluate(()=>window.submitted),[[instructions,'programme.txt',[]]])
    assert.deepEqual(await page.evaluate(()=>window.ocr),[])
    assert.deepEqual(unexpected,[])
    await evidence?.finish(page)
    console.log(JSON.stringify({locale,mobile,unicodeBriefingAttachmentVerified:true,externalRequests:0}))
    continue
   }
   if(unicodeOfficeOnly){
    await input.setInputFiles(unicodeWord)
    await page.waitForFunction(()=>document.querySelector('[name=title]')?.value==='Équipe 🧰')
    const instructions='Équipe 🧰\nEntrée à 19:00'
    assert.equal(await body.inputValue(),instructions)
    const actual=await input.evaluate(async field=>Array.from(new Uint8Array(await field.files[0].arrayBuffer())))
    assert.deepEqual(Buffer.from(actual),unicodeWord.buffer,'the Office attachment stays byte-for-byte unchanged')
    const save=page.getByRole('button',{name:'Save fixture',exact:true})
    await (mobile?save.tap():save.click())
    assert.equal(await page.evaluate(()=>window.submittedMime),unicodeWord.mimeType)
    assert.deepEqual(await page.evaluate(()=>window.submitted),[[instructions,unicodeWord.name,[]]])
    assert.deepEqual(await page.evaluate(()=>window.ocr),[])
    assert.deepEqual(unexpected,[])
    await evidence?.finish(page)
    console.log(JSON.stringify({locale,mobile,unicodeOfficeXmlVerified:true,externalRequests:0}))
    continue
   }
   if(wordLayoutOnly){
    await verifyWordDraft(page,input,body,page.getByRole('button',{name:'Save fixture',exact:true}),mobile,[])
    assert.deepEqual(unexpected,[])
    await evidence?.finish(page)
    console.log(JSON.stringify({locale,mobile,wordLineBreakAndTabVerified:true,externalRequests:0}))
    continue
   }
   await input.setInputFiles({name:'original.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7')})
   await page.waitForFunction(()=>window.ocr.length===1)
   assert.equal(await body.inputValue(),'Existing instructions')
   const button=page.getByRole('button',{name:retry,exact:true})
   await (mobile?button.tap():button.click())
   await page.waitForFunction(()=>window.ocr.length===2)
   assert.deepEqual(await page.evaluate(()=>window.ocr),['original.pdf','original.pdf'])
   const alert=page.getByRole('alert').filter({hasText:warning})
   await alert.waitFor()
   assert.ok((await body.inputValue()).length>20_000)
   assert.equal(await body.evaluate(input=>input.validity.customError),true)
   const save=page.getByRole('button',{name:'Save fixture'})
   await (mobile?save.tap():save.click())
   assert.deepEqual(await page.evaluate(()=>window.submitted),[])
   await body.fill('b'.repeat(20_000))
   await alert.waitFor({state:'hidden'})
   assert.equal(await body.evaluate(input=>input.checkValidity()),true)
   await (mobile?save.tap():save.click())
   assert.deepEqual(await page.evaluate(()=>window.submitted.map(([s,name])=>[s.length,name])),[[20_000,'original.pdf']])
   await input.setInputFiles({...docx,mimeType:'application/octet-stream'})
   await page.waitForFunction(()=>document.querySelector('input[type=file][name=photos][aria-hidden]')?.files?.length===5)
   const media=page.locator('input[type=file][name=photos]:not([aria-hidden])')
   assert.equal(await input.evaluate(field=>field.files[0]?.type),docx.mimeType)
   await media.setInputFiles(manual)
   const tooMany=page.getByRole('alert').filter({hasText:mediaWarning})
   await tooMany.waitFor()
   assert.equal(await media.evaluate(input=>input.validity.customError),true)
   await (mobile?save.tap():save.click())
   assert.equal(await page.evaluate(()=>window.submitted.length),1,'over-budget attachments must not submit')
   assert.equal(await input.evaluate(field=>field.files[0]?.name),'images.docx')
   assert.equal(await media.evaluate(field=>field.files[0]?.name),'manual.png')
   await media.setInputFiles([])
   await tooMany.waitFor({state:'hidden'})
   assert.equal(await media.evaluate(input=>input.checkValidity()),true)
   await (mobile?save.tap():save.click())
   assert.equal(await page.evaluate(()=>window.submittedMime),docx.mimeType)
   assert.deepEqual(await page.evaluate(()=>window.submitted[1]),
    ['Office title','images.docx',Array.from({length:5},(_,i)=>'embedded-'+i+'.png')])
   await media.setInputFiles(manual)
   await tooMany.waitFor()
   const detach=page.getByRole('button',{name:remove,exact:true})
   await (mobile?detach.tap():detach.click())
   await tooMany.waitFor({state:'hidden'})
   assert.equal(await body.inputValue(),'Office title')
   await (mobile?save.tap():save.click())
   assert.deepEqual(await page.evaluate(()=>window.submitted[2]),['Office title','',['manual.png']])
   await input.setInputFiles(imageOnly)
   await page.getByRole('status').getByText(imageOnlyCopy[locale],{exact:true}).waitFor()
   assert.equal(await page.getByRole('textbox',{name:titleLabel,exact:true}).inputValue(),'Office title')
   assert.equal(await body.inputValue(),'Office title')
   const hiddenMedia=page.locator('input[type=file][name=photos][aria-hidden]')
   assert.deepEqual(await hiddenMedia.evaluate(field=>Array.from(field.files,f=>[f.name,f.type])),[['image1.jpg','image/jpeg']])
   assert.equal(await input.evaluate(field=>field.files[0]?.type),'application/vnd.openxmlformats-officedocument.presentationml.presentation')
   await (mobile?detach.tap():detach.click())
   assert.equal(await hiddenMedia.evaluate(field=>field.files.length),0)
   await page.evaluate(()=>{
    const schedule=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>schedule(fn,ms===15_000?50:ms,...args)
    window.fixtureFileRead=Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer=function(){
     if(this instanceof File&&['offline.txt','images.docx'].includes(this.name))
      return new Promise(resolve=>{window.finishFileRead=()=>resolve(new TextEncoder().encode('Late draft').buffer)})
     return window.fixtureFileRead.call(this)
    }
   })
   for(const source of [
    {name:'offline.txt',mimeType:'',buffer:Buffer.from('Offline briefing')},
    docx,
   ]){
    await input.setInputFiles(source)
    await button.waitFor()
    assert.equal(await page.getByRole('status').filter({hasText:timeouts[locale]}).isVisible(),true)
    assert.equal(await input.isEnabled(),true)
    await page.evaluate(()=>window.finishFileRead())
    assert.equal(await body.inputValue(),'Office title')
    assert.equal(await page.locator('input[type=file][name=photos][aria-hidden]').evaluate(field=>field.files.length),0)
   }
   await page.evaluate(()=>{Blob.prototype.arrayBuffer=window.fixtureFileRead})
   const browserPng=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1])
   const scan={...manual,mimeType:'application/octet-stream',buffer:Buffer.from(browserPng,'base64')}
   await page.evaluate(()=>{
    const schedule=window.setTimeout.bind(window)
    window.fixtureSchedule=schedule
    window.setTimeout=(fn,ms,...args)=>schedule(fn,ms===15_000?50:ms,...args)
    window.fixtureDecoder=window.createImageBitmap
    window.fixtureEncoder=HTMLCanvasElement.prototype.toBlob
    window.createImageBitmap=()=>new Promise(()=>{})
   })
   for(const stage of ['decode','encode']){
    if(stage==='encode')await page.evaluate(()=>{
     window.createImageBitmap=window.fixtureDecoder
     HTMLCanvasElement.prototype.toBlob=()=>{}
    })
    await input.setInputFiles(scan)
    await button.waitFor()
    assert.equal(await page.getByRole("status").filter({hasText:timeouts[locale]}).isVisible(),true)
    assert.equal(await input.isEnabled(),true)
    assert.equal(await input.evaluate(field=>field.files[0]?.name),'manual.png')
    assert.equal(await body.inputValue(),'Office title')
    assert.deepEqual(await page.evaluate(()=>window.ocr),['original.pdf','original.pdf'])
   }
   await page.evaluate(()=>{
    HTMLCanvasElement.prototype.toBlob=window.fixtureEncoder
    window.setTimeout=window.fixtureSchedule
   })
   await (mobile?button.tap():button.click())
   await page.waitForFunction(()=>window.ocr.length===3)
   await alert.waitFor()
   assert.equal(await input.isEnabled(),true)
   assert.deepEqual(await page.evaluate(()=>window.ocr),['original.pdf','original.pdf','manual.png'])
   const title=page.getByRole('textbox',{name:titleLabel,exact:true})
   await body.fill('Existing shortened instructions')
   for(const changed of ['title','body','template']){
    await input.setInputFiles({name:'slow-briefing.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7')})
    await page.waitForFunction(()=>typeof window.finishBriefing==='function')
    if(changed==='title')await title.fill('Latest typed title')
    else if(changed==='body')await body.fill('Latest typed instructions')
    else{
     page.once('dialog',dialog=>dialog.accept())
     const template=page.getByRole('button',{name:templateCopy[locale],exact:true})
     await (mobile?template.tap():template.click())
    }
    const expected=[await title.inputValue(),await body.inputValue()]
    await page.evaluate(()=>{window.finishBriefing();delete window.finishBriefing})
    await input.waitFor()
    await page.waitForFunction(()=>!document.querySelector('[name=briefing_document]').disabled)
    assert.deepEqual([await title.inputValue(),await body.inputValue()],expected,'late OCR must not overwrite live edits')
    await page.getByRole('status').filter({hasText:preserveCopy[locale]}).waitFor()
    await button.waitFor()
   }
   await (mobile?button.tap():button.click())
   await page.waitForFunction(()=>typeof window.finishBriefing==='function')
   await page.evaluate(()=>window.finishBriefing())
   await page.waitForFunction(()=>document.querySelector('[name=title]')?.value==='Stale title')
   assert.equal(await body.inputValue(),'Stale title\nStale draft','explicit retry can apply an unchanged draft')
   await input.setInputFiles({name:'cancel-briefing.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7')})
   await page.waitForFunction(()=>typeof window.finishCancelled==='function')
   const savedBeforeRead=await page.evaluate(()=>window.submitted.length)
   const saveWhileReading=page.getByRole('button',{name:'Save fixture',exact:true})
   await (mobile?saveWhileReading.tap():saveWhileReading.click())
   assert.equal(await page.evaluate(()=>window.submitted.length),savedBeforeRead,'an unfinished import must not submit the previous draft')
   const cancel=page.getByRole('button',{name:cancelCopy[locale],exact:true})
   await (mobile?cancel.tap():cancel.click())
   assert.equal(await page.evaluate(()=>window.cancelSignal.aborted),true)
   assert.equal(await input.isEnabled(),true)
   assert.equal(await input.inputValue(),'')
   await (mobile?saveWhileReading.tap():saveWhileReading.click())
   assert.equal(await page.evaluate(()=>window.submitted.length),savedBeforeRead+1,'after cancellation the previous draft can be saved')
   await input.setInputFiles({name:'replacement.txt',mimeType:'text/plain',buffer:Buffer.from('New operations title\nNew briefing')})
   await page.waitForFunction(()=>document.querySelector('[name=title]')?.value==='New operations title')
   await page.evaluate(()=>window.finishCancelled())
   assert.equal(await body.inputValue(),'New operations title\nNew briefing')
   await input.setInputFiles(spreadsheet)
   await page.waitForFunction(()=>document.querySelector('[name=title]')?.value==='Opening checklist | Collect crew passes')
   assert.equal(await body.inputValue(),'Opening checklist | Collect crew passes\nBring the radio | 12')
   assert.equal(await input.evaluate(control=>control.files[0]?.type),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
   await (mobile?saveWhileReading.tap():saveWhileReading.click())
   assert.deepEqual(await page.evaluate(()=>window.submitted.at(-1)),['Opening checklist | Collect crew passes\nBring the radio | 12','crew-planning.xlsx',['manual.png']])
   await input.setInputFiles(sharedSpreadsheet)
   await page.waitForFunction(()=>document.querySelector('[name=title]')?.value==='Opening steps | Unlock staff entrance')
   assert.equal(await body.inputValue(),'Opening steps | Unlock staff entrance\nPick up the radios')
   await (mobile?saveWhileReading.tap():saveWhileReading.click())
   assert.deepEqual(await page.evaluate(()=>window.submitted.at(-1)),['Opening steps | Unlock staff entrance\nPick up the radios','crew-shared-text.xlsx',['manual.png']])
   await verifyChecklistSpreadsheet(page,input,body,saveWhileReading,mobile,locale,['manual.png'])
   await verifyWordDraft(page,input,body,saveWhileReading,mobile,['manual.png'])
   assert.deepEqual(unexpected,[])
   await evidence?.finish(page)
   console.log(JSON.stringify({locale,mobile,retriedSameFile:true,oversizeBlocked:true,exactMaximumAccepted:true,attachmentBudgetVerified:true,retainedTextAndManualFile:true,decoderAndEncoderTimeoutRetry:true,spreadsheetInstructionsVerified:true,spreadsheetSharedTextVerified:true,wordTextRunsVerified:true,wordLineBreakAndTabVerified:true,externalRequests:0}))
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
