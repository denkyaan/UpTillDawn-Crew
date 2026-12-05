import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const {PGlite}=await import(pathToFileURL(process.argv[2]).href)
const db=new PGlite()
const maker='00000000-0000-4000-8000-000000000001'
const other='00000000-0000-4000-8000-000000000002'
const signedToken='fixture-maker-token-00000000000000000001'
const rpc=(t,check)=>db.query('select public.upt_god_sql_diagnostics($1,$2) result',[t,check]).then(r=>r.rows[0].result)
async function actor(uid){
 await db.exec('reset role')
 await db.query("select set_config('qa.uid',$1,false)",[uid??''])
 await db.exec(uid?'set role authenticated':'set role anon')
}
try{
 await db.exec(`
  create role anon;create role authenticated;create schema auth;create schema upt_private;create schema supabase_migrations;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('qa.uid',true),'')::uuid $f$;
  create schema extensions;
  create function extensions.digest(t text,h text) returns bytea language sql immutable as $f$
   select case when h='sha256' then sha256(convert_to(t,'UTF8')) end
  $f$;
  create function upt_private.is_app_owner(id uuid) returns boolean language sql stable as $f$ select id='${maker}' $f$;
  create table upt_private.god_mode_sessions(token_hash bytea primary key,expires_at timestamptz not null);
  insert into upt_private.god_mode_sessions values(extensions.digest('${signedToken}','sha256'),now()+interval '1 hour');
  create table public.events(id int primary key,internal_note text);insert into events values(1,'must not be read');
  create table supabase_migrations.schema_migrations(version text primary key,statement text);
  insert into supabase_migrations.schema_migrations
   select (20260000000000+g)::text,'must not be read' from generate_series(1,25) g;
 `)
 const version=await readFile(new URL('../supabase/migrations/20261006220000_god_mode_owner_bound_sessions.sql',import.meta.url),'utf8')
 const guard=version.split('create or replace function public.upt_god_login')[0]
 assert.match(guard,/revoke all on function upt_private.god_session_valid/)
 await db.exec(guard)
 await db.exec(await readFile(new URL('../supabase/migrations/20261205140000_owner_bound_god_sql_diagnostics.sql',import.meta.url),'utf8'))
 await actor(null);await assert.rejects(rpc(signedToken,'schema'),{code:'42501'})
 await actor(other);await assert.rejects(rpc(signedToken,'connection'),{code:'42501'})
 await actor(maker);await assert.rejects(rpc('wrong','connection'),{code:'42501'})
 assert.deepEqual(await rpc(signedToken,'connection'),{ok:true,mode:'managed-diagnostics',readOnly:true})
 const state=await rpc(signedToken,'schema')
 assert.equal(state.readOnly,true)
 assert.equal(state.relations.find(i=>i.name==='events').exists,true)
 assert.equal(state.relations.find(i=>i.name==='work_sessions').exists,false)
 assert.doesNotMatch(JSON.stringify(state),/must not be read/)
 const history=await rpc(signedToken,'migrations')
 assert.equal(history.versions.length,20)
 assert.equal(history.versions[0],'20260000000025')
 assert.doesNotMatch(JSON.stringify(history),/must not be read/)
 await assert.rejects(rpc(signedToken,'select * from events'),{code:'22023'})
 await assert.rejects(db.exec('select * from public.events'),{code:'42501'})
 await db.exec("reset role; update upt_private.god_mode_sessions set expires_at=now()-interval '1 second'")
 await actor(maker)
 await assert.rejects(rpc(signedToken,'schema'),{code:'42501'})
 await db.exec('reset role')
 assert.deepEqual((await db.query('select * from public.events')).rows,[{id:1,internal_note:'must not be read'}])
 console.log('Managed Maker SQL diagnostics: signed project-local connection metadata, allowed schema check and recent version IDs only; anonymous, wrong/expired scope, arbitrary SQL and underlying records denied.')
}finally{await db.close()}
