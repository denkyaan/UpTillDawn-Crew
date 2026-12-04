import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {eventSteps} from '../lib/events/event-lifecycle-checklist.ts'

const {PGlite}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite')
const db=new PGlite()
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const [admin,crew,blocked,first,second,closed,archived]=Array.from({length:7},(_,i)=>uuid(i+1))
const role=async name=>{
 await db.exec('reset role')
 await db.query("select set_config('qa.uid',$1,false)",[name||''])
 await db.exec(name?'set role authenticated':'set role anon')
}
const read=async event=>(await db.query('select public.upt_admin_event_lifecycle_get($1) data',[event])).rows[0].data
const set=async(event,key,state)=>(await db.query('select public.upt_admin_event_lifecycle_set($1,$2,$3) data',[event,key,state])).rows[0].data
try{
 await db.exec(`
 create role anon;create role authenticated;
 create schema auth;create schema upt_private;
 create function auth.uid() returns uuid language sql stable as $f$select nullif(current_setting('qa.uid',true),'')::uuid$f$;
 create function public.upt_is_approved() returns boolean language sql stable as $f$select auth.uid() in ('${crew}','${admin}')$f$;
 create function public.upt_is_admin(p_actor uuid) returns boolean language sql stable as $f$select p_actor in ('${admin}','${blocked}')$f$;
 grant usage on schema auth,upt_private to authenticated,anon;
 create table events(id uuid primary key,status text not null);
 insert into events values ('${first}','draft'),('${second}','live'),('${closed}','closed'),('${archived}','archived');
 `)
 await db.exec(await readFile(new URL('../supabase/migrations/20261204201500_admin_event_lifecycle_checklist.sql',import.meta.url),'utf8'))
 for(const actor of [null,crew,blocked]){
  await role(actor)
  await assert.rejects(read(first),{code:'42501'})
  await assert.rejects(set(first,'budget','complete'),{code:'42501'})
 }
 await role(admin)
 assert.deepEqual(await read(first),{})
 assert.deepEqual(await read(second),{})
 await assert.rejects(db.query('select * from upt_private.admin_event_lifecycle_steps'),{code:'42501'})
 await assert.rejects(set(first,'safetyPlan','not_applicable'),{code:'22023'})
 await assert.rejects(set(first,'invalid','complete'),{code:'22023'})
 for(const [key,def] of Object.entries(eventSteps)){
  if(def.source==='automatic')await assert.rejects(set(first,key,'complete'),{code:'22023'})
  else assert.equal((await set(first,key,def.optional?'not_applicable':'complete'))[key].state,def.optional?'not_applicable':'complete')
 }
 const before=(await read(first)).budget
 assert.deepEqual((await set(first,'budget','complete')).budget,before)
 assert.equal((await set(first,'budget','blocked')).budget.state,'blocked')
 assert.equal((await set(first,'budget','open')).budget,undefined)
 assert.deepEqual(await read(second),{})
 assert.equal((await set(closed,'timesheets','complete')).timesheets.state,'complete')
 await assert.rejects(set(archived,'budget','complete'),{code:'22023'})
 assert.deepEqual(await read(archived),{})
 await db.exec('reset role')
 assert.deepEqual((await db.query('select status from events order by id')).rows.map(x=>x.status),['draft','live','closed','archived'])
 const audit=(await db.query('select distinct updated_by from upt_private.admin_event_lifecycle_steps')).rows
 assert.deepEqual(audit,[{updated_by:admin}])
 console.log('Event checklist: actor, roles, cross-event separation, signed persistence and reopen, automatic steps, optional states and read-only archives checked.')
}finally{await db.close()}
