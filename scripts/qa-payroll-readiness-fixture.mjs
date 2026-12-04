import {pathToFileURL} from 'node:url'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {payrollCsv} from '../lib/administration/payroll-export.ts'
import {parsePayrollReadiness} from '../lib/administration/payroll-readiness.ts'
import {administrationCsvResponse} from '../modern/src/api/native-administration-exports.ts'

export async function verifyPayrollReadiness(modulePath){
 const {PGlite}=await import(pathToFileURL(modulePath).href)
 const db=new PGlite()
 try{
await db.exec(
 'create role anon; create role authenticated; create schema auth; create schema upt_administration_private;'+
 "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('fixture.uid',true),'')::uuid $$;"+
 "create function public.upt_can_manage_administration() returns boolean language sql stable as $$ select current_setting('fixture.allowed',true)='on' $$;"+
 'grant usage on schema auth,upt_administration_private to authenticated;'+
 'create table public.events(id uuid primary key,name text);'+
 'create table public.profiles(id uuid primary key,full_name text);'+
 'create table public.timesheets(event_id uuid,user_id uuid,status text,unique(event_id,user_id));'+
 'create table public.work_sessions(id uuid primary key,event_id uuid,user_id uuid,started_at timestamptz,start_time timestamptz,ended_at timestamptz,end_time timestamptz);'+
 'create table public.break_sessions(id uuid primary key,work_session_id uuid,started_at timestamptz,start_time timestamptz,ended_at timestamptz,end_time timestamptz);'
)
const migration=name=>readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8')
const prior=migration('20261030144607_administration_completion_workflows.sql')
await db.exec(prior.slice(prior.indexOf('create function upt_administration_private.payroll_rows')))
await db.exec(migration('20261203200300_administration_payroll_export_readiness.sql'))
const actor='10000000-0000-0000-0000-000000000001'
const worker='10000000-0000-0000-0000-000000000002'
const other='10000000-0000-0000-0000-000000000003'
const event='10000000-0000-0000-0000-000000000004'
const otherEvent='10000000-0000-0000-0000-000000000005'
const session='10000000-0000-0000-0000-000000000006'
const pause='10000000-0000-0000-0000-000000000007'
const overlap='10000000-0000-0000-0000-000000000008'
const now="2026-03-29T01:00:00.123456+01:00"
const until="2026-03-29T03:00:00.123456+02:00"
const scalar=async(sql,params=[]) => (await db.query(sql,params)).rows[0].result
const read=async(id=event) => scalar('select public.upt_administration_payroll_export_readiness($1) result',[id])
const rows=async(id=event) => scalar('select public.upt_administration_payroll_rows($1) result',[id])
const admin=()=>db.exec("set role authenticated")
const owner=()=>db.exec("reset role")
await db.exec("set time zone 'Europe/Brussels'")
await db.query("insert into public.events values($1,'Disposable payroll'),($2,'Unrelated event')",[event,otherEvent])
await db.query("insert into public.profiles values($1,'Synthetic worker'),($2,'Synthetic second worker')",[worker,other])
await db.query("select set_config('fixture.uid',$1,false),set_config('fixture.allowed','on',false)",[actor])
await admin()
assert.deepEqual(parsePayrollReadiness(await read()),{state:'no_approved',approved:0,submitted:0,rejected:0,sessions:0})
assert.deepEqual(await rows(),[])
await owner()
await db.query("insert into public.timesheets values($1,$2,'approved'),($1,$3,'submitted'),($4,$2,'locked')",[event,worker,other,otherEvent])
await admin()
assert.equal((await read()).state,'no_sessions')
assert.deepEqual(await rows(),[])
await owner()
await db.query("insert into public.work_sessions values($1,$2,$3,$4,null,$5,null)",[session,event,worker,now,until])
await db.query("insert into public.break_sessions values($1,$2,'2026-03-29T00:15:00Z',null,'2026-03-29T00:30:00Z',null)",[pause,session])
const actualPgTimestamp=await scalar("select (jsonb_build_object('t',$1::timestamptz)->>'t') result",[now])
assert.match(actualPgTimestamp,/\+01:00$/)
await admin()
const status=await read()
assert.deepEqual(parsePayrollReadiness(status),{state:'ready',approved:1,submitted:1,rejected:0,sessions:1})
assert.deepEqual(Object.keys(status).sort(),['approved','rejected','sessions','state','submitted'])
const exported=await rows()
const originalRows=await scalar('select jsonb_agg(r) result from upt_administration_private.payroll_rows($1) r',[event])
assert.equal(originalRows[0].started_at,actualPgTimestamp)
assert.throws(()=>payrollCsv(originalRows),/Invalid approved payroll row/)
assert.equal(exported[0].started_at,'2026-03-29T00:00:00.123Z')
assert.equal(exported[0].ended_at,'2026-03-29T01:00:00.123Z')
assert.equal(exported[0].gross_seconds,3600)
assert.equal(exported[0].break_seconds,900)
assert.equal(exported[0].net_seconds,2700)
const csv=payrollCsv(exported)
assert.ok(csv.includes('"3600";"900";"2700";"0.750000"'))
const dbExport={rpc:async(name,args)=>{
 if(name==='upt_can_manage_administration')return {data:await scalar('select public.upt_can_manage_administration() result'),error:null}
 try{return {data:await rows(args.p_event),error:null}}catch(error){return {data:null,error}}
}}
const native=await administrationCsvResponse(dbExport,'payroll',event)
assert.equal(native.status,200)
assert.equal(Buffer.from(await native.arrayBuffer()).toString("utf8"),csv)
assert.equal(await administrationCsvResponse(dbExport,'payroll',otherEvent).then(r=>r.status),422)
await db.exec("set fixture.allowed='off'")
await assert.rejects(read(),{code:'42501'})
await assert.rejects(rows(),{code:'42501'})
assert.equal(await administrationCsvResponse(dbExport,'payroll',event).then(r=>r.status),403)
await db.exec("set fixture.allowed='on'; set fixture.uid=''")
await assert.rejects(read(),{code:'42501'})
await db.exec("reset role; set role anon")
await assert.rejects(read(),{code:'42501'})
await db.exec('reset role')
await db.query("select set_config('fixture.uid',$1,false)",[actor])
await db.query('update public.work_sessions set ended_at=null where id=$1',[session])
await admin()
assert.equal((await read()).state,'correction_required')
await assert.rejects(rows(),/Approved time records require correction/)
await owner()
await db.query('update public.work_sessions set ended_at=$2 where id=$1',[session,until])
await db.query("insert into public.break_sessions values($1,$2,'2026-03-29T00:20:00Z',null,'2026-03-29T00:40:00Z',null)",[overlap,session])
await admin()
assert.equal((await read()).state,'correction_required')
await owner()
await db.query('delete from public.break_sessions where id=$1',[overlap])
await db.query("update public.work_sessions set ended_at=ended_at+interval '1 millisecond' where id=$1",[session])
await admin()
assert.equal((await read()).state,'correction_required')
await owner()
await db.query('update public.work_sessions set ended_at=$2 where id=$1',[session,until])
await db.query("update public.events set name=U&'\\00A0\\FEFF' where id=$1",[event])
await admin()
assert.equal((await read()).state,'correction_required')
await owner()
await db.query("update public.events set name='Disposable payroll' where id=$1",[event])
await db.query("insert into public.work_sessions (id,event_id,user_id,started_at,ended_at) select gen_random_uuid(),$1,$2,'2026-03-29T04:00:00Z','2026-03-29T05:00:00Z' from generate_series(1,10000)",[event,worker])
await admin()
assert.equal((await read()).state,'too_large')
await assert.rejects(rows(),/Payroll export exceeds 10000 sessions/)
 }finally{await db.close()}
 console.log('PASS disposable PostgreSQL: statuses, aggregate only, old native timestamp regression, both CSV entry functions, DST, overlap, open session, fractional time, authorization, event isolation, limit.')
}
