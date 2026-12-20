/**
 * Self-hosted, client-side OCR: documents never leave the browser.
 * All worker, WASM, PDF and traineddata assets come from same-origin /vendor/ocr.
 */
import {withRequestDeadline} from "../request-deadline.ts"
import {verifiedOcrFileType} from "./cloudmersive-ocr.ts"

export type LocalOcrLang="nld"|"fra"|"eng"|"deu"
export type LocalOcrResult={text:string;pages:number;confidence:number|null;kind:"image"|"pdf"}
type TesseractWorker={
 recognize:(image:File|HTMLCanvasElement)=>Promise<{data:{text:string;confidence:number}}>
 terminate:()=>Promise<void>
}
type TesseractGlobal={
 createWorker:(lang:string,oem:number,options:{
  workerPath:string;corePath:string;langPath:string;logger?:(message:{status:string;progress:number})=>void
 })=>Promise<TesseractWorker>
}
type PdfPage={
 getTextContent:()=>Promise<{items:Array<{str?:string}>}>
 getViewport:(options:{scale:number})=>{width:number;height:number}
 render:(options:{canvasContext:CanvasRenderingContext2D;viewport:{width:number;height:number};canvas:HTMLCanvasElement})=>{promise:Promise<void>}
}
type PdfDocument={
 numPages:number;getPage:(n:number)=>Promise<PdfPage>;destroy:()=>Promise<void>
}
type PdfModule={
 GlobalWorkerOptions:{workerSrc:string}
 getDocument:(source:{data:Uint8Array;isEvalSupported:boolean;disableAutoFetch:boolean;disableStream:boolean})=>{promise:Promise<PdfDocument>;destroy:()=>Promise<void>}
}
declare global {
 interface Window {Tesseract?:TesseractGlobal}
}

const asset="/vendor/ocr"
const maxBytes=5*1024*1024
const maxPages=12
const maxText=25000
const languageCodes=new Set<string>(["nld","fra","eng","deu"])
let tesseractPromise:Promise<TesseractGlobal>|null=null
let pdfPromise:Promise<PdfModule>|null=null

function addScript(src:string):Promise<void>{
 return withRequestDeadline(30_000,signal=>new Promise((resolve,reject)=>{
  const script=document.createElement("script")
  const cleanup=()=>{script.onload=null;script.onerror=null;signal.removeEventListener("abort",failed)}
  const failed=()=>{cleanup();script.remove();reject(new Error("local_ocr_assets_unavailable"))}
  script.async=true
  script.src=src
  script.onload=()=>{cleanup();resolve()}
  script.onerror=failed
  signal.addEventListener("abort",failed,{once:true})
  document.head.appendChild(script)
 }))
}
async function loadTesseract():Promise<TesseractGlobal>{
 if(window.Tesseract)return window.Tesseract
 if(!tesseractPromise)tesseractPromise=addScript(asset+"/tesseract.min.js").then(()=>{
  if(!window.Tesseract)throw new Error("local_ocr_assets_unavailable")
  return window.Tesseract
 }).catch(error=>{tesseractPromise=null;throw error})
 return tesseractPromise
}
async function loadPdf():Promise<PdfModule>{
 if(!pdfPromise){
  const path=asset+"/pdf.min.mjs"
  pdfPromise=import(/* webpackIgnore: true */ path).then((module:unknown)=>{
   const pdf=module as PdfModule
   if(!pdf?.getDocument||!pdf.GlobalWorkerOptions)throw new Error("local_pdf_unavailable")
   pdf.GlobalWorkerOptions.workerSrc=asset+"/pdf.worker.min.mjs"
   return pdf
  }).catch(error=>{pdfPromise=null;throw error})
 }
 return pdfPromise
}
function progressValue(progress:unknown){
 return typeof progress==="number"&&Number.isFinite(progress)?Math.max(0,Math.min(1,progress)):0
}
function safeResult(text:string,pages:number,values:number[],kind:"image"|"pdf"):LocalOcrResult{
 const confidence=values.length?Math.round(values.reduce((sum,n)=>sum+n,0)/values.length):null
 return {text:text.trim().slice(0,maxText),pages,confidence,kind}
}
export function isSupportedLocalOcrLanguage(value:unknown):value is LocalOcrLang{
 return typeof value==="string"&&languageCodes.has(value)
}
export async function recognizeLocally(
 file:File,language:LocalOcrLang,
 onProgress?:(progress:number,status:string)=>void,
 isCancelled?:()=>boolean,
 options?:{maxBytes?:number;signal?:AbortSignal},
):Promise<LocalOcrResult>{
 return withRequestDeadline(180_000,signal=>recognizeWithDeadline(file,language,signal,onProgress,isCancelled,options),options?.signal)
}
async function recognizeWithDeadline(
 file:File,language:LocalOcrLang,signal:AbortSignal,
 onProgress?:(progress:number,status:string)=>void,isCancelled?:()=>boolean,options?:{maxBytes?:number},
):Promise<LocalOcrResult>{
 // Finance retains its 5 MB limit; explicit briefing import may accept 20 MB.
 const limit=options?.maxBytes===20*1024*1024?20*1024*1024:maxBytes
 if(!file||file.size<8||file.size>limit)throw new Error("local_ocr_invalid_file")
 if(!isSupportedLocalOcrLanguage(language))throw new Error("local_ocr_invalid_language")
 const signature=new Uint8Array(await file.slice(0,8).arrayBuffer())
 const type=verifiedOcrFileType(signature,file.type,file.name)
 if(!type)throw new Error("local_ocr_unsupported_file")
 const cancelled=()=>{if(signal.aborted||isCancelled?.())throw new Error("local_ocr_cancelled")}
 const notify=(progress:number,status:string)=>{if(!signal.aborted&&!isCancelled?.())onProgress?.(progress,status)}
 let worker:TesseractWorker|null=null
 let releasePdf:(()=>Promise<void>)|null=null
 let canvas:HTMLCanvasElement|null=null
 const stopWorker=async()=>{
  const existing=worker;worker=null
  if(existing)try{await existing.terminate()}catch{}
 }
 const stopPdf=async()=>{
  const release=releasePdf;releasePdf=null
  if(release)try{await release()}catch{}
 }
 const clearCanvas=()=>{if(canvas){canvas.width=0;canvas.height=0;canvas=null}}
 const abort=()=>{clearCanvas();void stopWorker();void stopPdf()}
 signal.addEventListener("abort",abort,{once:true})
 const values:number[]=[]
 try{
  cancelled()
  if(type!=="application/pdf"){
   notify(0,"loading")
   const tesseract=await loadTesseract()
   cancelled()
   worker=await tesseract.createWorker(language,1,{
    workerPath:asset+"/worker.min.js",
    corePath:asset+"/core",
    langPath:asset+"/lang",
    logger:message=>notify(progressValue(message.progress),"recognizing"),
   })
   cancelled()
   const data=(await worker.recognize(file)).data
   cancelled()
   if(Number.isFinite(data.confidence))values.push(data.confidence)
   const result=safeResult(data.text||"",1,values,"image")
   if(!result.text)throw new Error("local_ocr_no_text")
   notify(1,"done")
   return result
  }
  notify(0,"reading_pdf")
  const pdfjs=await loadPdf()
  const data=new Uint8Array(await file.arrayBuffer())
  cancelled()
  const task=pdfjs.getDocument({data,isEvalSupported:false,disableAutoFetch:true,disableStream:true})
  releasePdf=()=>task.destroy()
  const document=await task.promise
  // If the loading task ignored cancellation, release the acquired document too.
  releasePdf=()=>document.destroy()
  try{
   cancelled()
   if(document.numPages<1||document.numPages>maxPages)throw new Error("local_ocr_pdf_pages_exceeded")
   const texts:string[]=[]
   for(let n=1;n<=document.numPages;n++){
    cancelled()
    notify((n-1)/document.numPages,"reading_pdf")
    const page=await document.getPage(n)
    const textItems=await page.getTextContent()
    cancelled()
    const plain=textItems.items.map(item=>typeof item.str==="string"?item.str:"").filter(Boolean).join(" ").trim()
    // Scanned pages generally have no selectable text. Native PDF text
    // extraction is faster, exact, and does not invoke Tesseract.
    if(plain.length>=32){
     texts.push(plain)
    }else{
     const {viewport,width,height}=boundedPdfViewport(page)
     if(!worker){
      const tesseract=await loadTesseract()
      cancelled()
      worker=await tesseract.createWorker(language,1,{
       workerPath:asset+"/worker.min.js",
       corePath:asset+"/core",
       langPath:asset+"/lang",
       logger:msg=>notify(((n-1)+progressValue(msg.progress))/document.numPages,"recognizing"),
      })
     }
     cancelled()
     canvas=documentGlobalCanvas()
     canvas.width=width
     canvas.height=height
     const context=canvas.getContext("2d",{willReadFrequently:true})
     if(!context)throw new Error("local_ocr_canvas_unavailable")
     await page.render({canvasContext:context,viewport,canvas}).promise
     cancelled()
     const scan=(await worker.recognize(canvas)).data
     cancelled()
     texts.push(scan.text||plain)
     if(Number.isFinite(scan.confidence))values.push(scan.confidence)
     clearCanvas()
    }
    notify(n/document.numPages,"reading_pdf")
   }
   const result=safeResult(texts.join("\n\n"),document.numPages,values,"pdf")
   if(!result.text)throw new Error("local_ocr_no_text")
   notify(1,"done")
   return result
  }finally{await stopPdf()}
 }finally{
  signal.removeEventListener("abort",abort)
  clearCanvas()
  await Promise.all([stopPdf(),stopWorker()])
 }
}
const maxCanvasEdge=4096
const maxCanvasPixels=2_800_000
function boundedPdfViewport(page:PdfPage){
 const base=page.getViewport({scale:1})
 if(!Number.isFinite(base.width)||!Number.isFinite(base.height)||base.width<=0||base.height<=0)
  throw new Error("local_ocr_pdf_dimensions_invalid")
 // Leave room for rounding both edges up. A minimum scale would make large
 // pages exceed the pixel budget and stall constrained devices again.
 const available=maxCanvasPixels-2*maxCanvasEdge-1
 const scale=Math.min(2,Math.sqrt(available/base.width/base.height),(maxCanvasEdge-1)/base.width,(maxCanvasEdge-1)/base.height)
 if(!Number.isFinite(scale)||scale<=0)
  throw new Error("local_ocr_pdf_dimensions_invalid")
 const viewport=page.getViewport({scale})
 const width=Math.ceil(viewport.width),height=Math.ceil(viewport.height)
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1||
    width>maxCanvasEdge||height>maxCanvasEdge||width*height>maxCanvasPixels)
  throw new Error("local_ocr_pdf_dimensions_invalid")
 return {viewport,width,height}
}
function documentGlobalCanvas(){return window.document.createElement("canvas")}
