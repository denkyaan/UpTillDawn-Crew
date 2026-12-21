import test from "node:test"
import assert from "node:assert/strict"
import {deflateRawSync} from "node:zlib"
import {readFileSync} from "node:fs"
import {briefingDraftFromText,importBriefingLocally} from "../lib/briefing-local-import.ts"

const read=(path)=>readFileSync(new URL("../"+path,import.meta.url),"utf8")
const types={
 docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
 pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation",
 xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}
function makeZip(files,{stored=false}={}){
 const local=[],central=[]
 let offset=0
 for(const [name,source] of files){
  const filename=Buffer.from(name)
  const uncompressed=Buffer.from(source)
  const compressed=stored?uncompressed:deflateRawSync(uncompressed)
  const header=Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50,0)
  header.writeUInt16LE(20,4)
  header.writeUInt16LE(stored?0:8,8)
  header.writeUInt32LE(compressed.length,18)
  header.writeUInt32LE(uncompressed.length,22)
  header.writeUInt16LE(filename.length,26)
  local.push(header,filename,compressed)
  const entry=Buffer.alloc(46)
  entry.writeUInt32LE(0x02014b50,0)
  entry.writeUInt16LE(20,4)
  entry.writeUInt16LE(20,6)
  entry.writeUInt16LE(stored?0:8,10)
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
const office=(name,mime,parts)=>new File([makeZip(parts)],name,{type:mime})

test("office DOCX text + embedded image are extracted on the device without server APIs",async()=>{
 const file=office("crew.docx",types.docx,[
  ["word/document.xml",'<w:document><w:p><w:t>Crewbriefing</w:t></w:p><w:p><w:t>Event: Up &amp; Down</w:t></w:p></w:document>'],
  ["word/media/logo.png",Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0])],
 ])
 const result=await importBriefingLocally(file,"nl")
 assert.equal(result.title,"Crewbriefing")
 assert.match(result.instructions,/Event: Up & Down/)
 assert.equal(result.images.length,1)
 assert.equal(result.images[0].type,"image/png")
})

test("PPTX slide text and XLSX shared strings remain readable without an API key",async()=>{
 const pptx=office("slides.pptx",types.pptx,[
  ["ppt/slides/slide1.xml",'<p:sld><a:p><a:t>Briefing for volunteers</a:t></a:p><a:p><a:t>Doors open 19:00</a:t></a:p></p:sld>']
 ])
 const slides=await importBriefingLocally(pptx,"en")
 assert.match(slides.instructions,/Doors open 19:00/)
 const xlsx=office("roster.xlsx",types.xlsx,[
  ["xl/sharedStrings.xml",'<sst><si><t>Volunteers</t></si><si><t>Entrance</t></si></sst>'],
  ["xl/worksheets/sheet1.xml",'<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c><c><v>20</v></c></row></sheetData></worksheet>']
 ])
 const sheets=await importBriefingLocally(xlsx,"en")
 assert.match(sheets.instructions,/Volunteers \| Entrance \| 20/)
})

test("XLSX briefing skips empty or non-integer shared cells without inventing roster entries",async()=>{
 const xlsx=office("roster.xlsx",types.xlsx,[
  ["xl/sharedStrings.xml",'<sst><si><t>Inkom</t></si><si><t>Backstage</t></si></sst>'],
  ["xl/worksheets/sheet1.xml",'<worksheet><sheetData><row><c t="s"><v> 0 </v></c><c t="s"><v> </v></c><c t="s"/><c t="s"><v>0.0</v></c><c t="s"><v>9</v></c><c t="s"><v>1</v></c><c t="inlineStr"><is><t>19:00</t></is></c><c><v>0</v></c></row></sheetData></worksheet>']
 ])
 assert.deepEqual(await importBriefingLocally(xlsx,"nl"),{
  title:"Inkom | Backstage | 19:00 | 0",instructions:"Inkom | Backstage | 19:00 | 0",images:[],missingWorksheetText:true
 })
})

test("document import rejects incorrect Office signatures and keeps source text intact",async()=>{
 await assert.rejects(importBriefingLocally(new File(["not a zip"],"x.docx",{type:types.docx}),"nl"),/Invalid Office signature/)
 await assert.rejects(importBriefingLocally(new File(["hello"],"unsafe.exe",{type:"text/plain"}),"nl"),/Invalid text extension/)
 const result=briefingDraftFromText("  Inkom briefing\r\nVerplicht check-in\nBel verantwoordelijke","x.txt")
 assert.equal(result.title,"Inkom briefing")
 assert.match(result.instructions,/Verplicht check-in/)
 assert.match(result.instructions,/Bel verantwoordelijke/)
})

test("briefing import is browser-local and legacy paid fallback is explicitly disabled by default",()=>{
 const client=read("components/crew/briefing-analysis-fields.tsx")
 const engine=read("lib/briefing-local-import.ts")
 const legacy=read("app/api/briefing-analyze/route.ts")
 assert.match(client,/importBriefingLocally\(file,locale,current\.signal\)/)
 assert.doesNotMatch(client,/fetch\(['"]\/api\/briefing-(?:analyze|extract-media)/)
 assert.doesNotMatch(engine,/fetch\(|api\.openai\.com|api\.cloudmersive\.com/)
 assert.match(legacy,/UPT_ENABLE_EXTERNAL_BRIEFING_AI!=="true"/)
 assert.match(client,/<OfflineOcrPrepButton locale=\{locale\}\/>/)
})

test("offline OCR prefetch is same-origin and shares the service worker cache",()=>{
 const cache=read("lib/offline-ocr-precache.ts")
 const worker=read("public/sw.js")
 const invoice=read("components/administration/local-document-ocr-preview.tsx")
 assert.match(cache,/uptilldawn-ocr-v1/)
 assert.match(cache,/\/vendor\/ocr\//)
 assert.match(cache,/new File|cache\.put\(url,response\)/)
 assert.match(worker,/LOCAL_OCR_CACHE='uptilldawn-ocr-v1'/)
 assert.match(invoice,/<OfflineOcrPrepButton locale=\{locale\}\/>/)
 assert.doesNotMatch(cache,/cdn\.|https?:\/\//)
})

test("address search is opt-in and coordinates can be entered without a provider",()=>{
 const fields=read("components/events/geoapify-place-fields.tsx")
 assert.match(fields,/useState\(false\)/)
 assert.match(fields,/!onlineLookup\|\|!focused/)
 assert.match(fields,/checked=\{onlineLookup\}/)
 for(const coordinate of ["latitude","longitude"])assert.match(fields,new RegExp('name="'+coordinate+'"'))
})

test("malware quarantine, external payment delivery and production boundaries are not bypassed",()=>{
 const scan=read("supabase/functions/malware-scan/index.ts")
 const deploy=read(".github/workflows/deploy-main.yml")
 assert.match(scan,/scanner_unconfigured/)
 assert.match(scan,/scanner_indeterminate/)
 assert.match(scan,/CleanResult/)
 assert.doesNotMatch(deploy,/wrangler deploy --config wrangler\.jsonc/)
})


const png=Buffer.from([137,80,78,71,13,10,26,10])
const jpg=Buffer.from([255,216,255])
const webp=Buffer.from('RIFF0000WEBP')
test("ordinary stored DOCX entries, media types and missing optional image previews retain the text",async()=>{
 const parts=[
  ["word/document.xml",'<w:document><w:t>Bar &#x1F374; briefing</w:t><w:t> &lt; &gt; &quot; &apos; &#31;</w:t></w:document>'],
  ["word/footer1.xml",'<w:p><w:t>End of briefing</w:t></w:p>'],
  ["word/media/false.png",Buffer.from('Not an image')],
  ["word/media/été.jpg",jpg],
  ["word/media/tile.png",png],
  ["word/media/tile.webp",webp],
 ]
 const file=new File([makeZip(parts,{stored:true})],"crew.docx",{type:types.docx})
 const r=await importBriefingLocally(file,"fr")
 assert.match(r.title,/Bar 🍴 briefing/)
 assert.match(r.instructions,/ < > "/)
 assert.equal(r.instructions.includes(String.fromCharCode(31)),false)
 assert.match(r.instructions,/End of briefing/)
 assert.deepEqual(r.images.map(x=>[x.name,x.type]),[["_t_.jpg","image/jpeg"],["tile.png","image/png"],["tile.webp","image/webp"]])
})

test("offline workbook preserves inline text and still extracts other cells when a shared value is missing",async()=>{
 const file=office("crew.xlsx",types.xlsx,[
  ["xl/worksheets/sheet10.xml",'<worksheet><row><c t="inlineStr"><is><t>Last shift</t></is></c><c><v>20</v></c></row></worksheet>'],
  ["xl/worksheets/sheet2.xml",'<worksheet><row><c t="s"><v>99</v></c><c t="inlineStr"><is><t>First shift</t></is></c><c></c></row></worksheet>'],
 ])
 const r=await importBriefingLocally(file,"de")
 assert.equal(r.title,"First shift")
 assert.equal(r.instructions,"First shift\nLast shift | 20")
 assert.equal(r.missingWorksheetText,true)
})

test("a plain-text briefing cleans line breaks and uses a readable title when the first row is too short",async()=>{
 const draft=await importBriefingLocally(new File(["A\rEerste ronde\r\nTweede ronde"],"avond_shift.txt",{type:"text/plain"}),"nl")
 assert.deepEqual(draft,{title:"avond shift",instructions:"A\nEerste ronde\nTweede ronde",images:[]})
 assert.deepEqual(briefingDraftFromText("   ",".csv"),{title:"",instructions:""})
 assert.equal(briefingDraftFromText("A","_.csv").title,"Crewbriefing")
})

test("unsupported, empty and unreadable briefings are rejected before creating a draft",async()=>{
 const plain=(body,name="x.txt")=>new File([body],name,{type:"text/plain"})
 for(const [file,message] of [
  [plain(""),/20 MB/],
  [plain(" \n "),/No readable briefing text/],
  [plain(Uint8Array.from([0,2,3])),/Invalid text file/],
  [new File(["notes"],"notes.rtf",{type:"application/rtf"}),/Unsupported briefing document/],
  [office("wrong.txt",types.docx,[["word/document.xml","hello"]]),/Unsupported Office file/],
  [office("no-text.docx",types.docx,[["word/media/logo.png",png]]),/No readable Office content/],
  [new File(["not a PNG"],"image.png",{type:"image/png"}),/Invalid image signature/],
  [new File(["not a JPEG"],"image.jpg",{type:"image/jpeg"}),/Invalid image signature/],
  [new File(["not a WebP"],"image.webp",{type:"image/webp"}),/Invalid image signature/],
 ]){
  await assert.rejects(importBriefingLocally(file,"en"),message)
 }
})

test("an interrupted Office copy is rejected, and the complete copy imports on retry",async()=>{
 const parts=[["word/document.xml","<w:p><w:t>Stage handover</w:t></w:p>"]]
 const full=makeZip(parts)
 const truncated=new File([full.subarray(0,-12)],"handover.docx",{type:types.docx})
 await assert.rejects(importBriefingLocally(truncated,"en"),{message:"Invalid Office ZIP directory"})
 const complete=new File([full],"handover.DOCX",{lastModified:123})
 const draft=await importBriefingLocally(complete,"en")
 assert.equal(draft.title,"Stage handover")
 assert.equal(draft.instructions,"Stage handover")
 assert.deepEqual(draft.images,[])
 assert.equal(draft.normalizedAttachment.type,types.docx)
 assert.equal(draft.normalizedAttachment.lastModified,123)
 assert.deepEqual(Buffer.from(await draft.normalizedAttachment.arrayBuffer()),full)
})

test("a broken embedded preview does not suppress valid Word text or later healthy previews",async()=>{
 const badWebp=Buffer.from([255,0,0,0,0,0,0,0,87,69,66,80])
 const file=office("handover.docx",types.docx,[
  ["word/document.xml","<w:p><w:t>Stage handover</w:t></w:p>"],
  ["word/media/copy.webp",badWebp],
  ["word/media/entrance.png",png],
 ])
 const result=await importBriefingLocally(file,"en")
 assert.equal(result.instructions,"Stage handover")
 assert.deepEqual(result.images.map(image=>image.name),["entrance.png"])
})

test("a Word draft with more previews than can be attached keeps the first five and the instructions",async()=>{
 const file=office("route.docx",types.docx,[
  ["word/document.xml","<w:p><w:t>Entrance procedure</w:t></w:p>"],
  ...Array.from({length:6},(_,i)=>["word/media/map"+(i+1)+".png",png]),
 ])
 const result=await importBriefingLocally(file,"nl")
 assert.equal(result.instructions,"Entrance procedure")
 assert.deepEqual(result.images.map(image=>image.name),["map1.png","map2.png","map3.png","map4.png","map5.png"])
})

test("the workbook drops empty rows and can still recover inline text and literal values",async()=>{
 const file=office("roster.xlsx",types.xlsx,[
  ["xl/worksheets/sheet1.xml",'<worksheet><row><c t="s"></c><c><v></v></c></row><row><c t="inlineStr"><is><t>Stage crew</t></is></c><c><v>Room &amp; bar</v></c></row></worksheet>'],
 ])
 assert.deepEqual(await importBriefingLocally(file,"en"),{
  title:"Stage crew | Room & bar",instructions:"Stage crew | Room & bar",images:[],
 })
})

test("a long briefing remains editable without an unwieldy title",async()=>{
 const lines=["A".repeat(26_000),"Last note outside the draft"]
 const source=office("Shift_guide.docx",types.docx,[
  ["word/document.xml","<w:p><w:t>"+lines[0]+"</w:t></w:p>"],
  ["word/footer1.xml","<w:p><w:t>"+lines[1]+"</w:t></w:p>"],
 ])
 const result=await importBriefingLocally(source,"nl")
 assert.equal(result.title,"Shift guide")
 assert.equal(result.instructions,"A".repeat(25_000))
 assert.deepEqual(result.images,[])
})

test("a cancelled plain-file selection never reads bytes; a new UTF-8 CSV still imports",async()=>{
 const controller=new AbortController()
 controller.abort()
 const source=new File(["Old shift"],"previous.csv",{type:"text/csv"})
 source.arrayBuffer=()=>assert.fail("cancelled selection must not be read")
 await assert.rejects(importBriefingLocally(source,"en",controller.signal),{name:"AbortError"})
 await assert.rejects(importBriefingLocally(new File([Uint8Array.of(0xff)],"older.csv",{type:"text/csv"}),"en"),{name:"TypeError"})
 assert.deepEqual(await importBriefingLocally(new File(["Nieuwe ploeg\r\nInkom;19:00"],"rooster.csv",{type:"text/csv"}),"nl"),{
  title:"Nieuwe ploeg",instructions:"Nieuwe ploeg\nInkom;19:00",images:[],
 })
})

test('image-only Word instructions keep the embedded map without inventing draft text',async()=>{
 const source=office("map.docx",types.docx,[
  ["word/document.xml",'<w:document><w:p><w:r><w:drawing/></w:r></w:p></w:document>'],
  ["word/media/entrance.png",png],
 ])
 const result=await importBriefingLocally(source,"nl")
 assert.equal(result.title,"")
 assert.equal(result.instructions,"")
 assert.deepEqual(result.images.map(image=>image.name),["entrance.png"])
 assert.deepEqual(Buffer.from(await result.images[0].arrayBuffer()),png)
})

test('normal presentation speaker notes and plain-text drafts preserve accented checklist details',async()=>{
 const source=office("briefing.pptx",types.pptx,[
  ["ppt/notesSlides/notesSlide1.xml",'<p:notes><a:p><a:t>Rassemblement : café &amp; entrée</a:t></a:p></p:notes>'],
  ["ppt/slides/slide1.xml",'<p:sld><a:p><a:t>Équipe de nuit</a:t></a:p></p:sld>'],
  ["ppt/slides/slide2.xml",'<p:sld><a:p><a:t>   </a:t></a:p><a:p><a:t>Consignes du vestiaire</a:t></a:p></p:sld>'],
 ])
 const result=await importBriefingLocally(source,"fr")
 // The on-screen slide is the heading; speaker notes still follow the slides.
 assert.deepEqual(result,{title:"Équipe de nuit",
  instructions:"Équipe de nuit\nConsignes du vestiaire\nRassemblement : café & entrée",images:[]})
 await assert.rejects(importBriefingLocally(new File(["Consignes"],"clipboard",{type:"application/octet-stream"}),"fr"),/Unsupported briefing document/)
 const restored=await importBriefingLocally(new File(["Consignes\rArrivée : 18 h"],"clipboard.txt",{type:"application/octet-stream"}),"fr")
 assert.equal(restored.instructions,"Consignes\nArrivée : 18 h")
 assert.equal(restored.normalizedAttachment.type,"text/plain")
})

test('offline worksheet preview ignores a blank first sheet and keeps later valid shared and inline cells',async()=>{
 const source=office('Volunteer roster.xlsx',types.xlsx,[
  ['xl/worksheets/sheet1.xml','<worksheet><sheetData/></worksheet>'],
  ['xl/worksheets/sheet2.xml','<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="inlineStr"><is><t>Entrée &amp; vestiaire</t></is></c></row></sheetData></worksheet>'],
  ['xl/sharedStrings.xml','<sst><si><t>Équipe soir</t></si></sst>'],
 ])
 assert.deepEqual(await importBriefingLocally(source,'fr'),{
  title:'Équipe soir | Entrée & vestiaire',instructions:'Équipe soir | Entrée & vestiaire',images:[],
 })
 const blank=office('Blank template.xlsx',types.xlsx,[['xl/worksheets/sheet1.xml','<worksheet><sheetData/></worksheet>']])
 await assert.rejects(importBriefingLocally(blank,'fr'),/No readable briefing text found/)
})

test('incomplete Office saves and accidental filename changes do not replace a usable offline draft',async()=>{
 const document='<w:document><w:p><w:t>Stage handover</w:t></w:p><w:p><w:t>Radio on channel 2</w:t></w:p></w:document>'
 const valid=makeZip([['word/document.xml',document]])
 const incomplete=new File([valid.subarray(0,valid.length-22)],'Shift.docx',{type:types.docx})
 await assert.rejects(importBriefingLocally(incomplete,'en'),/Invalid Office ZIP directory/)
 const renamed=new File([valid],'Shift-copy.xlsx',{type:types.docx})
 await assert.rejects(importBriefingLocally(renamed,'en'),/Unsupported Office file/)
 assert.deepEqual(await importBriefingLocally(new File([valid],'Shift.docx',{type:types.docx}),'en'),{
  title:'Stage handover',instructions:'Stage handover\nRadio on channel 2',images:[],
 })
})

test('damaged optional Office map does not discard readable briefing text or the succeeding usable image',async()=>{
 const source=office('Door briefing.docx',types.docx,[
  ['word/document.xml','<w:document><w:p><w:t>Door briefing</w:t></w:p><w:p><w:t>Bring the visitor list</w:t></w:p></w:document>'],
  ['word/media/incomplete-map.webp',Buffer.from([0xff,0xff])],
  ['word/media/door-map.png',png],
 ])
 const result=await importBriefingLocally(source,'en')
 assert.equal(result.title,'Door briefing')
 assert.equal(result.instructions,'Door briefing\nBring the visitor list')
 assert.deepEqual(result.images.map(image=>image.name),['door-map.png'])
 assert.deepEqual(Buffer.from(await result.images[0].arrayBuffer()),png)
})

test('closing the offline document picker during a read cancels that selection; a fresh file can still be imported',async()=>{
 const started=Promise.withResolvers(),pending=Promise.withResolvers()
 const abort=new AbortController()
 const source=office('Old draft.docx',types.docx,[['word/document.xml','<w:p><w:t>Old fixture briefing</w:t></w:p>']])
 const originalRead=source.arrayBuffer.bind(source)
 source.arrayBuffer=()=>{started.resolve();return pending.promise}
 const cancelled=importBriefingLocally(source,'nl',abort.signal)
 await started.promise
 abort.abort()
 await assert.rejects(cancelled,{name:'AbortError'})
 pending.resolve(await originalRead())
 const correct=new File(['Nieuwe briefing\nVerzamel om 19 uur.'],'staff.txt',{type:'text/plain'})
 assert.deepEqual(await importBriefingLocally(correct,'nl'),{
  title:'Nieuwe briefing',instructions:'Nieuwe briefing\nVerzamel om 19 uur.',images:[],
 })
})

test('empty Word and PowerPoint text runs do not appear in imported briefing instructions',async()=>{
 for(const [name,type,path,para,run] of [
  ['crew.docx',types.docx,'word/document.xml','w:p','w:t'],
  ['crew.pptx',types.pptx,'ppt/slides/slide1.xml','a:p','a:t'],
 ]){
  const first='<'+para+'/><'+para+'><'+run+'/><'+run+'>Briefing information</'+run+'></'+para+'>'
  const second='<'+para+'><'+run+'>Bring a </'+run+'><'+run+' xml:space="preserve" /><'+run+'>radio &amp; badge</'+run+'></'+para+'>'
  const result=await importBriefingLocally(office(name,type,[[path,first+second]]),'en')
  assert.equal(result.title,'Briefing information')
  assert.equal(result.instructions,'Briefing information\nBring a radio & badge')
 }
})

test('Excel shared text keeps exact indices after empty entries and rows',async t=>{
 const expected='Collect crew passes | Bring the radio\nLast note | 2'
 for(const [name,empty] of [['short','<si/>'],['attributes','<si ><t/></si>'],['full','<si></si>']]){
  await t.test(name,async()=>{
   const sheet='<worksheet><sheetData><row r="1"/><row r="2"><c r="A2" t="s"><v>0</v></c>'+
    '<c r="B2" t="s"><v>1</v></c><c r="C2" t="s"><v>2</v></c></row>'+
    '<row r="3" /><row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4"><v>2</v></c></row></sheetData></worksheet>'
   const strings='<sst>'+empty+'<si><t>Collect crew passes</t></si><si><t>Bring the radio</t></si><si><t>Last note</t></si></sst>'
   const draft=await importBriefingLocally(office('crew.xlsx',types.xlsx,[
    ['xl/sharedStrings.xml',strings],['xl/worksheets/sheet1.xml',sheet],
   ]),'en')
   assert.equal(draft.title,'Collect crew passes | Bring the radio')
   assert.equal(draft.instructions,expected)
  })
 }
})

test('namespaced Excel columns and rich shared strings retain the same briefing instructions',async()=>{
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
 const sheet='<s:worksheet xmlns:s="'+ns+'"><s:sheetData><s:row r="2">'+
  '<s:c r="A2" t="s"><s:v>0</s:v></s:c><s:c r="B2" t="inlineStr"><s:is><s:t>Keep exits clear</s:t></s:is></s:c>'+
  '</s:row><s:row r="3"><s:c r="A3" t="s"><s:v>1</s:v></s:c></s:row></s:sheetData></s:worksheet>'
 const strings='<x:sst xmlns:x="'+ns+'"><x:si><x:r><x:t>Evening </x:t></x:r><x:r><x:t>crew</x:t></x:r></x:si>'+
  '<x:si><x:t>Leave at 22:00</x:t></x:si></x:sst>'
 const file=office('night.xlsx',types.xlsx,[['xl/worksheets/sheet1.xml',sheet],['xl/sharedStrings.xml',strings]])
 const result=await importBriefingLocally(file,'nl')
 assert.equal(result.title,'Evening crew | Keep exits clear')
 assert.equal(result.instructions,'Evening crew | Keep exits clear\nLeave at 22:00')
})

test('XLSX briefing preserves shared and inline cells with ordinary XML attribute spacing and quoting',async()=>{
 const source=office('fixture.xlsx',types.xlsx,[
  ['xl/sharedStrings.xml','<sst><si><t>Équipe soir</t></si></sst>'],
  ['xl/worksheets/sheet1.xml',`<worksheet><sheetData>
   <row><c r="A1" t = 's'><v>0</v></c></row>
   <row><c r="A2" t = "inlineStr"><is><t>Ingang noord</t></is></c><c r="B2"><v>18</v></c></row>
  </sheetData></worksheet>`],
 ])
 const result=await importBriefingLocally(source,'fr')
 assert.equal(result.title,'Équipe soir')
 assert.equal(result.instructions,'Équipe soir\nIngang noord | 18')
})

test('Word briefing preserves XML tab and line-break character references like run breaks',async()=>{
 const source=office('fixture.docx',types.docx,[
  ['word/document.xml','<w:document><w:p><w:r><w:t>Bar briefing&#10;Cola&#9;2&#13;Water&#xA;3</w:t></w:r></w:p></w:document>'],
 ])
 assert.equal((await importBriefingLocally(source,'nl')).instructions,'Bar briefing\nCola\t2\nWater\n3')
})

test('briefing title and body limits do not split an emoji at the last available position',()=>{
 const name='x'.repeat(119)+'🧃.txt'
 const raw='Start\n'+'a'.repeat(24993)+'🎧'
 assert.equal(briefingDraftFromText(raw,'fallback.txt').instructions,'Start\n'+'a'.repeat(24993))
 const {title}=briefingDraftFromText('A\nReady',name)
 assert.equal(title,'x'.repeat(119))
 assert.ok(title.isWellFormed())
})
