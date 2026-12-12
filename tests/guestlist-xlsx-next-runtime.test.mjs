import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'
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
 const {outputFiles}=await build({
  entryPoints:['app/api/guestlist/import/route.ts'],platform:'node',bundle:true,format:'cjs',write:false,
  external:['exceljs','zod','@opennextjs/cloudflare'],
  plugins:[{name:'guestlist-fixtures',setup(b){
   const inputs={
    '@/lib/supabase/crew-server':'export const createClient=async()=>globalThis.__guestlistSpreadsheetDb',
    '@/lib/upload-security':'export const validateUploadSecurity=async(file)=>globalThis.__guestlistSpreadsheetScan(file)',
   }
   b.onResolve({filter:/^@\/lib\//},({path})=>Object.hasOwn(inputs,path)?{namespace:'fixture',path}:undefined)
   b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:inputs[path]}))
  }}],
 })
 const mod={exports:{}}
 new Function('module','exports','require',outputFiles[0].text)(mod,mod.exports,rootRequire)
 const fileName='guestlist-test.xlsx',writes=[]
 let validated=false,approved=true,expectedFileName=fileName,expectedMime=mime
 globalThis.__guestlistSpreadsheetScan=async file=>{assert.equal(file.name,expectedFileName);assert.equal(file.type,expectedMime);validated=true}
 globalThis.__guestlistSpreadsheetDb={
  auth:{getUser:async()=>({data:{user:{id:event}}})},
  async rpc(name,input){
   if(name==='upt_is_approved')return {data:approved}
   if(name==='upt_is_admin')return {data:true}
   assert.equal(name,'upt_guestlist_import')
   assert.equal(validated,true)
   writes.push(input)
   return {data:{inserted:1}}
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
  const result=await mod.exports.POST(request())
  assert.equal(result.status,200)
  assert.deepEqual(await result.json(),{inserted:1,duplicates:0,supplemented:0})
  assert.deepEqual(writes,[{p_event:event,p_source_document:fileName,p_entries:[{
   name:'Fictieve gast',type:'guest',spots:'2',notes:'Geen echte gastgegevens',drinks:'',hospitality_notes:'',
  }]}])
  expectedFileName='guestlist-test.csv';expectedMime='text/csv';validated=false
  const csv=await mod.exports.POST(request('Naam;Plaatsen;Notitie\r\n"Fictieve gast; Duo";2;"eerste\r\ntweede regel"'))
  assert.equal(csv.status,200)
  assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:expectedFileName,p_entries:[{
   name:'Fictieve gast; Duo',type:'guest',spots:'2',notes:'eerste\r\ntweede regel',drinks:'',hospitality_notes:'',
  }]})
  const malformed=await mod.exports.POST(request('Naam;Plaatsen\nFictieve gast;2\n"onafgesloten;1'))
  assert.equal(malformed.status,400)
  assert.match((await malformed.json()).error,/aanhalingstekens/)
  assert.equal(writes.length,2)
  approved=false;validated=false
  assert.equal((await mod.exports.POST(request())).status,403)
  assert.equal(validated,false)
  assert.equal(writes.length,2)
 }finally{
  delete globalThis.__guestlistSpreadsheetDb
  delete globalThis.__guestlistSpreadsheetScan
 }
})
