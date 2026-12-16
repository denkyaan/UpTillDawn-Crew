import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire,registerHooks} from 'node:module'
import {readFile} from 'node:fs/promises'
import ExcelJS from 'exceljs'

const event='11111111-1111-4111-8111-111111111111'
const origin='https://crew.uptilldawn.workers.dev'
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

test('signed Guestlist import reads ordinary XLSX and quoted CSV without moving data between columns',async()=>{
 const lock=JSON.parse(await readFile(new URL('../package-lock.json',import.meta.url),'utf8'))
 const rootRequire=createRequire(import.meta.url)
 const fromExcel=createRequire(rootRequire.resolve('exceljs'))
 assert.equal(fromExcel('unzipper/package.json').version,lock.packages['node_modules/unzipper'].version)
 assert.match(lock.packages['node_modules/unzipper'].version,/^0\.12\.(?:[4-9]|[1-9]\d+)$/)
 const next=new URL('../app/api/guestlist/import/route.ts',import.meta.url)
 const worker=new URL('../modern/src/api/native-original-guestlist.ts',import.meta.url)
 const lib=new URL('../lib/',import.meta.url)
 const bridge=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
 const hooks=registerHooks({resolve(id,context,nextResolve){
  if(context.parentURL!==next.href&&context.parentURL!==worker.href)return nextResolve(id,context)
  if(id==='@/lib/supabase/crew-server')return bridge('export const createClient=async()=>globalThis.__guestlistSpreadsheetDb')
  if(id==='@opennextjs/cloudflare')return bridge('export const getCloudflareContext=()=>null')
  if(id==='@/lib/upload-security'||id.endsWith('/lib/upload-security.ts'))
   return bridge('export const validateUploadSecurity=async(file)=>globalThis.__guestlistSpreadsheetScan(file)')
  if(id.startsWith('@/lib/'))return nextResolve(new URL(id.slice(6)+'.ts',lib).href,context)
  if(id.endsWith('/guestlist-delimited'))return nextResolve(new URL('events/guestlist-delimited.ts',lib).href,context)
  return nextResolve(id,context)
 }})
 const [{POST},{nativeGuestlistImport}]=await Promise.all([import(next.href),import(worker.href)]).finally(()=>hooks.deregister())
 const fileName='guestlist-test.xlsx',writes=[]
 let validated=false,approved=true,expectedFileName=fileName,expectedMime=mime
 let receipt={inserted:1,duplicates:0,supplemented:0}
 globalThis.__guestlistSpreadsheetScan=async file=>{assert.equal(file.name,expectedFileName);assert.equal(file.type,expectedMime);validated=true}
 globalThis.__guestlistSpreadsheetDb={
  auth:{getUser:async()=>({data:{user:{id:event}}})},
  async rpc(name,input){
   if(name==='upt_is_approved')return {data:approved}
   if(name==='upt_is_admin')return {data:true}
   assert.equal(name,'upt_guestlist_import')
   assert.equal(validated,true)
   writes.push(input)
   return {data:receipt}
  },
 }
 const workbook=new ExcelJS.Workbook()
 const worksheet=workbook.addWorksheet('Guestlist')
 worksheet.addRow(['Naam','Type','Plaatsen','Notitie'])
 worksheet.addRow(['Fictieve gast','gast',2,'Geen echte gastgegevens'])
 const bytes=await workbook.xlsx.writeBuffer()
 const request=(content=bytes)=>{
  const body=new FormData()
  body.set('event_id',event)
  body.set('file',new File([content],expectedFileName,{type:expectedMime}))
  return new Request(origin+'/api/guestlist/import',{method:'POST',headers:{origin},body})
 }
 try{
  const result=await POST(request())
  assert.equal(result.status,200)
  assert.deepEqual(await result.json(),{inserted:1,duplicates:0,supplemented:0})
  assert.deepEqual(writes,[{p_event:event,p_source_document:fileName,p_entries:[{
   name:'Fictieve gast',type:'guest',spots:'2',notes:'Geen echte gastgegevens',drinks:'',hospitality_notes:'',
  }]}])
  expectedFileName='guestlist-test.csv';expectedMime='text/csv';validated=false
  const csv=await POST(request('Naam;Plaatsen;Notitie\r\n"Fictieve gast; Duo";2;"eerste\r\ntweede regel"'))
  assert.equal(csv.status,200)
  assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:expectedFileName,p_entries:[{
   name:'Fictieve gast; Duo',type:'guest',spots:'2',notes:'eerste\r\ntweede regel',drinks:'',hospitality_notes:'',
  }]})
  const malformed=await POST(request('Naam;Plaatsen\nFictieve gast;2\n"onafgesloten;1'))
  assert.equal(malformed.status,400)
  assert.match((await malformed.json()).error,/aanhalingstekens/)
  assert.equal(writes.length,2)
  for(const [label,submit] of [['Next',POST],['Main',request=>nativeGuestlistImport(globalThis.__guestlistSpreadsheetDb,event,request)]]){
   for(const malformedReceipt of [null,{}, {inserted:1}, {inserted:'1',duplicates:0,supplemented:0},
    {inserted:0,duplicates:0,supplemented:0}, {inserted:1,duplicates:0,supplemented:1}]){
    receipt=malformedReceipt;validated=false
    const before=writes.length
    const result=await submit(request('Naam;Plaatsen\nFictieve gast;2'))
    assert.equal(result.status,502,label)
    assert.match((await result.json()).error,/controleer.*guestlist/i)
    assert.equal(writes.length,before+1,label)
   }
   receipt={inserted:0,duplicates:1,supplemented:1};validated=false
   const existing=await submit(request('Naam;Plaatsen\nFictieve gast;2'))
   assert.equal(existing.status,200,label)
   assert.deepEqual(await existing.json(),receipt)
  }
  const knownWrites=writes.length
  approved=false;validated=false
  assert.equal((await POST(request())).status,403)
  assert.equal(validated,false)
  assert.equal(writes.length,knownWrites)
 }finally{
  delete globalThis.__guestlistSpreadsheetDb
  delete globalThis.__guestlistSpreadsheetScan
 }
})
