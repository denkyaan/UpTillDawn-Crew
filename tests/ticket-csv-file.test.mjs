import test from 'node:test'
import assert from 'node:assert/strict'
import {readTicketCsvFile} from '../lib/administration/ticket-csv-file.ts'

test('ticket CSV cancellation discards a late file read and starts no further I/O',async()=>{
 const controller=new AbortController()
 let finish,calls=0
 const file={text:()=>{calls++;return new Promise(resolve=>{finish=resolve})}}
 const pending=readTicketCsvFile(file,controller.signal)
 await Promise.resolve()
 assert.equal(calls,1)
 controller.abort()
 await assert.rejects(pending,{name:'AbortError'})
 finish('late')
 await assert.rejects(readTicketCsvFile(file,controller.signal),{name:'AbortError'})
 assert.equal(calls,1)
 assert.equal(await readTicketCsvFile(new File(['fresh'],'sales.csv'),new AbortController().signal),'fresh')
})

test('ticket CSV does not treat an interrupted file as valid empty data',async()=>{
 const refusal=new DOMException('File unavailable','NotReadableError')
 await assert.rejects(readTicketCsvFile({text:()=>Promise.reject(refusal)},new AbortController().signal),error=>error===refusal)
})
