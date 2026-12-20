import test from 'node:test'
import assert from 'node:assert/strict'
import {readFinanceDraftLinks} from '../lib/administration/finance-draft-links.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [event,party,original]=[key(1),key(2),key(3)]
const links={kind:'credit_note',eventId:event,partyId:party,originalId:original}
const confirmed=data=>({data,error:null})
const readers={
 event:async id=>confirmed({id}),
 party:async id=>confirmed({id,kind:'both',payment_terms_days:30}),
 original:async id=>confirmed({id,kind:'sales_invoice',status:'issued',currency:'EUR'}),
}
const never=()=>assert.fail('Unnecessary link read')

test('a single deadline bounds concurrent event, contact and credit-source reads, including a stalled response',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const started=[]
 let release
 const read=readFinanceDraftLinks(links,Object.fromEntries(Object.entries(readers).map(([name,fn])=>[
  name,(id,signal)=>{
   started.push({name,id,signal})
   return name==='original'?new Promise(resolve=>{release=resolve}):fn(id)
  },
 ])))
 await Promise.resolve()
 assert.deepEqual(started.map(({name,id})=>[name,id]),[['event',event],['party',party],['original',original]])
 assert.equal(new Set(started.map(r=>r.signal)).size,1)
 t.mock.timers.tick(6500)
 assert.deepEqual(await read,{status:'unavailable'})
 assert.equal(started[2].signal.aborted,true)
 release(confirmed({id:original,kind:'sales_invoice',status:'issued',currency:'EUR'}))
 assert.deepEqual(await readFinanceDraftLinks(links,readers),{status:'ready',terms:30})
})

test('incomplete or unavailable links are not mistaken for user validation failures',async()=>{
 for(const failure of [async()=>undefined,async()=>({data:{id:event},error:{code:'fixture'}}),async()=>{throw Error('offline')}])
  assert.deepEqual(await readFinanceDraftLinks(links,{...readers,event:failure}),{status:'unavailable'})
 for(const reader of [async()=>confirmed(null),async()=>confirmed({id:party})])
  assert.deepEqual(await readFinanceDraftLinks(links,{...readers,event:reader}),{status:'invalid'})
 for(const patch of [{status:'draft'},{currency:'USD'},{kind:'quote'},{id:event}])
  assert.deepEqual(await readFinanceDraftLinks(links,{...readers,original:async id=>{
   const {data}=await readers.original(id);return confirmed({...data,...patch})
  }}),{status:'invalid'})
 for(const [kind,partyKind] of [['sales_invoice','supplier'],['purchase_invoice','customer']])
  assert.deepEqual(await readFinanceDraftLinks({...links,kind},{...readers,original:never,party:async id=>confirmed({id,kind:partyKind})}),{status:'invalid'})
})

test('invalid IDs and cancelled requests do not start preflight; unselected fields remain optional',async()=>{
 const unused={event:never,party:never,original:never}
 for(const field of ['eventId','partyId','originalId'])
  assert.deepEqual(await readFinanceDraftLinks({...links,[field]:'invalid'},unused),{status:'invalid'})
 assert.deepEqual(await readFinanceDraftLinks({kind:'quote',eventId:'',partyId:'',originalId:'unused'},unused),{status:'ready',terms:null})
 const parent=new AbortController();parent.abort()
 assert.deepEqual(await readFinanceDraftLinks(links,unused,parent.signal),{status:'unavailable'})
 for(const terms of [undefined,null,-1,366,1.5,'30'])
  assert.deepEqual(await readFinanceDraftLinks(links,{...readers,party:async id=>confirmed({id,payment_terms_days:terms})}),{status:'ready',terms:null})
})

test('both runtimes use one value per financial draft control, with absent optional values preserved',async()=>{
 const {hasUnambiguousFinanceDraft}=await import('../lib/administration/finance-draft-form.ts')
 const form=new FormData()
 form.set('kind','sales_invoice')
 form.set('net_amount','2.50')
 form.set('tax_amount','0')
 assert.equal(hasUnambiguousFinanceDraft(form),true)
 form.append('net_amount','3.50')
 assert.equal(hasUnambiguousFinanceDraft(form),false)
 form.set('net_amount','3.50')
 form.set('notes',new File(['Note'],'note.txt'))
 assert.equal(hasUnambiguousFinanceDraft(form),false)
 form.set('notes','')
 assert.equal(hasUnambiguousFinanceDraft(form),true)
})
