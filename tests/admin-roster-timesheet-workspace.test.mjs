import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {canOpenAdminWorkflow} from '../lib/administration/admin-workflow-scope.ts'
import {adminAdministrationHref} from '../lib/admin-administration-navigation.ts'

test('both Admin workflow entry points reject blocked or inactive Admin mode',()=>{
 const head={isAdmin:true,realIsAdmin:true,isOwner:false,approved:true,account_blocked:false}
 assert.equal(canOpenAdminWorkflow(head),true)
 assert.equal(canOpenAdminWorkflow({...head,realIsAdmin:false,isOwner:true,approved:false}),true)
 for(const denied of [{...head,isAdmin:false},{...head,realIsAdmin:false},{...head,approved:false},{...head,account_blocked:true},{...head,isOwner:true,account_blocked:true}]){
  assert.equal(canOpenAdminWorkflow(denied),false)
 }
 for(const slug of ['rosters','timesheets']){
  assert.equal(adminAdministrationHref('admin-'+slug),'/admin/management/'+slug)
  const shared=readFileSync('app/(app)/portals/administration/'+slug+'/page.tsx','utf8')
  const wrapper=readFileSync('app/(app)/admin/management/'+slug+'/page.tsx','utf8')
  assert.match(wrapper,/return (?:AdministrationTimesheets|RostersPage)\(\{(?:searchParams,)?workspace:"admin"\}\)/)
  const block=shared.indexOf('if(workspace==="admin"&&!canOpenAdminWorkflow(access.user))redirect("/unauthorized")')
  assert.ok(block>=0)
  assert.ok(block<shared.indexOf(slug==='rosters'?'db.from("events")':"access.db.from('timesheets')"))
 }
})
