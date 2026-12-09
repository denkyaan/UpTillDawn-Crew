import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'

/** Actual independent transactions in the ephemeral PostgreSQL fixture only. */
export async function exerciseRegisterOutcomeRace({db,staff,event,workplace,session,token,uuid}){
 const a=await db.connect(),b=await db.connect(),observer=await db.connect()
 const args=id=>['tokens',event,workplace,session,id]
 const one=async(c,sql,p)=>(await c.query(sql,p)).rows[0].value
 const book=(c,id)=>one(c,'select upt_private.settle_own_register_checkout($1,$2,$3,$4,$5,1000,$6::jsonb,1,null) value',[...args(id),JSON.stringify(token)])
 const close=(c,id)=>one(c,'select upt_private.close_own_register_unbooked_request($1,$2,$3,$4,$5,true) value',args(id))
 const [pa,pb]=await Promise.all([a,b].map(c=>one(c,'select pg_backend_pid() value')))
 assert.notEqual(pa,pb)
 for(const c of [a,b])await c.query("select set_config('qa.uid',$1,false)",[staff])
 async function waitBlocked(){
  for(let i=0;i<80;i++){
   const blockers=await one(observer,'select pg_blocking_pids($1) value',[pb])
   if(blockers.includes(pa))return
   await delay(20)
  }
  throw Error('Expected the independent operation to wait for the event lock')
 }
 const snapshots=()=>one(observer,`select jsonb_build_array(
  (select count(*) from upt_private.own_register_receipts),
  (select paper_issued from upt_private.paper_register_events where event_id=$1),
  (select count(*) from public.inventory_movements)) value`,[event])
 const before=await snapshots()
 assert.deepEqual(before,[1,5,0])
 const closedFirst=uuid(74)
 await a.query('begin')
 try{
  assert.equal((await close(a,closedFirst)).status,'closed-unbooked')
  const late=assert.rejects(book(b,closedFirst),{code:'22023',message:'own_register_attempt_closed_unbooked'})
  await waitBlocked()
  await a.query('commit')
  await late
 }finally{await a.query('rollback')}
 assert.deepEqual(await snapshots(),before)
 const bookedFirst=uuid(75)
 await a.query('begin')
 let receipt
 try{
  receipt=await book(a,bookedFirst)
  const late=close(b,bookedFirst)
  await waitBlocked()
  await a.query('commit')
  assert.deepEqual(await late,{status:'recorded',receipt})
 }finally{await a.query('rollback')}
 assert.deepEqual(await snapshots(),[2,10,0])
 // An old repeatable-read snapshot cannot see the other row after waiting.
 // The common unique outcome key still prevents both states from committing.
 const oldSnapshot=uuid(76)
 await b.query('begin isolation level repeatable read')
 await one(b,'select count(*) value from upt_private.own_register_request_outcomes')
 await a.query('begin')
 try{
  assert.equal((await close(a,oldSnapshot)).status,'closed-unbooked')
  const late=assert.rejects(book(b,oldSnapshot),{code:'23505'})
  await waitBlocked()
  await a.query('commit')
  await late
 }finally{await a.query('rollback');await b.query('rollback')}
 assert.deepEqual(await snapshots(),[2,10,0])
 assert.equal((await close(a,oldSnapshot)).status,'closed-unbooked')
 // Only the exact synthetic order from this test is removed on the disposable
 // DB so downstream fixture expectations keep their original baselines.
 await observer.query('begin')
 try{
  assert.equal((await observer.query(`delete from upt_private.own_register_receipts
   where id=$1 and event_id=$2 and station='tokens' and request_id=$3 and work_session_id=$4 and operator_id=$5`,
  [receipt.receiptId,event,bookedFirst,session,staff])).rowCount,1)
  assert.equal((await observer.query(`delete from upt_private.own_register_request_outcomes
   where event_id=$1 and station='tokens' and request_id=$2 and outcome='booked' and work_session_id=$3 and operator_id=$4`,
  [event,bookedFirst,session,staff])).rowCount,1)
  assert.equal((await observer.query(`update upt_private.paper_register_events set paper_issued=5 where event_id=$1 and paper_issued=10`,[event])).rowCount,1)
  await observer.query('commit')
 }catch(error){await observer.query('rollback');throw error}
 assert.deepEqual(await snapshots(),before)
 console.log('Concurrent register outcomes: close first denies late booking; book first returns receipt; old snapshot cannot commit a contradictory result.')
}
