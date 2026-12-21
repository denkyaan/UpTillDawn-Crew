/**
 * Offline-first crew briefing import. The browser reads text, images, PDFs and
 * Office OpenXML without sending files to a third-party model or our backend.
 * Extracted content is a draft only: a manager must review it before saving.
 */
import {recognizeLocally,type LocalOcrLang} from "./administration/local-document-ocr.ts"

import {withRequestDeadline} from "./request-deadline.ts"
import {normalizeSpreadsheetElementNames,spreadsheetNamespaces} from "./spreadsheet-element-names.ts"

type BriefingLocale="nl"|"fr"|"en"|"de"
export type BriefingImportResult={title:string;instructions:string;images:File[];normalizedAttachment?:File;missingWorksheetText?:true;sourceTextClipped?:true}
const MAX_FILE=20*1024*1024
const MAX_OFFICE_ENTRY=8*1024*1024
const MAX_OFFICE_TOTAL=24*1024*1024
const MAX_OFFICE_TEXT_PARTS=100
const MAX_OFFICE_METADATA=256_000
const MAX_TEXT=25000
const MAX_IMAGES=5
const MAX_MEDIA_BYTES=10*1024*1024
type Entry={name:string;method:number;flags:number;compressed:number;uncompressed:number;offset:number}
const officeTypes:Record<string,{extension:string;prefix:string}>={
 "application/vnd.openxmlformats-officedocument.wordprocessingml.document":{extension:"docx",prefix:"word/"},
 "application/vnd.openxmlformats-officedocument.presentationml.presentation":{extension:"pptx",prefix:"ppt/"},
 "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":{extension:"xlsx",prefix:"xl/"},
}
const langs:Record<BriefingLocale,LocalOcrLang>={nl:"nld",fr:"fra",en:"eng",de:"deu"}

function validUtf8(bytes:Uint8Array){return new TextDecoder("utf-8",{fatal:true}).decode(bytes)}
function unicodeEncoding(bytes:Uint8Array){
 return bytes[0]===0xff&&bytes[1]===0xfe?"utf-16le":
  bytes[0]===0xfe&&bytes[1]===0xff?"utf-16be":"utf-8"
}
function decodeOfficeXml(bytes:Uint8Array){
 // XML parts may use UTF-16 when accompanied by their explicit byte-order marker.
 const xml=new TextDecoder(unicodeEncoding(bytes),{fatal:true}).decode(bytes)
 if(xml.includes("\0"))throw Error("Invalid Office XML text")
 return xml
}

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
// Editorial comments and processing instructions aren't visible Office text.
// Escape literal CDATA once so tag matching cannot confuse it with markup;
// decodedXml restores the literal characters when displaying the text.
function visibleOfficeXml(xml:string){
 return xml.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>/g,
  (_,literal:string|undefined)=>literal===undefined?"":literal.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"))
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
const spreadsheetBooleanLabels={
 nl:{'1':'WAAR','0':'ONWAAR'},
 fr:{'1':'VRAI','0':'FAUX'},
 en:{'1':'TRUE','0':'FALSE'},
 de:{'1':'WAHR','0':'FALSCH'},
} as const
function sharedWorksheetText(index:string,strings:string[],missing:()=>void){
 // Empty formatted cells are allowed. A present reference must resolve, or
 // the imported briefing would silently omit an operational instruction.
 if(!index)return ""
 const value=/^[0-9]+$/.test(index)?strings[Number(index)]:undefined
 if(value===undefined){missing();return ""}
 return value
}
function spreadsheetLines(xml:string,strings:string[],locale:BriefingLocale,missing:()=>void){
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
    ?sharedWorksheetText(index,strings,missing)
    :type==="inlineStr"?spreadsheetTextNodes(content)
    :type==="b"&&(index==="1"||index==="0")?spreadsheetBooleanLabels[locale][index]
    :value?decodedXml(value):""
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
const presentationNamespaces=[
 "http://schemas.openxmlformats.org/presentationml/2006/main",
 "http://purl.oclc.org/ooxml/presentationml/main",
]
const officeLinkNamespaces=[
 "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
 "http://purl.oclc.org/ooxml/officeDocument/relationships",
]
const packageLinkNamespace="http://schemas.openxmlformats.org/package/2006/relationships"
// A slide's internal relationship identifies the part, not Office's usual
// generated filename. Keep this importer scoped to a single XML filename.
const declaredSlidePart=/^ppt\/slides\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.xml$/

function* officeMetadataTags(xml:string,invalid:string){
 type Node={tag:string;local:string;uri:string;scope:ReadonlyMap<string,string>;attrs:Map<string,string>}
 const stack:Node[]=[]
 const empty=new Map<string,string>()
 const tags=/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w.:-]*)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/g
 for(const [,close,tag,raw] of xml.matchAll(tags)){
  if(!tag)continue
  if(close){
   if(stack.pop()?.tag!==tag)throw Error(invalid)
   continue
  }
  const attrs=new Map<string,string>()
  const namespace=new Map<string,string>()
  for(const [,key,,value] of raw.matchAll(/\s([A-Za-z_][\w.:-]*)\s*=\s*(["'])([\s\S]*?)\2/g)){
   if(key==="xmlns")namespace.set("",decodedXml(value))
   else if(key.startsWith("xmlns:"))namespace.set(key.slice(6),decodedXml(value))
   else attrs.set(key,decodedXml(value))
  }
  const inherited=stack.at(-1)?.scope??empty
  const scope=namespace.size?new Map([...inherited,...namespace]):inherited
  const [prefix,local]=tag.includes(":")?tag.split(":"):["",tag]
  const node={tag,local,uri:scope.get(prefix)??"",scope,attrs}
  yield {node,parents:stack}
  if(!raw.endsWith("/"))stack.push(node)
 }
 if(stack.length)throw Error(invalid)
}

type OfficeDeclaration={
 directory:string;manifestName:string;namespaces:string[];root:string;list:string;member:string;relationship:string;
 partPattern:RegExp;skipRelationships?:readonly string[]
 invalid:string;incomplete:string;referenceError:string;relationshipError:string;partError:string;unavailable:string;empty:string
}
const presentationDeclaration:OfficeDeclaration={
 directory:"ppt",manifestName:"presentation",namespaces:presentationNamespaces,root:"presentation",list:"sldIdLst",member:"sldId",
 relationship:"slide",partPattern:declaredSlidePart,invalid:"Invalid presentation metadata",incomplete:"Incomplete presentation metadata",
 referenceError:"Invalid presentation slide reference",relationshipError:"Invalid presentation slide relationship",
 partError:"Unsupported presentation slide part",unavailable:"Presentation slide is unavailable",empty:"No slides declared in presentation",
}
const workbookDeclaration:OfficeDeclaration={
 directory:"xl",manifestName:"workbook",namespaces:spreadsheetNamespaces,root:"workbook",list:"sheets",member:"sheet",
 relationship:"worksheet",partPattern:/^xl\/worksheets\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.xml$/,
 skipRelationships:["chartsheet","dialogsheet"],invalid:"Invalid workbook metadata",incomplete:"Incomplete workbook metadata",
 referenceError:"Invalid workbook worksheet reference",relationshipError:"Invalid workbook worksheet relationship",
 partError:"Unsupported workbook worksheet part",unavailable:"Workbook worksheet is unavailable",empty:"No worksheets declared in workbook",
}

async function declaredOfficeParts(bytes:Uint8Array,entries:Entry[],signal:AbortSignal,spec:OfficeDeclaration){
 const manifest=entries.find(entry=>entry.name===spec.directory+"/"+spec.manifestName+".xml")
 const links=entries.find(entry=>entry.name===spec.directory+"/_rels/"+spec.manifestName+".xml.rels")
 // Minimal legacy exports contained only numbered content parts.
 if(!manifest&&!links)return null
 if(!manifest||!links)throw Error(spec.incomplete)
 const [document,relationships]=await Promise.all([manifest,links].map(async entry=>
  decodeOfficeXml(await unpack(bytes,entry,MAX_OFFICE_METADATA,signal))))
 const declared:{id:string;namespace:string}[]=[]
 let foundList=false
 for(const {node,parents} of officeMetadataTags(document,spec.invalid)){
  if(!spec.namespaces.includes(parents[0]?.uri??"")||parents[0]?.local!==spec.root)continue
  if(parents.length===1&&node.local===spec.list&&node.uri===parents[0].uri){
   if(foundList)throw Error(spec.invalid)
   foundList=true
  }
  if(parents.length!==2||parents[1].local!==spec.list||parents[1].uri!==parents[0].uri||
     node.local!==spec.member||node.uri!==parents[0].uri)continue
  const refs=[...node.attrs].flatMap(([key,id])=>{
   const [prefix,field]=key.split(":")
   const namespace=node.scope.get(prefix)
   return field==="id"&&id&&namespace&&officeLinkNamespaces.includes(namespace)?[{id,namespace}]:[]
  })
  if(refs.length!==1)throw Error(spec.referenceError)
  declared.push(refs[0])
 }
 if(!foundList||!declared.length)throw Error(spec.empty)
 const targets=new Map<string,string|null>()
 const limited=declared.slice(0,MAX_OFFICE_TEXT_PARTS)
 const relevant=new Map(limited.map(link=>[link.id,link.namespace]))
 if(relevant.size!==limited.length)throw Error(spec.unavailable)
 for(const {node,parents} of officeMetadataTags(relationships,spec.invalid)){
  if(parents.length!==1||parents[0].local!=="Relationships"||parents[0].uri!==packageLinkNamespace||
     node.local!=="Relationship"||node.uri!==packageLinkNamespace)continue
  const id=node.attrs.get("Id"),target=node.attrs.get("Target"),type=node.attrs.get("Type")
  if(!id||!relevant.has(id))continue
  if(!target||targets.has(id)||(node.attrs.has("TargetMode")&&node.attrs.get("TargetMode")!=="Internal"))
   throw Error(spec.relationshipError)
  if(spec.skipRelationships?.some(kind=>type===relevant.get(id)+"/"+kind)){
   targets.set(id,null)
   continue
  }
  if(type!==relevant.get(id)+"/"+spec.relationship)throw Error(spec.relationshipError)
  const part=target.startsWith("/")?target.slice(1):spec.directory+"/"+target.replace(/^\.\//,"")
  if(!spec.partPattern.test(part))throw Error(spec.partError)
  targets.set(id,part)
 }
 const documentParts=new Map(entries.filter(entry=>spec.partPattern.test(entry.name)).map(entry=>[entry.name,entry]))
 const included=new Set<string>()
 const readable=limited.flatMap(({id})=>{
  const part=targets.get(id),entry=part?documentParts.get(part):null
  if(part===null)return []
  if(!entry||included.has(entry.name))throw Error(spec.unavailable)
  included.add(entry.name)
  return [entry]
 })
 if(!readable.length)throw Error(spec.empty)
 return {entries:readable,clipped:declared.length>limited.length}
}

function imageType(name:string,bytes:Uint8Array){
 const ext=/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()
 if((ext==="jpg"||ext==="jpeg")&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return "image/jpeg"
 if(ext==="png"&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71)return "image/png"
 if(ext==="webp"&&bytes.length>=12){
  // The container signature is binary, not a document to decode as UTF-8.
  const signature=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(signature.getUint32(0)===0x52494646&&signature.getUint32(8)===0x57454250)return "image/webp" // RIFF … WEBP
 }
 return null
}
async function officeTextAndImages(file:File,locale:BriefingLocale,signal:AbortSignal):Promise<{text:string;images:File[];missingWorksheetText:boolean;clipped:boolean}>{
 const format=officeTypes[file.type]
 if(!format||!file.name.toLowerCase().endsWith("."+format.extension))throw Error("Unsupported Office file")
 const bytes=new Uint8Array(await file.arrayBuffer())
 signal.throwIfAborted()
 if(bytes[0]!==80||bytes[1]!==75||bytes[2]!==3||bytes[3]!==4)throw Error("Invalid Office signature")
 const entries=readDirectory(bytes)
 let textEntries=entries.filter(e=>(
  format.extension==="docx"?/^word\/(document|header\d+|footer\d+)\.xml$/.test(e.name):
  format.extension==="pptx"?/^ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml$/.test(e.name):
  /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(e.name)
 ))
 // Slides are the primary briefing. Keep presenter notes after them rather
 // than treating a private reminder as the auto-generated briefing title.
 const notes=(entry:Entry)=>entry.name.startsWith("ppt/notesSlides/")?1:0
 textEntries.sort((a,b)=>notes(a)-notes(b)||a.name.localeCompare(b.name,"en",{numeric:true}))
 let manifestClipped=false
 if(format.extension==="pptx"){
  const declared=await declaredOfficeParts(bytes,entries,signal,presentationDeclaration)
  if(declared){
   manifestClipped=declared.clipped
   textEntries=[...declared.entries,...textEntries.filter(entry=>notes(entry))]
  }
 }else if(format.extension==="xlsx"){
  const declared=await declaredOfficeParts(bytes,entries,signal,workbookDeclaration)
  if(declared){
   manifestClipped=declared.clipped
   textEntries=[...textEntries.filter(entry=>entry.name==="xl/sharedStrings.xml"),...declared.entries]
  }
 }
 if(!textEntries.length)throw Error("No readable Office content")
 const xmlEntries=textEntries.slice(0,MAX_OFFICE_TEXT_PARTS)
 const xmls=new Map<string,string>()
 let total=0
 for(const entry of xmlEntries){
  total+=entry.uncompressed
  if(total>MAX_OFFICE_TOTAL)throw Error("Office text too large")
  const xml=visibleOfficeXml(decodeOfficeXml(await unpack(bytes,entry,MAX_OFFICE_ENTRY,signal)))
  xmls.set(entry.name,format.extension==="xlsx"?normalizeSpreadsheetElementNames(xml):xml)
 }
 // Every shared-string entry occupies one index, even when it is empty.
 const strings=Array.from((xmls.get("xl/sharedStrings.xml")||"").matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g),match=>spreadsheetTextNodes(match[1]??""))
 let text=""
 let missingWorksheetText=false
 let clipped=manifestClipped||textEntries.length>xmlEntries.length
 let consumed=0
 for(const [name,xml] of xmls){
  consumed++
  if(name==="xl/sharedStrings.xml")continue
  text+=(format.extension==="xlsx"?spreadsheetLines(xml,strings,locale,()=>{missingWorksheetText=true}):documentLines(xml))+"\n"
  if(text.length>MAX_TEXT){
   if(consumed<xmls.size)clipped=true
   break
  }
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
 return {text,images,missingWorksheetText,clipped}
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
function cleanBriefingText(raw:string){
 return raw.replace(/\u0000/g,"").replace(/\r\n?/g,"\n").replace(/[\u0001-\u0008\u000b-\u001f\u007f]/g,"").trim()
}
export function briefingDraftFromText(raw:string,filename:string):Pick<BriefingImportResult,"title"|"instructions">{
 return briefingDraftFromCleanText(cleanBriefingText(raw),filename)
}
function briefingDraftFromCleanText(raw:string,filename:string):Pick<BriefingImportResult,"title"|"instructions">{
 const text=boundedText(raw,MAX_TEXT)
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
export async function importBriefingLocally(file:File,locale:BriefingLocale,signal?:AbortSignal):Promise<BriefingImportResult>{
 signal?.throwIfAborted()
 if(!file||file.size<1||file.size>MAX_FILE)throw Error("Briefing must be 20 MB or smaller")
 const original=file
 // Mobile pickers may not know the MIME type. Keep bytes unchanged and still
 // require the existing signature, format and size checks for the chosen reader.
 if(!file.type||file.type==="application/octet-stream"){
  const extension=/\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase()??""
  if(Object.hasOwn(localTypesByExtension,extension))file=new File([file],file.name,{type:localTypesByExtension[extension],lastModified:file.lastModified})
 }else if(/\.csv$/i.test(file.name)&&
  ["application/vnd.ms-excel","text/x-csv","text/comma-separated-values"].includes(file.type)){
  // Spreadsheet pickers sometimes label plain CSV with a legacy Excel MIME.
  // Limit this normalization to CSV and keep the existing strict text decode.
  file=new File([file],file.name,{type:"text/csv",lastModified:file.lastModified})
 }
 let text=""
 let images:File[]=[]
 let missingWorksheetText=false
 let officeTextClipped=false
 if(officeTypes[file.type]){
  const result=await withRequestDeadline(15_000,deadline=>officeTextAndImages(file,locale,deadline),signal)
  text=result.text;images=result.images;missingWorksheetText=result.missingWorksheetText;officeTextClipped=result.clipped
 }else if(file.type==="text/plain"||file.type==="text/csv"){
  if(!/\.(txt|csv)$/i.test(file.name))throw Error("Invalid text extension")
  const decoded=await withRequestDeadline(15_000,async deadline=>{
   const bytes=new Uint8Array(await file.arrayBuffer())
   deadline.throwIfAborted()
   // Excel and other Office apps can export text with an explicit Unicode BOM.
   // Attached text is converted back to UTF-8; content and filename stay intact.
   const encoding=unicodeEncoding(bytes)
   const content=new TextDecoder(encoding,{fatal:true}).decode(bytes)
   if(content.includes("\0"))throw Error("Invalid text file")
   return {content,reencode:encoding!=="utf-8"}
  },signal)
  text=decoded.content
  if(decoded.reencode){
   file=new File([text],file.name,{type:file.type,lastModified:file.lastModified})
   if(file.size>MAX_FILE)throw Error("Briefing must be 20 MB or smaller")
  }
 }else if(["application/pdf","image/png","image/jpeg","image/webp"].includes(file.type)){
  // Cap decoded image memory on mobile for JPEG/PNG/WebP, not just upload bytes.
  const source=file.type==="application/pdf"?file:await imageAsBoundedPng(file,signal)
  const result=await recognizeLocally(source,langs[locale],undefined,undefined,{maxBytes:MAX_FILE,signal})
  text=result.text
 }else throw Error("Unsupported briefing document")
 signal?.throwIfAborted()
 const cleaned=cleanBriefingText(text)
 const draft=briefingDraftFromCleanText(cleaned,file.name)
 const sourceTextClipped=officeTextClipped||cleaned.length>MAX_TEXT
 if(!draft.instructions&&!images.length&&!missingWorksheetText&&!sourceTextClipped)throw Error("No readable briefing text found")
 return {...draft,images,...(sourceTextClipped?{sourceTextClipped:true as const}:{}),...(missingWorksheetText?{missingWorksheetText:true as const}:{}),...(file===original?{}:{normalizedAttachment:file})}
}
