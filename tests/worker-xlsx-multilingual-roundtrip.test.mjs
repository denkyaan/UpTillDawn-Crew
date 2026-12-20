import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import {buildXlsx} from '../modern/src/api/worker-xlsx.ts'

test('a Main export opens in ExcelJS after XML-incompatible characters in multilingual data',async()=>{
 const rows=[
  ['Ploeg 💃', 'Fictief\uFFFEbericht', 'A & B  <  2'],
  ['Équipe 🎫', 'Événement\uFFFFtest', '  Texte préservé  '],
  ['English 🪩', 'Fixture\uD800label', '=literal'],
  ['Düsseldorf 👩🏽‍💻', 'Grüße\u0001Crew', 'Zeile eins\nZeile zwei'],
 ]
 const data=buildXlsx([{name:'Crew',rows}])
 const result=new ExcelJS.Workbook()
 await result.xlsx.load(Buffer.from(data))
 const sheet=result.getWorksheet('Crew')
 assert.ok(sheet)
 for(let row=0;row<rows.length;row++)assert.equal(sheet.getCell(row+1,1).value,rows[row][0])
 assert.deepEqual(rows.map((_,i)=>sheet.getCell(i+1,2).value),[
  'Fictief�bericht','Événement�test','Fixture�label','GrüßeCrew',
 ])
 assert.deepEqual(rows.map((_,i)=>sheet.getCell(i+1,3).value),[
  'A & B  <  2','  Texte préservé  ',"'=literal",'Zeile eins\nZeile zwei',
 ])
})

test('the XLSX export rejects dates that cannot be represented, rather than returning a corrupt download',()=>{
 assert.throws(()=>buildXlsx([{name:'Crew',rows:[[new Date(NaN)]]}]),{message:'invalid_workbook_date'})
})

test('XLSX preserves quoted multilingual worksheet names, typed timestamps and blank optional cells in the same row',async()=>{
 const name='Inkom > Bar "A" & Équipe'
 const start=new Date('2030-07-12T19:00:00.000Z')
 const price=1.5
 const widths=[1,100,24,24,24,24]
 const input=[{name,widths,boldRows:[1],freezeHeader:true,autoFilter:'A1:F1',rows:[
  ['Poste','Horaire','Reserve','Note','Total','Lieu'],
  ['Équipe vestiaire',start,{value:null},undefined,{value:price,style:1},'Café > zaal "A"'],
 ]}]
 const wb=new ExcelJS.Workbook()
 await wb.xlsx.load(Buffer.from(buildXlsx(input)))
 const sheet=wb.getWorksheet(name)
 assert.ok(sheet)
 assert.equal(sheet.getCell('A1').font.bold,true)
 assert.equal(sheet.views[0].state,'frozen')
 assert.equal(sheet.autoFilter,'A1:F1')
 assert.deepEqual(sheet.columns.slice(0,2).map(col=>col.width),[5,80])
 assert.equal(sheet.getCell('A2').value,'Équipe vestiaire')
 assert.deepEqual(sheet.getCell('B2').value,start)
 assert.equal(sheet.getCell('C2').value,null)
 assert.equal(sheet.getCell('D2').value,null)
 assert.equal(sheet.getCell('E2').value,price)
 assert.match(sheet.getCell('E2').numFmt,/€/)
 assert.equal(sheet.getCell('F2').value,'Café > zaal "A"')
})

test('XLSX rejects unsupported worksheet names or an oversized sheet before issuing a broken workbook',()=>{
 const table=name=>({name,rows:[]})
 for(const sheets of [[],[table('')],[table('Long event title '.repeat(3))],[table('A/B')],
  Array.from({length:6},(_,index)=>table('Werkplek '+(index+1))),
 ])assert.throws(()=>buildXlsx(sheets),{message:'invalid_worksheet'})
 for(const rows of [
  Array.from({length:16_001},()=>[]),
  [Array.from({length:161},()=>null)],
 ])assert.throws(()=>buildXlsx([{name:'Crew',rows}]),{message:'workbook_too_large'})
 assert.throws(()=>buildXlsx([{name:'Crew',rows:[['A'.repeat(32_768)]]}]),{message:'excel_cell_too_long'})
})

test('XLSX enforces both per-sheet and combined export byte limits before returning a file',()=>{
 const note='Fictieve operationele notitie. '.repeat(1_000)
 const rows=length=>Array.from({length},()=>[note])
 assert.throws(()=>buildXlsx([{name:'One large sheet',rows:rows(450)}]),{message:'workbook_too_large'})
 assert.throws(()=>buildXlsx(Array.from({length:3},(_,index)=>({name:'Afdeling '+(index+1),rows:rows(300)}))),{
  message:'workbook_too_large',
 })
})
