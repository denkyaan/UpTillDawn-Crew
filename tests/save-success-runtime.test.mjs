import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const path=new URL('../lib/save-success.ts',import.meta.url).href
const stub={
 'server-only':'export {}',
 'next/cache':'export const revalidatePath=(...args)=>globalThis.__saveSuccessFixture.revalidate(...args)',
 'next/headers':'export const cookies=async()=>globalThis.__saveSuccessFixture.cookies',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===path&&Object.hasOwn(stub,id))return {url:'data:text/javascript,'+encodeURIComponent(stub[id]),shortCircuit:true}
 return next(id,context)
}})
const {markSaveSuccess,revalidatePath}=await import(path).finally(()=>hook.deregister())
const cookie='upt-save-success'
const settings={path:'/',sameSite:'lax',secure:true,maxAge:60}

function fixture(t,failure){
 const records=[]
 globalThis.__saveSuccessFixture={
  revalidate(...args){
   records.push(['revalidate',...args])
   if(args[0]===failure)throw Error('fixture: invalidation not confirmed')
  },
  cookies:{set:(...args)=>records.push(['cookie',...args])},
 }
 t.after(()=>{delete globalThis.__saveSuccessFixture})
 return records
}

test('ordinary save feedback is scoped to this app, short-lived, and preserves all distinct confirmation messages',async t=>{
 const records=fixture(t)
 await markSaveSuccess()
 for(const key of ['event_archived','event_restored','event_closed','event_duplicated','catalog_sync_incomplete','catalog_synced'])
  await markSaveSuccess(key)
 assert.deepEqual(records,['saved','event_archived','event_restored','event_closed','event_duplicated','catalog_sync_incomplete','catalog_synced']
  .map(key=>['cookie',cookie,key,settings]))
})

test('configured work flows revalidate the matching Administration view before showing a save confirmation',async t=>{
 const records=fixture(t)
 for(const [path,office] of [
  ['/events','/portals/administration/modules/events'],
  ['/workplaces','/portals/administration/modules/workplaces'],
  ['/admin/platform','/portals/administration/modules/settings'],
  ['/inventory','/portals/administration/modules/inventory'],
  ['/personnel','/portals/administration/personnel'],
  ['/sales','/portals/administration/sales'],
  ['/timesheets','/portals/administration/timesheets'],
 ]){
  await revalidatePath(path,'page')
  assert.deepEqual(records.splice(0),[['revalidate',path,'page'],['revalidate',office],['cookie',cookie,'saved',settings]])
 }
})

test('unshared routes do not revalidate another portal',async t=>{
 const records=fixture(t)
 await revalidatePath('/settings')
 assert.deepEqual(records,[['revalidate','/settings'],['cookie',cookie,'saved',settings]])
})

test('an unconfirmed cache operation cannot create a false save confirmation in this helper',async t=>{
 const records=fixture(t,'/portals/administration/modules/events')
 await assert.rejects(revalidatePath('/events'),/invalidation not confirmed/)
 assert.deepEqual(records,[['revalidate','/events'],['revalidate','/portals/administration/modules/events']])
})
