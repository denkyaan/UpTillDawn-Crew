import test from 'node:test'
import assert from 'node:assert/strict'
import {readCurrentOperatorRegister} from '../lib/venue/current-operator-register.ts'

const id=n=>'f0400000-0000-4000-8000-'+String(n).padStart(12,'0')
const expected={eventId:id(1),workplaceId:id(2)}
const base={...expected,workSessionId:id(3)}
test('current station comes from exact confirmed workspace, not a station or name on the requested page',()=>{
 for(const station of ['tokens','bar','merch']){
  const scope={...base,station}
  assert.deepEqual(readCurrentOperatorRegister(expected,scope),{status:'ready',scope})
  assert.deepEqual(readCurrentOperatorRegister(expected,{...scope,eventId:id(4)}),{status:'different-workplace'})
  assert.deepEqual(readCurrentOperatorRegister(expected,{...scope,workplaceId:id(4)}),{status:'different-workplace'})
 }
})
test('unavailable and malformed results do not become proof of an inactive shift',()=>{
 assert.deepEqual(readCurrentOperatorRegister(expected,null),{status:'inactive'})
 for(const value of [undefined,[],{}, {...base,station:'inkom'},{...base,station:'bar',workSessionId:undefined},
  {...base,station:'bar',actorId:id(4)}]){
  assert.deepEqual(readCurrentOperatorRegister(expected,value),{status:'unavailable'})
 }
})

test('incomplete workplace cards and partial receipts cannot advertise a cashier',()=>{
 const scope={...base,station:'merch'}
 for(const invalid of [{...expected,eventId:''},{...expected,workplaceId:'old-card'}]){
  assert.deepEqual(readCurrentOperatorRegister(invalid,null),{status:'unavailable'})
  assert.deepEqual(readCurrentOperatorRegister(invalid,scope),{status:'unavailable'})
 }
 const {workSessionId,...withoutSession}=scope
 assert.deepEqual(readCurrentOperatorRegister(expected,{...withoutSession,workSession:workSessionId}),{status:'unavailable'})
 const {workplaceId,...withoutWorkplace}=scope
 assert.deepEqual(readCurrentOperatorRegister(expected,{...withoutWorkplace,workplaceId:'not-yet-confirmed'}),{status:'unavailable'})
})
