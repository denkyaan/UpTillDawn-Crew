import test from 'node:test'
import assert from 'node:assert/strict'
import {profileWorkplaceChoice} from '../lib/crew/profile-workplace-choice.ts'

test('profile workplace selection never substitutes a replacement or implies an empty catalogue is editable',()=>{
 const first={id:'fixture-first'},second={id:'fixture-second'}
 for(const [preferred,options,kind,value] of [
  ['archived',[],'empty',''],
  [null,[],'empty',''],
  ['archived',[first,second],'missing',''],
  [undefined,[first],'none',''],
  [null,[first],'none',''],
  ['', [first],'none',''],
  [first.id,[second,first],'available',first.id],
  [second.id,[first,second],'available',second.id],
 ])assert.deepEqual(profileWorkplaceChoice(preferred,options),{kind,value})
})
