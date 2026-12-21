import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39599',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'briefing-local-media',tracked:['lib/briefing-local-import.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,
 stdin:{resolveDir:root,loader:'ts',contents:`
 import {importBriefingLocally} from './lib/briefing-local-import'
 window.importLocally=importBriefingLocally
 `},
 plugins:[{name:'fixture-ocr',setup(b){
  b.onResolve({filter:/^\.\/administration\/local-document-ocr\.ts$/},()=>({path:'ocr-fixture',namespace:'stub'}))
  b.onLoad({filter:/.*/,namespace:'stub'},()=>({resolveDir:root,loader:'js',contents:`
   import {verifiedOcrFileType} from './lib/administration/cloudmersive-ocr.ts'

   export async function recognizeLocally(file,language,_progress,_signal,options){
    const signature=new Uint8Array(await file.slice(0,8).arrayBuffer())
    if(!verifiedOcrFileType(signature,file.type,file.name))throw Error('local_ocr_unsupported_file')
    let size=null
    if(file.type==='image/png'){
     const bitmap=await createImageBitmap(file)
     size=[bitmap.width,bitmap.height]
     bitmap.close()
    }
    window.ocr.push({name:file.name,type:file.type,language,size,limit:options.maxBytes})
    return {text:window.outcome??'Fixture transcription\\nCheck labels before saving.'}
   }
  `}))
 }}],define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const locales={nl:'nld',fr:'fra',en:'eng',de:'deu'}
const Zip=createRequire(createRequire(import.meta.url).resolve('exceljs'))('jszip')
const officeType='application/vnd.openxmlformats-officedocument.'
const slides=new Zip()
slides.file('ppt/notesSlides/notesSlide1.xml','<a:p><a:r><a:t>Radio reminder</a:t></a:r></a:p>')
slides.file('ppt/slides/slide1.xml','<a:p><a:r><a:t>Opening crew briefing</a:t></a:r></a:p>')
const workbook=new Zip()
const sheetNs='http://purl.oclc.org/ooxml/spreadsheetml/main'
workbook.file('xl/sharedStrings.xml',`<m:sst xmlns:m="${sheetNs}"><m:si><m:t>受付・入口</m:t><m:rPh sb="0" eb="5"><m:t>うけつけ・いりぐち</m:t></m:rPh></m:si></m:sst>`)
workbook.file('xl/worksheets/sheet1.xml',`<m:worksheet xmlns:m="${sheetNs}"><m:sheetData><m:row><m:c t="s"><m:v>0</m:v></m:c><m:c t="inlineStr"><m:is><m:t>案内</m:t><m:rPh sb="0" eb="2"><m:t>あんない</m:t></m:rPh></m:is></m:c></m:row></m:sheetData></m:worksheet>`)
const officeFiles=await Promise.all([
 [slides,'crew.pptx','presentationml.presentation'],
 [workbook,'crew.xlsx','spreadsheetml.sheet'],
].map(async([zip,name,extension])=>[await zip.generateAsync({type:'base64',compression:'DEFLATE'}),name,officeType+extension]))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,language] of Object.entries(locales))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,
   serviceWorkers:'block'})
  try{
   const unexpected=[]
   await page.route('**/*',r=>{
    const url=r.request().url()
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url===origin+'/briefing')return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/bundle.js"></script>'})
    unexpected.push(url);return r.abort()
   })
   await page.addInitScript(()=>{window.ocr=[]})
   await evidence?.start(page)
   await page.goto(origin+'/briefing')
   const result=await page.evaluate(async ({locale,officeFiles})=>{
    const outcomes=[]
    const canvas=document.createElement('canvas')
    canvas.width=2400;canvas.height=120
    const context=canvas.getContext('2d')
    context.fillStyle='purple';context.fillRect(0,0,canvas.width,canvas.height)
    for(const [filename,mime] of [['preview.webp','image/webp'],['preview.jpg','image/jpeg'],['preview.jpeg','image/jpeg'],['preview.png','image/png']]){
     const image=await new Promise(r=>canvas.toBlob(r,mime))
     if(!image||image.type!==mime)throw Error('Missing fixture image encoder')
     outcomes.push(await window.importLocally(new File([image],filename,{type:mime}),locale))
    }
    const pdf=new File(['%PDF-1.7'], 'briefing.pdf',{type:'application/pdf'})
    outcomes.push(await window.importLocally(pdf,locale))
    window.outcome='   '
    let noDraft
    try{await window.importLocally(pdf,locale)}catch(e){noDraft=e.message}
    const office=[]
    for(const [encoded,name,type] of officeFiles){
     const bytes=Uint8Array.from(atob(encoded),char=>char.charCodeAt(0))
     office.push(await window.importLocally(new File([bytes],name,{type}),locale))
    }
    return {ocr:window.ocr,outcomes,noDraft,office}
   },{locale,officeFiles})
   assert.deepEqual(result.ocr.map(x=>[x.name,x.type,x.language,x.size,x.limit]),[
    ...Array.from({length:4},()=>['preview.png','image/png',language,[2200,110],20*1024*1024]),
    ...Array.from({length:2},()=>['briefing.pdf','application/pdf',language,null,20*1024*1024]),
   ])
   assert.deepEqual(result.outcomes,Array.from({length:5},()=>({title:'Fixture transcription',instructions:'Fixture transcription\nCheck labels before saving.',images:[]})))
   assert.equal(result.noDraft,'No readable briefing text found')
   assert.deepEqual(result.office,[
    {title:'Opening crew briefing',instructions:'Opening crew briefing\nRadio reminder',images:[]},
    {title:'受付・入口 | 案内',instructions:'受付・入口 | 案内',images:[]},
   ])
   assert.deepEqual(unexpected,[])
   await evidence?.finish(page)
   console.log(JSON.stringify({locale,mobile,realCanvasConversions:4,officePackages:2,ocr:'local fixture only'}))
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
