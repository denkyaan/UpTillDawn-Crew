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
