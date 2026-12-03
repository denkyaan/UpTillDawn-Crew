import {readFileSync} from "node:fs"
import {pathToFileURL} from "node:url"
import assert from "node:assert/strict"

export async function verifyErrorAiAttemptLeases(modulePath){
 const {PGlite}=await import(pathToFileURL(modulePath).href)
 const db=new PGlite()
 const read=name=>readFileSync(new URL("../supabase/migrations/"+name+".sql",import.meta.url),"utf8")
 const user="00000000-0000-4000-8000-000000000001"
 const other="00000000-0000-4000-8000-000000000002"
 const as=async (uid)=>{await db.exec("set role authenticated");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid])}
 const queryValue=async(sql,params=[])=>Object.values((await db.query(sql,params)).rows[0])[0]
 try{
  await db.exec(`
   create role anon;
   create role authenticated;
   create schema auth;
   create function auth.uid() returns uuid language sql stable
    as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function public.upt_is_admin(uuid) returns boolean language sql stable as $$select false$$;
   create function public.upt_is_approved() returns boolean language sql stable as $$select true$$;
   create schema upt_private;
   create function upt_private.god_session_valid(text) returns boolean language sql stable as $$select true$$;
   create table upt_private.app_owners(user_id uuid);
   create table public.profiles(id uuid primary key);
   create table public.crew_notifications(user_id uuid,title text,body text,link text,kind text);
   create publication supabase_realtime;
   create schema cron;
   create table cron.job(jobid bigint generated always as identity,jobname text,schedule text,command text);
   create function cron.schedule(text,text,text) returns bigint language sql
    as $$insert into cron.job(jobname,schedule,command) values($1,$2,$3) returning jobid$$;
   create function cron.unschedule(bigint) returns boolean language sql
    as $$delete from cron.job where jobid=$1 returning true$$;
  `)
  await db.query("insert into public.profiles values ($1),($2)",[user,other])
  await db.exec(read("20260928090414_error_report_ai_recovery"))
  await db.exec(read("20261006065000_autonomous_error_recovery_no_maker_escalation"))
  await db.exec(read("20261203224500_error_report_ai_attempt_leases"))
  assert.equal(await queryValue("select count(*)::int from cron.job where jobname='uptilldawn-error-report-escalation'"),1)
  await as(user)
  const report=message=>queryValue("select public.upt_report_client_error('/events','Error',$1)",[message])
  const claim=id=>queryValue("select public.upt_claim_error_report_ai($1)",[id])
  const finish=(id,attempt,summary="Diagnosis")=>queryValue(`select public.upt_finish_error_report_ai_attempt(
   $1,$2,'failed','unknown','medium',$3,'Waiting for verified resolution')`,[id,attempt,summary])
  const legacyFinish=id=>queryValue(`select public.upt_finalize_error_report_ai(
   $1,'failed','unknown','medium','Legacy diagnosis','Waiting for verified resolution')`,[id])
  const {id}=await report("Stale lease fixture")
  const attemptA=await claim(id)
  assert.match(attemptA,/^[0-9a-f-]{36}$/)
  assert.equal(await claim(id),null,"Active report must not be re-claimed")
  await assert.rejects(legacyFinish(id),/Foutrapport niet beschikbaar voor verwerking/)
  await db.exec("reset role")
  assert.equal(await queryValue("select upt_private.escalate_stuck_error_reports()"),0)
  await db.query("update upt_private.error_report_ai_attempts set claimed_at=now()-interval '11 minutes' where report_id=$1",[id])
  await as(user)
  assert.deepEqual(await report("Stale lease fixture"),{id,deduplicated:true})
  assert.equal(await finish(id,attemptA),false,"An expired Worker cannot finalize before cron gets to it")
  await db.exec("reset role")
  assert.equal(await queryValue("select upt_private.escalate_stuck_error_reports()"),1,"Dedup did not extend the lease")
  assert.equal(await queryValue("select status from public.user_error_reports where id=$1",[id]),"failed")
  await as(user)
  const attemptB=await claim(id)
  assert.notEqual(attemptA,attemptB)
  assert.equal(await finish(id,attemptA),false,"Stale response cannot overwrite a new attempt")
  await as(other)
  assert.equal(await claim(id),null)
  assert.equal(await finish(id,attemptB),false,"Matching token is not sufficient for an unrelated user")
  await db.exec("set role anon")
  await assert.rejects(finish(id,attemptB),/permission denied/)
  await as(user)
  await assert.rejects(finish(id,attemptB,""),/Ongeldige AI-samenvatting/)
  assert.equal(await finish(id,attemptB),true,"Validation rollback retains the matching lease")
  assert.equal(await finish(id,attemptB),false,"Cannot notify twice from the same attempt")

  const {id:legacyId}=await report("Legacy rollback fixture")
  assert.equal(await queryValue("select public.upt_start_error_report_ai($1)",[legacyId]),true)
  await legacyFinish(legacyId)
  await db.exec("reset role")
  assert.equal(await queryValue("select count(*)::int from public.crew_notifications"),2)
  assert.equal(await queryValue("select count(*)::int from upt_private.error_report_ai_attempts"),0)
  assert.equal(await queryValue("select count(*)::int from public.user_error_reports where resolved_at is not null"),0)
  await db.query(`insert into public.user_error_reports(user_id,route,error_message,fingerprint,created_at)
   select $1,'/events','Cron bound fixture','bound-'||i,now()-interval '1 hour' from generate_series(1,101) i`,[user])
  assert.equal(await queryValue("select upt_private.escalate_stuck_error_reports()"),100)
  assert.equal(await queryValue("select upt_private.escalate_stuck_error_reports()"),1)
  assert.equal(await queryValue("select upt_private.escalate_stuck_error_reports()"),0)
  console.log("PASS error AI leases: exact current attempt, owner scope, dedup-independent expiry, bounded watchdog and legacy rollback")
 }finally{await db.close()}
}
