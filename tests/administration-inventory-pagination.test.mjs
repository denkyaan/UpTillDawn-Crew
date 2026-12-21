import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {confirmInvoiceRegisterPage} from '../lib/administration/invoice-register-observation.ts'

const page=readFileSync('app/(app)/portals/administration/modules/[slug]/page.tsx','utf8')

test('inventory keeps selected older events accessible and labeled',()=>{
 assert.match(page,/const candidateEvent=slug==="inventory"&&typeof requestedEvent==="string"/)
 assert.match(page,/const olderEvent=candidateEvent&&!listedEvent\?await withRequestDeadline\(2_500,signal=>/)
 assert.match(page,/\.eq\("id",candidateEvent\)\.retry\(false\)\.abortSignal\(signal\)\.maybeSingle\(\)/)
 assert.match(page,/olderEvent\.data\?\.id!==candidateEvent\|\|typeof olderEvent\.data\.name!=="string"/)
 assert.match(page,/const inventoryFilterEvents=slug==="inventory"\?await withRequestDeadline\(4_000,signal=>readCompleteRowPages/)
 assert.match(page,/const confirmedInventoryEvent=listedEvent\?\?\(!olderEventUnavailable&&olderEvent\?\.data\?\.id===candidateEvent\?olderEvent\.data:null\)/)
 assert.match(page,/inventoryScopeUnavailable&&!olderEventUnavailable&&<p role="status"/)
 assert.match(page,/const selectedEvent=confirmedInventoryEvent\?\.id\?\?null/)
 assert.match(page,/data-inventory-event-picker/)
 assert.match(page,/inventoryEventChoices\.map\(event=>/)
 assert.match(page,/const inventoryEventNames=new Map\(\[\.\.\.inventoryEventChoices,/)
})

test('invoice pagination has exclusive page boundaries and count-based next navigation',()=>{
 assert.match(page,/\.range\(invoiceOffset,invoiceOffset\+invoicePageSize-1\)/)
 assert.match(page,/\.select\("id,kind,status,gross_amount,due_date,document_number,currency,issue_date",\{count:"exact"\}\)/)
 assert.match(page,/invoiceSummaryRows&&invoiceSummaryRows\.count>currentInvoicePage\*invoicePageSize/)
})

test('a stale event link remains distinct from all events and makes no inventory data reads',()=>{
 assert.match(page,/const inventoryScopeUnavailable=slug==="inventory"&&Boolean\(requestedEvent\)&&!selectedEvent/)
 assert.match(page,/const inventorySummaryRequest=slug==="inventory"&&!inventoryScopeUnavailable/)
 assert.match(page,/const liveRecords = slug==="inventory"&&!inventoryScopeUnavailable/)
 assert.match(page,/aria-current=\{!selectedEvent&&!inventoryScopeUnavailable\?"page":undefined\}/)
})

const invoiceRow=(n=1,overrides={})=>({id:'635fed14-00f9-4add-ae55-'+String(n).padStart(12,'0'),
 kind:'sales_invoice',status:'issued',gross_amount:'20.50',currency:'EUR',due_date:'2027-01-15',document_number:null,issue_date:null,...overrides})
test('invoice register observations require complete exact pages and distinct identities',()=>{
 const rows=Array.from({length:50},(_,n)=>invoiceRow(n))
 assert.equal(confirmInvoiceRegisterPage({data:rows,count:51,error:null},0,50)?.count,51)
 assert.deepEqual(confirmInvoiceRegisterPage({data:[invoiceRow(50)],count:51,error:null},50,50)?.data,[invoiceRow(50)])
 assert.deepEqual(confirmInvoiceRegisterPage({data:[],count:0,error:null},0,50)?.data,[])
 for(const invalid of [
  {data:rows,count:null},{data:rows,count:49},{data:[invoiceRow()],count:51},{data:null,count:0},
  {data:[null],count:1},{data:[invoiceRow(),invoiceRow()],count:2},{data:[invoiceRow(1,{id:'wrong'})],count:1},
  {data:[invoiceRow(1,{gross_amount:'not-price'})],count:1},{data:[invoiceRow(1,{currency:'?'})],count:1},
  {data:[invoiceRow(1,{due_date:1})],count:1},{data:rows,count:50,error:{message:'unavailable'}},
 ])assert.equal(confirmInvoiceRegisterPage(invalid,0,50),null)
})
