import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedExportBlob,XLSX_CONTENT_TYPE} from '../lib/administration/export-download.ts'
import {buildXlsx} from '../modern/src/api/worker-xlsx.ts'

const name='uptilldawn-uren.xlsx'
const headers={'content-type':XLSX_CONTENT_TYPE,'content-disposition':'attachment; filename="'+name+'"'}
const exact=buildXlsx([{name:'Uren',rows:[['Uren'],[1]]}])

test('XLSX download requires an exact name, media type, complete HTTP status and ZIP signature',async()=>{
 const good=await confirmedExportBlob(new Response(exact,{headers}),name,'xlsx')
 assert.deepEqual(new Uint8Array(await good.arrayBuffer()),exact)
 for(const [body,init] of [
  [exact,{status:206,headers}],[exact,{status:503,headers}],[exact,{headers:{...headers,'content-type':'text/html'}}],
  [exact,{headers:{...headers,'content-disposition':'attachment; filename="other.xlsx"'}}],
  ['<html>not a workbook, temporary error</html>',{headers}],['PK\x03\x04',{headers}],['',{headers}]
 ]){
  assert.equal(await confirmedExportBlob(new Response(body,init),name,'xlsx'),null)
 }
})

test('verified CSV retains the original download requirements without needing ZIP bytes',async()=>{
 const file='work.csv'
 const headers={'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="'+file+'"'}
 const good=await confirmedExportBlob(new Response('Hours\n3',{headers}),file,'csv')
 assert.equal(await good.text(),'Hours\n3')
 assert.equal(await confirmedExportBlob(new Response('',{headers}),file,'csv'),null)
})
