import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedSalesExportDesk,salesExportFilename,salesExportScope} from '../lib/sales/sales-export-scope.ts'

const event='ac100000-1000-4000-8000-000000000001'
const workplace='ac100000-1000-4000-8000-000000000002'
const other='ac100000-1000-4000-8000-000000000003'
const params=pairs=>new URLSearchParams(pairs)

test('sales export accepts an event, optionally one workplace, and normalizes UUIDs',()=>{
 assert.deepEqual(salesExportScope(params({event:event.toUpperCase()})),{eventId:event,workplaceId:null})
 assert.deepEqual(salesExportScope(params({event,workplace:workplace.toUpperCase()})),{eventId:event,workplaceId:workplace})
 assert.equal(salesExportFilename(event,null),'uptilldawn-sales-'+event+'.xlsx')
 assert.equal(salesExportFilename(event,workplace),'uptilldawn-sales-'+event+'-workplace-'+workplace+'.xlsx')
})

test('missing, malformed and ambiguous scope cannot pick a different export',()=>{
 for(const pairs of [
  [],[['event','']], [['event','bad']], [['event',event],['event',event]],
  [['event',event],['workplace','']], [['event',event],['workplace','unknown']],
  [['event',event],['workplace',workplace],['workplace',other]],
 ]) assert.equal(salesExportScope(params(pairs)),null,JSON.stringify(pairs))
})

test('desk confirmation distinguishes a missing row from a failed, invalid or mismatched read',async()=>{
 const data={id:workplace,event_id:event,name:'Kassa tokens'}
 const read=(data,error=null)=>()=>Promise.resolve({data,error})
 const confirm=(data,error)=>confirmedSalesExportDesk(event,workplace,read(data,error))
 assert.deepEqual(await confirm(data),{id:workplace,name:'Kassa tokens'})
 assert.equal(await confirm(null),null)
 await assert.rejects(confirm(data,new Error('timeout')),/Sales workplace unavailable/)
 for(const row of [{...data,id:other},{...data,event_id:other},{...data,name:null}]){
  await assert.rejects(confirm(row),/Mismatched sales workplace/)
 }
})
