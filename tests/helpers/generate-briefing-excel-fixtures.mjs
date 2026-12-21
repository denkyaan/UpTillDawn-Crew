// Run with root dependencies to regenerate the synthetic XLSX fixtures.
import {writeFile} from 'node:fs/promises'
import ExcelJS from 'exceljs'
const fixtures=new URL('../../modern/tests/fixtures/',import.meta.url)
{
 const book=new ExcelJS.Workbook()
 const sheet=book.addWorksheet('Crew planning')
 sheet.getCell('A1').font={bold:true}
 sheet.getCell('B1').value='Opening checklist'
 sheet.getCell('C1').numFmt='0.00'
 sheet.getCell('D1').value='Collect crew passes'
 sheet.getCell('E1').font={bold:true}
 sheet.getCell('A2').value='Bring the radio'
 sheet.getCell('B2').value=12
 await writeFile(new URL("briefing-styled-cells.xlsx",fixtures),await book.xlsx.writeBuffer())
}

for(const [useSharedStrings,compression] of [[true,'DEFLATE'],[false,'STORE']]){
  const book=new ExcelJS.Workbook()
  const plan=book.addWorksheet('Avondplanning')
  plan.addRow([])
  plan.addRow([{richText:[{text:'Draai & '},{text:'controleer 🎧',font:{bold:true}}]},'Voor 18 uur'])
  plan.addRow(['Crew tellen',{formula:'6+4',result:10},0])
  const staff=book.addWorksheet('Ploeg')
  staff.addRow(['Ô entrée', 'Répéter'])
  await writeFile(new URL("briefing-roster-"+compression.toLowerCase()+".xlsx",fixtures),await book.xlsx.writeBuffer({useSharedStrings,zip:{compression}}))
}

{
 const book=new ExcelJS.Workbook()
 const plan=book.addWorksheet('Checklist')
 plan.addRow(['Crew sign-in checklist'])
 plan.addRow(['Radio checked',true,1])
 plan.addRow(['Water stocked',false,0])
 plan.addRow(['Lights tested',{formula:'1=1',result:true},1])
 await writeFile(new URL("briefing-checklist-booleans.xlsx",fixtures),await book.xlsx.writeBuffer())
}
