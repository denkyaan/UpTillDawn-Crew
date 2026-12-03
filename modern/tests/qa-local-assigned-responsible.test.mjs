import test from 'node:test'
import assert from 'node:assert/strict'
import {assignedResponsibleFixture} from './qa-local-assigned-responsible.mjs'
const local={
 UPT_LOCAL_ASSIGNED_RESPONSIBLE_QA:'1',
 NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321',
 BOT_SUPABASE_URL:'http://127.0.0.1:54321',
 BOT_DB_URL:'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
}
test('the assigned role browser cohort requires explicit enable and exact disposable endpoints',()=>{
 for(const [key,value] of [
  ['UPT_LOCAL_ASSIGNED_RESPONSIBLE_QA','0'],
  ['NEXT_PUBLIC_SUPABASE_URL','https://outside.invalid'],
  ['BOT_SUPABASE_URL','http://localhost:54321'],
  ['BOT_DB_URL','postgresql://postgres@127.0.0.1:54322/postgres']
 ])assert.throws(()=>assignedResponsibleFixture({...local,[key]:value}),{name:'AssertionError'})
 const one=assignedResponsibleFixture(local),two=assignedResponsibleFixture(local)
 assert.match(one.name,/^Assigned QA [a-f0-9]{8}$/)
 assert.notEqual(one.name,two.name)
 assert.notEqual(one.assignedName,one.otherName)
})
