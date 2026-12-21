import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {guestlistDeclaredWorksheetRows,guestlistLiteralWorksheetRows,nativeGuestlistImport,nativeGuestlistXlsx} from '../modern/src/api/native-original-guestlist.ts'

const requireFromExcel=createRequire(createRequire(import.meta.url).resolve('exceljs'))
const Zip=requireFromExcel('jszip')
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const cells=(...values)=>values.map((value,i)=>`<c r="${String.fromCharCode(65+i)}1" t="inlineStr"><is><t>${value}</t></is></c>`).join('')
const header='<row r="1">'+cells('Naam','Type','Plaatsen','Notitie','Drank','Backstage')+'</row>'
const worksheet=rows=>'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+rows+'</sheetData></worksheet>'
const sheetNs='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const officeNs='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageNs='http://schemas.openxmlformats.org/package/2006/relationships'
const workbookXml=`<workbook xmlns="${sheetNs}" xmlns:r="${officeNs}"><sheets><sheet name="Gasten" r:id="crewSheet"/></sheets></workbook>`
const links=target=>`<Relationships xmlns="${packageNs}"><Relationship Id="printSheet" Type="${officeNs}/worksheet" Target="worksheets/other.xml"/><Relationship Id="crewSheet" Type="${officeNs}/worksheet" Target="${target}"/></Relationships>`
async function workbook({sheet,shared,main=workbookXml,relations=main===null?undefined:links('worksheets/sheet1.xml'),custom=false,compression='DEFLATE'}={}){
 const zip=new Zip()
 if(main!==null)zip.file('xl/workbook.xml',main)
 if(relations!==undefined)zip.file('xl/_rels/workbook.xml.rels',relations)
 if(sheet!==undefined)zip.file(custom?'xl/worksheets/lijst.xml':'xl/worksheets/sheet1.xml',sheet)
 if(custom)zip.file('xl/worksheets/sheet1.xml',worksheet(header+'<row>'+cells('Niet de eerste gast')+'</row>'))
 if(shared!==undefined)zip.file('xl/sharedStrings.xml',shared)
 return new File([await zip.generateAsync({type:'uint8array',compression})],'gasten.xlsx',{type:mime})
}

const artist={name:'Zöe & Jules <live>',type:'artist',spots:'3',notes:'Noem "Zöe\'s set" 🎵',drinks:'2 waters',hospitality_notes:''}
const blankOptional={name:'Gast zonder notitie',type:'guest',spots:'1',notes:'',drinks:'',hospitality_notes:''}

test('Original native workbook follows the first worksheet relationship and preserves displayed guest cells across common Excel encodings',async()=>{
 const rows=header+
  '<row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" t="inlineStr"><is><t>artist</t></is></c>'+
  '<c r="C2"><f>1+2</f><v>3</v></c><c r="D2" t="str"><f>TEXT</f><v>Noem &quot;Z&#246;e&apos;s set&quot; &#x1f3b5;</v></c>'+
  '<c r="E2" t="inlineStr"><is><r><t>2 </t></r><r><t>waters</t></r></is></c><c r="F2" t="e"><v>#N/A</v></c></row>'+
  '<row r="3"><c r="A3" t="inlineStr"><is><t>Gast zonder notitie</t></is></c>'+
  '<c r="B3" t="s"><v> </v></c><c r="C3"><f>1+1</f></c><c r="D3"/><c r="F3" t="str"><f>""</f></c></row><row r="4"/>'
 const shared='<sst><si><r><t>Zöe &amp; </t></r><r><t>Jules &lt;live&gt;</t></r></si></sst>'
 for(const [target,compression] of [['/xl/worksheets/lijst.xml','STORE'],['./worksheets/lijst.xml','DEFLATE']]){
  const file=await workbook({sheet:worksheet(rows),shared,custom:true,relations:links(target),compression})
  assert.deepEqual(await nativeGuestlistXlsx(file),[artist,{...blankOptional,spots:'#INVALID!'}],target)
 }
})

test('Original native workbook accepts missing optional shared strings but rejects contradictory advertised sheets',async()=>{
 const minimal=worksheet(header+'<row r="2"><c t="inlineStr"><is><t>Gast zonder notitie</t></is></c></row>')
 assert.deepEqual(await nativeGuestlistXlsx(await workbook({main:null,sheet:minimal})),[blankOptional])
 assert.deepEqual(await nativeGuestlistXlsx(await workbook({sheet:minimal})),[blankOptional])
 for(const [main,relations] of [
  [`<workbook xmlns="${sheetNs}"><sheets/></workbook>`,links('worksheets/sheet1.xml')],
  [workbookXml,`<Relationships xmlns="${packageNs}"/>`],
 ]){
  await assert.rejects(nativeGuestlistXlsx(await workbook({main,relations,sheet:minimal})),/Ongeldig Excel-werkblad/)
 }
 assert.deepEqual(await nativeGuestlistXlsx(await workbook({sheet:worksheet(header)})),[])
 await assert.rejects(nativeGuestlistXlsx(await workbook()),/Excelbestand bevat geen werkblad/)
})

test('Original native workbook refuses oversized or unreadable local guest lists and a fresh selection works',async()=>{
 const namedRow=i=>`<row r="${i}"><c r="A${i}" t="inlineStr"><is><t>Fictieve gast ${i}</t></is></c></row>`
 const imports=Array.from({length:1000},(_,i)=>namedRow(i+2)).join('')
 const capacity=await nativeGuestlistXlsx(await workbook({sheet:worksheet(header+imports)}))
 assert.equal(capacity.length,1000)
 assert.equal(capacity.at(-1).name,'Fictieve gast 1001')
 const over=await workbook({sheet:worksheet(header+imports+namedRow(1002)+namedRow(1003))})
 await assert.rejects(nativeGuestlistXlsx(over),/Maximaal 1000 regels/)
 const truncated=new File([(await over.arrayBuffer()).slice(0,-22)],'onvolledige-download.xlsx',{type:mime})
 await assert.rejects(nativeGuestlistXlsx(truncated),/Ongeldig Excelbestand/)
 const huge=new File([new Uint8Array(10_000_001)],'te-groot.xlsx',{type:mime})
 await assert.rejects(nativeGuestlistXlsx(huge),/Bestand is groter dan 10 MB/)
 assert.deepEqual(await nativeGuestlistXlsx(await workbook({sheet:worksheet(header+namedRow(2))})),[
  {...blankOptional,name:'Fictieve gast 2'},
 ])
})

const eventId='d7100000-0000-4000-8000-000000000001'
const actorId='d7100000-0000-4000-8000-000000000002'
const portal='https://crew.fixture.invalid'
const stored=data=>({data,error:null})

function fixture(reply=stored({inserted:1,duplicates:0,supplemented:0})){
 const writes=[]
 const db={async rpc(name,args){
  if(name==='upt_is_approved')return stored(true)
  if(name==='upt_is_admin'){
   assert.deepEqual(args,{uid:actorId})
   return stored(true)
  }
  assert.equal(name,'upt_guestlist_import')
  writes.push(args)
  return typeof reply==='function'?reply(args):reply
 }}
 return {db,writes}
}
async function submit(desk,file){
 const form=new FormData()
 form.set('event_id',eventId)
 form.set('file',file)
 const response=await nativeGuestlistImport(desk.db,actorId,new Request(portal+'/api/guestlist/import',{
  method:'POST',headers:{Origin:portal},body:form,
 }))
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 return [response.status,await response.json()]
}

test('Original native local file import keeps positional and named guest columns separate, even when custom or blank columns precede them',async()=>{
 for(const [suffix,media,contents,expected] of [
  ['txt','text/plain','\ufeff\nMaye;artist;3;"water; tea";"Names retained";"Quiet room"\n',
   {name:'Maye',type:'artist',spots:'3',drinks:'water; tea',notes:'Names retained',hospitality_notes:'Quiet room'}],
  ['csv','text/csv','Unrelated;Naam;;Type;Plaatsen;Drank\nIgnored;Joost;Free memo;gast;;water\n',
   {name:'Joost',type:'guest',spots:'1',drinks:'water',notes:'',hospitality_notes:''}],
  ['txt','text/plain','Nom\tType\tPlaces\tNotes\nGuest rehearsal\tguest\t1\t"Arrive at 20:30"\n',
   {name:'Guest rehearsal',type:'guest',spots:'1',drinks:'',notes:'Arrive at 20:30',hospitality_notes:''}],
 ]){
  const filename='Guests.'+suffix.toUpperCase()
  const desk=fixture()
  assert.deepEqual(await submit(desk,new File([contents],filename,{type:media})),[200,{inserted:1,duplicates:0,supplemented:0}])
  assert.deepEqual(desk.writes,[{p_event:eventId,p_entries:[expected],p_source_document:filename}])
 }
})

test('Original native guestlist keeps the event unchanged for oversized headerless or workbook imports and accepts a corrected reselect',async()=>{
 const desk=fixture()
 const tooMany=''+Array.from({length:1001},(_,i)=>'Fixture name '+i+';guest;1').join('\n')
 const bigText=new File([tooMany],'more-than-limit.txt',{type:'text/plain'})
 const bigSheet=await workbook({sheet:worksheet(header+Array.from({length:1001},(_,i)=>
  `<row r="${i+2}"><c r="A${i+2}" t="inlineStr"><is><t>Fixture name ${i}</t></is></c></row>`).join(''))})
 for(const file of [bigText,bigSheet]){
  assert.deepEqual(await submit(desk,file),[400,{error:'Maximaal 1000 regels per import.'}])
  assert.deepEqual(desk.writes,[])
 }
 const another=await workbook({sheet:worksheet(header+'<row r="2"><c r="A2" t="inlineStr"><is><t>Reselected guest</t></is></c></row>')})
 assert.deepEqual(await submit(desk,another),[200,{inserted:1,duplicates:0,supplemented:0}])
 assert.equal(desk.writes.length,1)
 assert.deepEqual(desk.writes[0].p_entries,[{...blankOptional,name:'Reselected guest'}])
})

test('Original native spreadsheet import refuses ambiguous counts and accepts only a consistent final row receipt',async()=>{
 const malformed=await workbook({sheet:worksheet(header+
  '<row r="2"><c r="A2" t="inlineStr"><is><t>Saved guest</t></is></c><c r="C2"><f>1+2</f></c></row>')})
 const desk=fixture()
 const [invalidStatus,invalid]=await submit(desk,malformed)
 assert.equal(invalidStatus,400)
 assert.equal(invalid.code,'guestlist_invalid_spots')
 assert.deepEqual(desk.writes,[])
 const file=await workbook({sheet:worksheet(header+
  '<row r="2"><c r="A2" t="inlineStr"><is><t>Saved guest</t></is></c><c r="C2"><f>1+2</f><v>3</v></c></row>')})
 for(const [reply,want] of [
  [stored({inserted:0,duplicates:1,supplemented:1}),200],
  [stored({inserted:0,duplicates:1,supplemented:2}),502],
  [stored({inserted:2,duplicates:0,supplemented:0}),502],
  [{data:null,error:{code:'23514'}},400],
  [()=>{throw new Error('Temporary fixture save failure')},502],
 ]){
  const f=fixture(reply)
  const [status,packet]=await submit(f,file)
  assert.equal(status,want)
  if(want===200)assert.deepEqual(packet,{inserted:0,duplicates:1,supplemented:1})
  if(want===502)assert.match(packet.error,/Controleer de guestlist/)
  assert.deepEqual(f.writes,[{p_event:eventId,p_source_document:'gasten.xlsx',p_entries:[{...blankOptional,name:'Saved guest',spots:'3'}]}])
 }
})

test('Original native guestlist handles ordinary Office column-width limits without writing until a corrected sheet is selected',async()=>{
 const basic='<row r="2"><c r="A2" t="inlineStr"><is><t>Jean &amp; Nély</t></is></c><c r="C2"><v>2</v></c>'
 const extra=column=>'<c r="'+column+'2" t="inlineStr"><is><t>Local team notes</t></is></c></row>'
 const allowed=await workbook({sheet:worksheet(header+basic+extra('CB'))})
 const tooWide=await workbook({sheet:worksheet(header+basic+extra('CC'))})
 const desk=fixture()
 assert.deepEqual(await submit(desk,tooWide),[400,{error:'Excelbestand bevat te veel kolommen.'}])
 assert.deepEqual(desk.writes,[])
 assert.deepEqual(await submit(desk,allowed),[200,{inserted:1,duplicates:0,supplemented:0}])
 assert.deepEqual(desk.writes,[{p_event:eventId,p_source_document:'gasten.xlsx',p_entries:[
  {...blankOptional,name:'Jean & Nély',spots:'2'},
 ]}])
})

test('Guestlist imports keep shared-string indices and exact names after empty Office runs',async()=>{
 const cell=(column,index)=>'<c r="'+column+'2" t="s"><v>'+index+'</v></c>'
 for(const compression of ['STORE','DEFLATE'])for(const [empty,emptyRun] of [
  ['<si/>','<t/>'],['<si />','<t />'],['<si></si>','<t></t>'],
  ['<si><t/></si>','<t xml:space="preserve"/>'],
  ['<si><t xml:space="preserve" /></si>','<t xml:space="preserve" />'],
 ]){
  const shared='<sst xmlns="'+sheetNs+'">'+empty+
   '<si><r>'+emptyRun+'</r><r><t>Zoë &amp; Nély</t></r></si>'+empty+
   '<si><r><t>Breng cafébonnen</t></r><r>'+emptyRun+'</r><r><t> &amp; badges</t></r></si></sst>'
  const file=await workbook({sheet:worksheet(header+'<row r="2">'+cell('A',1)+cell('D',3)+cell('E',2)+'</row>'),shared,compression})
  const expected=[{...blankOptional,name:'Zoë & Nély',notes:'Breng cafébonnen & badges'}]
  assert.deepEqual(await nativeGuestlistXlsx(file),expected)
  assert.deepEqual(guestlistDeclaredWorksheetRows(await file.arrayBuffer()),expected)
  const f=fixture()
  assert.deepEqual(await submit(f,file),[200,{inserted:1,duplicates:0,supplemented:0}])
  assert.deepEqual(f.writes,[{p_event:eventId,p_entries:expected,p_source_document:'gasten.xlsx'}])
 }
})

test('Original and Worker declared worksheet preserve display names separately from phonetic guides',async()=>{
 const fixtures=JSON.parse(readFileSync(new URL('../modern/tests/fixtures/guestlist-office-phonetic-variants.json',import.meta.url),'utf8'))
 for(const [scenario,archive] of Object.entries(fixtures)){
  const file=new File([Buffer.from(archive,'base64')],'fictieve gastlijst.xlsx')
  assert.deepEqual(guestlistDeclaredWorksheetRows(await file.arrayBuffer()).map(row=>row.name),['山田 太郎','鈴木 花子'],scenario)
  assert.deepEqual((await nativeGuestlistXlsx(file)).map(row=>row.name),['山田 太郎','鈴木 花子'],scenario)
 }
})

test('Strict Excel roster follows its declared first sheet and keeps shared notes in both import paths',async()=>{
 const strictSheet='http://purl.oclc.org/ooxml/spreadsheetml/main'
 const strictOffice='http://purl.oclc.org/ooxml/officeDocument/relationships'
 const sheet=worksheet(header+'<row><c r="A2" t="s"><v>0</v></c><c r="D2" t="s"><v>1</v></c></row>')
  .replace(sheetNs,strictSheet).replace(/<(\/?)([a-zA-Z]+)/g,'<$1x:$2').replace('xmlns=','xmlns:x=')
 const shared=`<s:sst xmlns:s="${strictSheet}"><s:si><s:t>Fictieve gast</s:t></s:si><s:si><s:t>Side door</s:t></s:si></s:sst>`
 const expected=[{...blankOptional,name:'Fictieve gast',notes:'Side door'}]
 for(const compression of ['STORE','DEFLATE']){
  const file=await workbook({sheet,shared,compression,custom:true,
   main:workbookXml.replace(sheetNs,strictSheet).replace(officeNs,strictOffice),
   relations:links('worksheets/lijst.xml').replaceAll(officeNs,strictOffice),
  })
  assert.deepEqual(await nativeGuestlistXlsx(file),expected)
  assert.deepEqual(guestlistDeclaredWorksheetRows(await file.arrayBuffer()),expected)
  const desk=fixture()
  assert.deepEqual(await submit(desk,file),[200,{inserted:1,duplicates:0,supplemented:0}])
  assert.deepEqual(desk.writes.map(row=>row.p_entries),[expected])
 }
})

import {registerGuestlistWorkbookChartCases,registerGuestlistWorkbookLiteralTextCases} from './helpers/guestlist-workbook-chart-cases.mjs'
registerGuestlistWorkbookChartCases(test,guestlistDeclaredWorksheetRows,nativeGuestlistXlsx)
registerGuestlistWorkbookLiteralTextCases(test,guestlistDeclaredWorksheetRows,nativeGuestlistXlsx)

test('the Original app keeps its normal Excel renderer when only an exporter comment mentions CDATA',async()=>{
 const row='<row r="2"><c r="A2" t="inlineStr"><is><t>Gast zonder notitie</t></is></c></row>'
 const file=await workbook({sheet:worksheet('<!-- Lexer supports <![CDATA[ sections. -->'+header+row)})
 const bytes=await file.arrayBuffer()
 assert.equal(guestlistLiteralWorksheetRows(bytes),null)
 assert.deepEqual(guestlistDeclaredWorksheetRows(bytes),[blankOptional])
})
