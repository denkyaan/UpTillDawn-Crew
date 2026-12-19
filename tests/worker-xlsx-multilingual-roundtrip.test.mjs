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
