/**
 * Offline-first crew briefing import. The browser reads text, images, PDFs and
 * Office OpenXML without sending files to a third-party model or our backend.
 * Extracted content is a draft only: a manager must review it before saving.
 */
import {recognizeLocally,type LocalOcrLang} from "./administration/local-document-ocr.ts"

import {withRequestDeadline} from "./request-deadline.ts"
import {normalizeSpreadsheetElementNames} from "./spreadsheet-element-names.ts"

export type BriefingImportResult={title:string;instructions:string;images:File[];normalizedAttachment?:File}
const MAX_FILE=20*1024*1024
const MAX_OFFICE_ENTRY=8*1024*1024
const MAX_OFFICE_TOTAL=24*1024*1024
const MAX_TEXT=25000
const MAX_IMAGES=5
const MAX_MEDIA_BYTES=10*1024*1024
type Entry={name:string;method:number;flags:number;compressed:number;uncompressed:number;offset:number}
const officeTypes:Record<string,{extension:string;prefix:string}>={
 "application/vnd.openxmlformats-officedocument.wordprocessingml.document":{extension:"docx",prefix:"word/"},
 "application/vnd.openxmlformats-officedocument.presentationml.presentation":{extension:"pptx",prefix:"ppt/"},
 "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":{extension:"xlsx",prefix:"xl/"},
}
const langs:Record<"nl"|"fr"|"en"|"de",LocalOcrLang>={nl:"nld",fr:"fra",en:"eng",de:"deu"}

function validUtf8(bytes:Uint8Array){return new TextDecoder("utf-8",{fatal:true}).decode(bytes)}
function decodedXml(value:string){
 const named:Record<string,string>={"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'"}
 // Replacements are text, not additional XML references to interpret.
 return value.replace(/&#([xX][0-9a-fA-F]+|\d+);|&(?:amp|lt|gt|quot|apos);/g,(reference,code:string|undefined)=>{
  if(code===undefined)return named[reference]
  const number=code[0].toLowerCase()==="x"?parseInt(code.slice(1),16):parseInt(code,10)
  if(number===9||number===10||number===13)return String.fromCodePoint(number)
  return number>=32&&number<=0x10ffff&&!(number>=0xd800&&number<=0xdfff)?String.fromCodePoint(number):""
 })
}
function textNodes(xml:string){
 const result:string[]=[]
 // Word and PowerPoint store visual breaks as elements, outside text runs.
 // A tab stop definition has attributes, unlike a tab in the text itself.
 const pattern=/<(w:t|a:t|t)\b[^>]*?(?:\/>|>([\s\S]*?)<\/\1>)|<w:(br|cr)(?=[\s/>])[^>]*?(?:\/>|>\s*<\/w:\3>)|<(w:tab)\s*(?:\/>|>\s*<\/\4>)|<(a:br)(?=[\s/>])[^>]*?(?:\/>|>[\s\S]*?<\/\5>)/g
 for(const match of xml.matchAll(pattern)){
  if(match[2]!==undefined)result.push(decodedXml(match[2]))
  else if(match[3]||match[5])result.push("\n")
  else if(match[4])result.push("\t")
 }
 return result.join("")
}
// WordprocessingML and DrawingML prefixes are assigned by the document.
// Normalize only known text/style tokens declared on the part's root.
function normalizeBriefingTextNamespaces(xml:string){
 const root=/^(?:\s|<\?[\s\S]*?\?>|<!--[\s\S]*?-->)*<[A-Za-z_][\w.:-]*\b((?:[^>"']|"[^"]*"|'[^']*')*)>/.exec(xml)
 if(!root)return xml
 const prefixes=new Map<string,string>()
 for(const [,prefix,,uri] of root[1].matchAll(/\sxmlns(?::([A-Za-z_][\w.-]*))?\s*=\s*(["'])(.*?)\2/g)){
  const spelling=prefix??""
  if(spelling!=="w"&&(uri==="http://schemas.openxmlformats.org/wordprocessingml/2006/main"||uri==="http://purl.oclc.org/ooxml/wordprocessingml/main"))prefixes.set(spelling,"w")
  if(spelling!=="a"&&(uri==="http://schemas.openxmlformats.org/drawingml/2006/main"||uri==="http://purl.oclc.org/ooxml/drawingml/main"))prefixes.set(spelling,"a")
 }
 if(!prefixes.size)return xml
 return xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)(?:([A-Za-z_][\w.-]*):)?(p|t|br|cr|tab)(?=[\s/>])/g,
  (tag,close,prefix,local)=>{
   const canonical=prefixes.get(prefix??"")
   return canonical?"<"+close+canonical+":"+local:tag
  })
}
function documentLines(xml:string){
 xml=normalizeBriefingTextNamespaces(xml)
 const paragraphs=[...xml.matchAll(/<(w:p|a:p)\b[^>]*?(?:\/>|>([\s\S]*?)<\/\1>)/g)]
 const content=paragraphs.length?paragraphs.map(match=>match[2]??""):[xml]
 return content.map(textNodes).filter(value=>value.trim()).join("\n")
}
function spreadsheetTextNodes(xml:string){
 // Pronunciation guides annotate the displayed value and must not become
 // part of crew names or operational instructions.
 return textNodes(xml.replace(/<rPh(?=[\s/>])[^>]*?(?:\/>|>[\s\S]*?<\/rPh>)/g,""))
}
function spreadsheetLines(xml:string,strings:string[]){
 const rows=xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)
 const output:string[]=[]
 for(const [,row] of rows){
  if(row===undefined)continue
  const cells:string[]=[]
  // Spreadsheet editors emit styled empty cells as <c .../>. Consume those
  // separately so their attributes cannot swallow the next populated cell.
  const cellPattern=/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
  for(const match of row.matchAll(cellPattern)){
   const content=match[2]
   if(content===undefined)continue
   const type=/\s+t\s*=\s*(["'])(.*?)\1/.exec(match[1])?.[2]
   const value=/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(content)?.[1]
   const index=value?.trim()??""
   const text=type==="s"
    ?(/^[0-9]+$/.test(index)?strings[Number(index)]??"":"")
    :type==="inlineStr"?spreadsheetTextNodes(content):value?decodedXml(value):""
   if(text.trim())cells.push(text.trim())
  }
  if(cells.length)output.push(cells.join(" | "))
 }
 return output.join("\n")
}
function readDirectory(bytes:Uint8Array):Entry[]{
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 const u16=(n:number)=>view.getUint16(n,true),u32=(n:number)=>view.getUint32(n,true)
 let eocd=-1
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){
  if(u32(i)===0x06054b50){eocd=i;break}
 }
 if(eocd<0)throw Error("Invalid Office ZIP directory")
 const count=u16(eocd+10),start=u32(eocd+16)
 if(count>5000||count===65535||start>=bytes.length||start===0xffffffff||u16(eocd+4)!==0||u16(eocd+6)!==0)throw Error("Unsafe Office ZIP")
 const entries:Entry[]=[]
 let pos=start
 for(let i=0;i<count;i++){
  if(pos+46>bytes.length||u32(pos)!==0x02014b50)throw Error("Invalid Office ZIP entry")
  const flags=u16(pos+8),method=u16(pos+10),compressed=u32(pos+20),uncompressed=u32(pos+24)
  const nameLen=u16(pos+28),extra=u16(pos+30),comment=u16(pos+32),offset=u32(pos+42)
  if(pos+46+nameLen+extra+comment>bytes.length||flags&1||![0,8].includes(method))throw Error("Unsupported Office archive")
  const name=validUtf8(bytes.subarray(pos+46,pos+46+nameLen))
  entries.push({name,method,flags,compressed,uncompressed,offset})
  pos+=46+nameLen+extra+comment
 }
 return entries
}
async function unpack(bytes:Uint8Array,entry:Entry,maxBytes:number,signal:AbortSignal){
 signal.throwIfAborted()
 if(entry.uncompressed>maxBytes||entry.compressed>MAX_FILE)throw Error("Office entry too large")
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 const p=entry.offset
 if(p+30>bytes.length||view.getUint32(p,true)!==0x04034b50)throw Error("Invalid Office local header")
 const start=p+30+view.getUint16(p+26,true)+view.getUint16(p+28,true)
 if(start>bytes.length||start+entry.compressed>bytes.length)throw Error("Truncated Office entry")
 const compressed=bytes.slice(start,start+entry.compressed)
 if(entry.method===0){
  if(compressed.length!==entry.uncompressed)throw Error("Invalid Office size")
  return compressed
 }
 const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader()
 const chunks:Uint8Array[]=[]
 let total=0
 const cancel=()=>{void reader.cancel().catch(()=>{})}
 signal.addEventListener("abort",cancel,{once:true})
 try{
  for(;;){
   const {done,value}=await reader.read()
   signal.throwIfAborted()
   if(done)break
   total+=value.byteLength
   if(total>maxBytes||total>entry.uncompressed)throw Error("Office decompression limit")
   chunks.push(value)
  }
 }finally{
  signal.removeEventListener("abort",cancel)
  if(!signal.aborted)cancel()
  reader.releaseLock()
 }
 if(total!==entry.uncompressed)throw Error("Office entry size mismatch")
 const out=new Uint8Array(total)
 let offset=0
 for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length}
 return out
}
function imageType(name:string,bytes:Uint8Array){
 const ext=/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()
 if((ext==="jpg"||ext==="jpeg")&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return "image/jpeg"
 if(ext==="png"&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71)return "image/png"
 if(ext==="webp"&&validUtf8(bytes.subarray(0,4))==="RIFF"&&validUtf8(bytes.subarray(8,12))==="WEBP")return "image/webp"
 return null
}
async function officeTextAndImages(file:File,signal:AbortSignal):Promise<{text:string;images:File[]}>{
 const format=officeTypes[file.type]
 if(!format||!file.name.toLowerCase().endsWith("."+format.extension))throw Error("Unsupported Office file")
 const bytes=new Uint8Array(await file.arrayBuffer())
 signal.throwIfAborted()
 if(bytes[0]!==80||bytes[1]!==75||bytes[2]!==3||bytes[3]!==4)throw Error("Invalid Office signature")
 const entries=readDirectory(bytes)
 const textEntries=entries.filter(e=>(
  format.extension==="docx"?/^word\/(document|header\d+|footer\d+)\.xml$/.test(e.name):
  format.extension==="pptx"?/^ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml$/.test(e.name):
  /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(e.name)
 ))
 if(!textEntries.length)throw Error("No readable Office content")
 // Slides are the primary briefing. Keep presenter notes after them rather
 // than treating a private reminder as the auto-generated briefing title.
 const notes=(entry:Entry)=>entry.name.startsWith("ppt/notesSlides/")?1:0
 textEntries.sort((a,b)=>notes(a)-notes(b)||a.name.localeCompare(b.name,"en",{numeric:true}))
 const xmlEntries=textEntries.slice(0,100)
 const xmls=new Map<string,string>()
 let total=0
 for(const entry of xmlEntries){
  total+=entry.uncompressed
  if(total>MAX_OFFICE_TOTAL)throw Error("Office text too large")
  const xml=validUtf8(await unpack(bytes,entry,MAX_OFFICE_ENTRY,signal))
  xmls.set(entry.name,format.extension==="xlsx"?normalizeSpreadsheetElementNames(xml):xml)
 }
 // Every shared-string entry occupies one index, even when it is empty.
 const strings=Array.from((xmls.get("xl/sharedStrings.xml")||"").matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g),match=>spreadsheetTextNodes(match[1]??""))
 let text=""
 for(const [name,xml] of xmls){
  if(name==="xl/sharedStrings.xml")continue
  text+=(format.extension==="xlsx"?spreadsheetLines(xml,strings):documentLines(xml))+"\n"
  if(text.length>MAX_TEXT)break
 }
 const images:File[]=[]
 let mediaTotal=0
 const imageEntries=entries.filter(e=>e.name.startsWith(format.prefix+"media/")&&e.uncompressed<=MAX_MEDIA_BYTES).slice(0,50)
 for(const entry of imageEntries){
  if(images.length>=MAX_IMAGES||mediaTotal+entry.uncompressed>20*1024*1024)break
  try{
   const data=await unpack(bytes,entry,MAX_MEDIA_BYTES,signal)
   const mime=imageType(entry.name,data)
   if(!mime)continue
   const name=(entry.name.split("/").pop()||"image").replace(/[^a-zA-Z0-9._-]/g,"_").slice(-120)
   images.push(new File([data],name,{type:mime}))
   mediaTotal+=data.length
  }catch{signal.throwIfAborted() /* A damaged Office image must not discard readable text. */}
 }
 return {text,images}
}
function imageAsBoundedPng(file:File,parent?:AbortSignal){return withRequestDeadline(15_000,signal=>convertBriefingImage(file,signal),parent)}
async function convertBriefingImage(file:File,signal:AbortSignal){
 const head=new Uint8Array(await file.slice(0,12).arrayBuffer())
 if(imageType(file.name,head)!==file.type)throw Error("Invalid image signature")
 signal.throwIfAborted()
 const bitmap=await createImageBitmap(file)
 try{
  signal.throwIfAborted()
  if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>32_000_000)throw Error("Image dimensions too large")
  const scale=Math.min(1,2200/Math.max(bitmap.width,bitmap.height))
  const canvas=document.createElement("canvas")
  canvas.width=Math.max(1,Math.round(bitmap.width*scale))
  canvas.height=Math.max(1,Math.round(bitmap.height*scale))
  try{
   const context=canvas.getContext("2d")
   if(!context)throw Error("Canvas unavailable")
   context.drawImage(bitmap,0,0,canvas.width,canvas.height)
   let cancel=()=>{}
   try{
    const blob=await new Promise<Blob|null>(resolve=>{
     cancel=()=>resolve(null)
     signal.addEventListener("abort",cancel,{once:true})
     canvas.toBlob(resolve,"image/png")
    })
    signal.throwIfAborted()
    if(!blob||blob.size>MAX_FILE)throw Error("Image conversion too large")
    return new File([blob],file.name.replace(/\.(?:jpe?g|webp)$/i,".png"),{type:"image/png"})
   }finally{signal.removeEventListener("abort",cancel)}
  }finally{canvas.width=0;canvas.height=0}
 }finally{bitmap.close()}
}
// Keep the existing UI code-unit limits, without returning half a character.
function boundedText(value:string,limit:number){
 return value.slice(0,limit).replace(/[\uD800-\uDBFF]$/u,"")
}
export function briefingDraftFromText(raw:string,filename:string):Pick<BriefingImportResult,"title"|"instructions">{
 const text=boundedText(raw.replace(/\u0000/g,"").replace(/\r\n?/g,"\n").replace(/[\u0001-\u0008\u000b-\u001f\u007f]/g,"").trim(),MAX_TEXT)
 if(!text)return {title:"",instructions:""}
 const lines=text.split("\n").map(line=>line.trim()).filter(Boolean)
 const fallback=boundedText(filename.replace(/\.[^.]+$/,"").replace(/[_-]+/g," ").replace(/[\u0000-\u001f]/g," ").trim(),120)
 const first=lines[0]||""
 const title=first.length>3&&first.length<=120?first:(fallback||"Crewbriefing")
 return {title,instructions:text}
}
const localTypesByExtension:Record<string,string>=Object.assign(
 Object.fromEntries(Object.entries(officeTypes).map(([type,{extension}])=>[extension,type])),
 {txt:"text/plain",csv:"text/csv",pdf:"application/pdf",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp"},
)
export async function importBriefingLocally(file:File,locale:"nl"|"fr"|"en"|"de",signal?:AbortSignal):Promise<BriefingImportResult>{
 signal?.throwIfAborted()
 if(!file||file.size<1||file.size>MAX_FILE)throw Error("Briefing must be 20 MB or smaller")
 const original=file
 // Mobile pickers may not know the MIME type. Keep bytes unchanged and still
 // require the existing signature, format and size checks for the chosen reader.
 if(!file.type||file.type==="application/octet-stream"){
  const extension=/\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase()??""
  if(Object.hasOwn(localTypesByExtension,extension))file=new File([file],file.name,{type:localTypesByExtension[extension],lastModified:file.lastModified})
 }
 let text=""
 let images:File[]=[]
 if(officeTypes[file.type]){
  const result=await withRequestDeadline(15_000,deadline=>officeTextAndImages(file,deadline),signal)
  text=result.text;images=result.images
 }else if(file.type==="text/plain"||file.type==="text/csv"){
  if(!/\.(txt|csv)$/i.test(file.name))throw Error("Invalid text extension")
  text=await withRequestDeadline(15_000,async deadline=>{
   const bytes=new Uint8Array(await file.arrayBuffer())
   deadline.throwIfAborted()
   if(bytes.subarray(0,512).includes(0))throw Error("Invalid text file")
   return validUtf8(bytes)
  },signal)
 }else if(["application/pdf","image/png","image/jpeg","image/webp"].includes(file.type)){
  // Cap decoded image memory on mobile for JPEG/PNG/WebP, not just upload bytes.
  const source=file.type==="application/pdf"?file:await imageAsBoundedPng(file,signal)
  const result=await recognizeLocally(source,langs[locale],undefined,undefined,{maxBytes:MAX_FILE,signal})
  text=result.text
 }else throw Error("Unsupported briefing document")
 signal?.throwIfAborted()
 const draft=briefingDraftFromText(text,file.name)
 if(!draft.instructions&&!images.length)throw Error("No readable briefing text found")
 return {...draft,images,...(file===original?{}:{normalizedAttachment:file})}
}
