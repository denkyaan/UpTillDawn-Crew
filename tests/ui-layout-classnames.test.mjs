import test from 'node:test'
import assert from 'node:assert/strict'
import {cn} from '../lib/utils.ts'

test('navigation and form controls retain focus styles and only replace conflicting spacing',()=>{
 const actual=cn('block px-4 py-2 focus-visible:ring-2',
  [false,{'aria-expanded:bg-violet-600':true,'pointer-events-none':false}],
  'px-2 lg:px-6 focus-visible:ring-violet-400')
 assert.deepEqual(actual.split(' '),[
  'block','py-2','focus-visible:ring-2','aria-expanded:bg-violet-600',
  'px-2','lg:px-6','focus-visible:ring-violet-400',
 ])
})

test('mobile, dark, disabled and focus styling can coexist without reviving absent base classes',()=>{
 const actual=cn(undefined,null,false,[],{
  'hidden':false,'opacity-25':false,'disabled:opacity-50':true,
 },['opacity-90','sm:opacity-100','dark:opacity-75','disabled:opacity-30'],
 'focus-visible:outline-none')
 assert.deepEqual(actual.split(' '),[
  'opacity-90','sm:opacity-100','dark:opacity-75','disabled:opacity-30','focus-visible:outline-none',
 ])
 assert.equal(cn(undefined,false,null,'',[]),'')
})
