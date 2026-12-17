import test from 'node:test'
import assert from 'node:assert/strict'
import {hasHelpId,observeIncidentRows} from '../lib/events/incident-observations.ts'

test('Help list observations accept confirmed absence but not transport, list or row failures',()=>{
 const fixture={id:'fixture',event_id:'event'}
 const valid=row=>hasHelpId(row.id)&&hasHelpId(row.event_id)
 const read=(data,error=null)=>observeIncidentRows({data,error},valid)
 assert.deepEqual(read([]),[])
 assert.deepEqual(read([fixture]),[fixture])
 for(const data of [null,undefined,{},[[fixture]],[null],[7],[fixture,{id:'',event_id:'event'}],[{...fixture,event_id:null}]]){
  assert.equal(read(data),null)
 }
 assert.equal(read([fixture],new Error('expected fixture outage')),null)
 assert.equal(hasHelpId('   '),false)
})
