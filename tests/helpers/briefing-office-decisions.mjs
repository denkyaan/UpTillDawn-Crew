import assert from 'node:assert/strict'
import {BriefingZipFixture} from './briefing-zip-fixture.mjs'

const sheetSpace='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const slidesSpace='http://schemas.openxmlformats.org/presentationml/2006/main'
const relSpace='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageSpace='http://schemas.openxmlformats.org/package/2006/relationships'
const mime='application/vnd.openxmlformats-officedocument.'
const slideMime=mime+'presentationml.presentation',sheetMime=mime+'spreadsheetml.sheet'
const relationship=(id,target,kind,mode='')=>`<Relationship Id="${id}" Target="${target}" Type="${relSpace}/${kind}" ${mode}/>`
const links=items=>`<Relationships xmlns="${packageSpace}">${items.join('')}</Relationships>`
const workbook=items=>`<workbook xmlns="${sheetSpace}" xmlns:rel="${relSpace}"><sheets>${items.join('')}</sheets></workbook>`
async function office(zip,name,type,compression='DEFLATE'){
 return new File([await zip.generateAsync({type:'uint8array',compression})],name,{type})
}

export function registerBriefingOfficeDecisions(test,importBriefing){
 test('local Word briefings keep visible styled lines, tabs and literal characters in both Unicode encodings',async()=>{
  const mimeType=mime+'wordprocessingml.document'
  const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const body=`<?xml version="1.0"?><document xmlns="${ns}" xmlns:other="urn:editor"><body>
    <p/><p><t>Opening crew</t></p><!-- <p><t>Editorial note</t></p> -->
    <p><t>Entrée &amp; badge</t><tab/><t>18 h</t><cr></cr><t>Key &#x1F511;&#13;Room</t>
     <t/><other:t>not visible</other:t><t>&lt;Zone&gt;&#1;&#xD800;&#x1000000;&#x9;OK</t></p>
  </body></document>`
  for(const encoding of ['utf8','utf16le','utf16be']){
   let contents=Buffer.from(body,'utf8')
   if(encoding!=='utf8'){
    const utf=Buffer.from(body,'utf16le')
    contents=encoding==='utf16le'?Buffer.concat([Buffer.of(0xff,0xfe),utf]):Buffer.concat([Buffer.of(0xfe,0xff),utf.swap16()])
   }
   const zip=new BriefingZipFixture().file('word/document.xml',contents)
   const result=await importBriefing(await office(zip,'crew.docx',mimeType),'fr')
   assert.deepEqual(result,{title:'Opening crew',instructions:'Opening crew\nEntrée & badge\t18 h\nKey 🔑\nRoom<Zone>\tOK',images:[]})
  }
 })
 test('legacy worksheet discovery shares the same resource budget as declared workbooks',async()=>{
  const zip=new BriefingZipFixture()
  for(let i=1;i<=100;i++){
   const name='sheet'+i+'.xml'
   zip.file('xl/worksheets/'+name,`<worksheet xmlns="${sheetSpace}"><sheetData><row><c t="s"><v>${i===99?1:i===100?2:0}</v></c></row></sheetData></worksheet>`)
  }
  zip.file('xl/sharedStrings.xml',`<sst xmlns="${sheetSpace}"><si><t>Opening routine</t></si><si><t>Last handover</t></si><si><t>Past supported limit</t></si></sst>`)
  const result=await importBriefing(await office(zip,'crew.xlsx',sheetMime),'en')
  const rows=result.instructions.split('\n')
  assert.equal(rows.length,99)
  assert.equal(rows[0],'Opening routine')
  assert.equal(rows.at(-1),'Last handover')
  assert.equal(result.sourceTextClipped,true,'an incomplete workbook must not replace the authored briefing')
  assert.ok(!result.instructions.includes('Past supported limit'))
 })
 test('declared presentations distinguish complete from partial briefing previews at the part limit',async()=>{
  for(const size of [100,101]){
   const order=[],entries=[],zip=new BriefingZipFixture()
   for(let i=1;i<=size;i++){
    order.push('<p:sldId rel:id="slide'+i+'"/>')
    entries.push(relationship('slide'+i,'slides/slide'+i+'.xml','slide'))
    zip.file('ppt/slides/slide'+i+'.xml','<a:p><a:t>Step '+i+'</a:t></a:p>')
   }
   zip.file('ppt/presentation.xml','<p:presentation xmlns:p="'+slidesSpace+'" xmlns:rel="'+relSpace+'"><p:sldIdLst>'+order.join('')+'</p:sldIdLst></p:presentation>')
   zip.file('ppt/_rels/presentation.xml.rels',links(entries))
   const result=await importBriefing(await office(zip,'crew.pptx',slideMime),'en')
   assert.equal(result.sourceTextClipped,size>100?true:undefined)
   assert.equal(result.instructions.split('\n').at(-1),'Step 100')
  }
 })
 test('Word form boundaries retain a complete exact-length briefing or warn when text remains in the next part',async()=>{
  const mimeType=mime+'wordprocessingml.document'
  const first='X'.repeat(25000)
  for(const later of [false,true]){
   const zip=new BriefingZipFixture().file('word/document.xml','<w:document><w:p><w:t>'+first+'</w:t></w:p></w:document>')
   if(later)zip.file('word/footer1.xml','<w:ftr><w:p><w:t>Emergency phone number</w:t></w:p></w:ftr>')
   const result=await importBriefing(await office(zip,'crew.docx',mimeType),'en')
   assert.equal(result.instructions.length,25000)
   assert.equal(result.sourceTextClipped,later?true:undefined)
  }
 })
 test('briefing workbook accepts named worksheets and skips a chart or dialog sheet before crew content',async()=>{
  const zip=new BriefingZipFixture().file('xl/workbook.xml',workbook([
   '<sheet rel:id="chart"/>','<sheet rel:id="dialog"/>','<sheet rel:id="items"/>',
  ])).file('xl/_rels/workbook.xml.rels',links([
   relationship('chart','chartsheets/chart1.xml','chartsheet'),
   relationship('dialog','dialogsheets/dialog1.xml','dialogsheet'),
   relationship('items','/xl/worksheets/doorPlan.xml','worksheet','TargetMode="Internal"'),
  ])).file('xl/worksheets/doorPlan.xml',`<worksheet xmlns="${sheetSpace}"><sheetData>
   <row/><row><c t="inlineStr"><is><rPh><t>hidden</t></rPh><t>Entrée équipe</t></is></c>
   <c t="b"><v>0</v></c><c t="b"><v>1</v></c></row></sheetData></worksheet>`)
  const file=await office(zip,'doors.xlsx',sheetMime,'STORE')
  const result=await importBriefing(file,'fr')
  assert.equal(result.instructions,'Entrée équipe | FAUX | VRAI')
 })
 test('shared worksheet values keep empty formatted cells but flags incomplete referenced briefing text',async t=>{
  const sheet=(cells, shared)=>{
   const zip=new BriefingZipFixture().file('xl/worksheets/sheet1.xml',
    `<worksheet xmlns="${sheetSpace}"><sheetData><row><c t="inlineStr"><is><t>Opening crew</t></is></c>${cells}</row></sheetData></worksheet>`)
   if(shared!==null)zip.file('xl/sharedStrings.xml',`<sst xmlns="${sheetSpace}">${shared}</sst>`)
   return office(zip,'crew.xlsx',sheetMime)
  }
  const dictionary='<si><t>Check badges</t></si><si/><si><t>Close doors</t></si>'
  for(const [locale,positive,negative] of [['nl','WAAR','ONWAAR'],['fr','VRAI','FAUX'],['en','TRUE','FALSE'],['de','WAHR','FALSCH']]){
   const file=await sheet('<c t="s"/><c t="s"><v> </v></c><c t="s"><v>0</v></c><c t="s"><v>1</v></c><c t="s"><v>2</v></c><c t="b"><v>1</v></c><c t="b"><v>0</v></c>',dictionary)
   const result=await importBriefing(file,locale)
   assert.equal(result.instructions,`Opening crew | Check badges | Close doors | ${positive} | ${negative}`)
  }
  for(const [label,index,strings] of [['missing dictionary','0',null],['invalid index','1.5',dictionary],['missing entry','3',dictionary]]){
   await t.test(label,async()=>{
    const file=await sheet(`<c t="s"><v>${index}</v></c>`,strings)
    assert.deepEqual(await importBriefing(file,'en'),{title:'Opening crew',instructions:'Opening crew',images:[],missingWorksheetText:true})
   })
  }
 })
 test('briefing presentation recovers declared slide order, literal text and paired soft breaks',async()=>{
  const deck=`<p:presentation xmlns:p="${slidesSpace}" xmlns:link="${relSpace}"><p:sldIdLst>
   <p:sldId link:id="second"/><p:sldId link:id="first"/></p:sldIdLst></p:presentation>`
  const a='http://purl.oclc.org/ooxml/drawingml/main'
  const first=`<x:p xmlns:x="${a}"><x:t>Debrief &#88; &#x1F9F0;</x:t></x:p>`
  const second=`<x:p xmlns:x="${a}"><x:t><![CDATA[Entry <A> & B]]></x:t><x:br></x:br><x:t>Brief at 17h</x:t></x:p>`
  const zip=new BriefingZipFixture().file('ppt/presentation.xml',deck).file('ppt/_rels/presentation.xml.rels',links([
   relationship('first','slides/slide1.xml','slide'),relationship('second','./slides/opening.xml','slide'),
  ])).file('ppt/slides/slide1.xml',first).file('ppt/slides/opening.xml',Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from(second,'utf16le')]))
  const result=await importBriefing(await office(zip,'doors.pptx',slideMime),'en')
  assert.equal(result.title,'Entry <A> & B')
  assert.equal(result.instructions,'Entry <A> & B\nBrief at 17h\nDebrief X 🧰')
 })
}

export function registerBriefingCsvPickerDecisions(test,importBriefing){
 test('briefing CSVs from spreadsheet pickers preserve the attachment without treating binary Excel workbooks as CSV',async()=>{
  const text='Équipe,Relève\r\nEntrée,21h'
  const nativeType='application/vnd.ms-excel'
  for(const [name,type] of [['Relève.CSV',nativeType],['Relève.csv','text/x-csv'],['Relève.csv','text/comma-separated-values']]){
   const file=new File([text],name,{type,lastModified:5000})
   const result=await importBriefing(file,'fr')
   assert.equal(result.title,'Équipe,Relève')
   assert.equal(result.instructions,'Équipe,Relève\nEntrée,21h')
   assert.deepEqual([result.normalizedAttachment.name,result.normalizedAttachment.type,result.normalizedAttachment.lastModified],[name,'text/csv',5000])
   assert.equal(await result.normalizedAttachment.text(),text)
  }
  await assert.rejects(importBriefing(new File([text],'crew.xls',{type:nativeType}),'en'),/Unsupported briefing document/)
  await assert.rejects(importBriefing(new File([Uint8Array.of(0xd0,0xcf,0x11,0xe0)],'crew.csv',{type:nativeType}),'en'),TypeError)
 })
}
