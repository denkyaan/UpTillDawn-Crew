import assert from 'node:assert/strict'
import {BriefingZipFixture} from './briefing-zip-fixture.mjs'

const x='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const r='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const p='http://schemas.openxmlformats.org/package/2006/relationships'
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export function registerGuestlistWorkbookChartCases(test,readDeclared,readNative){
 async function fileOf(kinds){
  const zip=new BriefingZipFixture()
  const items=kinds.map(([id])=>`<sheet name="${id}" rel:id="${id}"/>`)
  zip.file('xl/workbook.xml',`<workbook xmlns="${x}" xmlns:rel="${r}"><sheets>${items.join('')}</sheets></workbook>`)
  const entries=kinds.map(([id,type,target])=>`<Relationship Id="${id}" Type="${r}/${type}" Target="${target}"/>`)
  zip.file('xl/_rels/workbook.xml.rels',`<Relationships xmlns="${p}">${entries.reverse().join('')}</Relationships>`)
  for(const [id,type,target] of kinds){
   if(type==='chartsheet'||type==='dialogsheet')zip.file('xl/'+target,`<${type} xmlns="${x}"/>`)
   if(type==='worksheet'&&target!=='worksheets/not-available.xml'){
    const name=id==='live'?'Élodie Test':'Andere lijst'
    zip.file('xl/'+target,`<worksheet xmlns="${x}"><sheetData>
     <row><c r="A1" t="inlineStr"><is><t>Invités</t></is></c><c r="B1" t="inlineStr"><is><t>Places</t></is></c></row>
     <row><c r="A2" t="inlineStr"><is><t>${name}</t></is></c><c r="B2"><v>3</v></c></row>
    </sheetData></worksheet>`)
   }
  }
  return new File([await zip.generateAsync({type:'uint8array',compression:'DEFLATE'})],'crew.xlsx',{type:mime})
 }
 test('guestlist skips Excel chart tabs and imports the first declared worksheet, not the next guest list',async()=>{
  const input=await fileOf([['dashboard','chartsheet','chartsheets/chart1.xml'],
   ['form','dialogsheet','dialogsheets/dialog1.xml'],['live','worksheet','worksheets/door.xml'],
   ['other','worksheet','worksheets/sheet1.xml']])
  const entries=[{name:'Élodie Test',type:'guest',spots:'3',notes:'',drinks:'',hospitality_notes:''}]
  assert.deepEqual(readDeclared(await input.arrayBuffer()),entries)
  assert.deepEqual(await readNative(input),entries)
 })
 test('guestlist never substitutes another guest list when the first declared worksheet is unavailable',async()=>{
  const input=await fileOf([['dashboard','chartsheet','chartsheets/chart1.xml'],
   ['live','worksheet','worksheets/not-available.xml'],['other','worksheet','worksheets/sheet1.xml']])
  const bytes=await input.arrayBuffer()
  assert.throws(()=>readDeclared(bytes),/geen werkblad/)
  await assert.rejects(readNative(input),/geen werkblad/)
 })
}

export async function guestlistWorkbookLiteralTextFixture(named){
 const zip=new BriefingZipFixture()
 const book=`<workbook xmlns="${x}" xmlns:r="${r}"><sheets><sheet name="Guests" sheetId="1" r:id="guests"/></sheets></workbook>`
 zip.file('xl/workbook.xml',named?book.replace(/<(\/?)(workbook|sheets|sheet)(?=[\s/>])/g,'<$1s:$2').replace('xmlns=','xmlns:s='):book)
 zip.file('xl/_rels/workbook.xml.rels',`<Relationships xmlns="${p}"><Relationship Id="guests" Type="${r}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`)
 const sheet=`<worksheet xmlns="${x}"><sheetData>
  <row r="1"><c r="A1" t="inlineStr"><is><t>Naam</t></is></c><c r="B1" t="inlineStr"><is><t>Plaatsen</t></is></c><c r="C1" t="inlineStr"><is><t>Notitie</t></is></c></row>
  <row r="2"><c r="A2" t="inlineStr"><is><t><![CDATA[Léo & Zoë <équipe>]]></t></is></c><c r="B2"><v>3</v></c>
   <c r="C2" t="s"><v>0</v></c></row>
  <row r="3"><c r="A3" t="inlineStr"><is><t>Déb<!-- spelling note -->orah &amp; Léa</t></is></c><c r="B3"><v><![CDATA[2]]></v></c>
   <c r="C3" t="inlineStr"><is><r><t>Remettre &lt;badge&gt;. </t></r><r><t><![CDATA[Entrée A & B]]></t></r></is></c></row>
 </sheetData></worksheet>`
 const shared=`<sst xmlns="${x}"><si><r><t><![CDATA[Code A &amp; B]]></t></r><r><t> &amp; passe</t></r><rPh sb="0" eb="1"><t>guide</t></rPh></si></sst>`
 const part=xml=>named?xml.replace(/<(\/?)(worksheet|sheetData|row|c|is|t|v|r|sst|si|rPh)(?=[\s/>])/g,'<$1s:$2').replace('xmlns=','xmlns:s='):xml
 zip.file('xl/worksheets/sheet1.xml',part(sheet))
 zip.file('xl/sharedStrings.xml',part(shared))
 const file=new File([await zip.generateAsync({type:'uint8array',compression:'DEFLATE'})],'crew.xlsx',{type:mime})
 const guest={type:'guest',drinks:'',hospitality_notes:''}
 const entries=[{...guest,name:'Léo & Zoë <équipe>',spots:'3',notes:'Code A &amp; B & passe'},
  {...guest,name:'Déborah & Léa',spots:'2',notes:'Remettre <badge>. Entrée A & B'}]
 return {file,entries}
}

export function registerGuestlistWorkbookLiteralTextCases(test,readDeclared,readNative){
 for(const named of [false,true])test('guestlist imports literal spreadsheet text in '+(named?'named':'default')+' XML namespaces',async()=>{
  const {file,entries}=await guestlistWorkbookLiteralTextFixture(named)
  assert.deepEqual(readDeclared(await file.arrayBuffer()),entries)
  assert.deepEqual(await readNative(file),entries)
 })
}
