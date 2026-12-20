import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {nativeGuestlistXlsx} from '../modern/src/api/native-original-guestlist.ts'

const requireFromExcel=createRequire(createRequire(import.meta.url).resolve('exceljs'))
const Zip=requireFromExcel('jszip')
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const cells=(...values)=>values.map((value,i)=>`<c r="${String.fromCharCode(65+i)}1" t="inlineStr"><is><t>${value}</t></is></c>`).join('')
const header='<row r="1">'+cells('Naam','Type','Plaatsen','Notitie','Drank','Backstage')+'</row>'
const worksheet=rows=>'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+rows+'</sheetData></worksheet>'
const workbookXml='<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Gasten" r:id="crewSheet"/></sheets></workbook>'
const links=target=>`<Relationships><Relationship Id="printSheet" Target="worksheets/other.xml"/><Relationship Id="crewSheet" Target="${target}"/></Relationships>`
async function workbook({sheet,shared,main=workbookXml,relations,custom=false,compression='DEFLATE'}={}){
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

test('Original native workbook accepts a regenerated default sheet without optional shared strings or linked-sheet metadata',async()=>{
 const minimal=worksheet(header+'<row r="2"><c t="inlineStr"><is><t>Gast zonder notitie</t></is></c></row>')
 for(const [main,relations] of [
  [null,undefined],
  ['<workbook><sheets/></workbook>',links('worksheets/sheet1.xml')],
  [workbookXml,'<Relationships/>'],
 ]){
  assert.deepEqual(await nativeGuestlistXlsx(await workbook({main,relations,sheet:minimal})),[blankOptional])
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
