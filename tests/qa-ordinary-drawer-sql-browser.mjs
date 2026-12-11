import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {setTimeout as delay} from 'node:timers/promises'
import {build} from 'esbuild'
import {chromium} from 'playwright'

export async function checkOrdinaryDrawerSqlBrowser({db,q,single,localActor,uuid,event,otherEvent,otherDesk,ownTokens,staff,another,manager,session}){
 // Only isolated PGlite receives the activation SQL and these test records.
 // The caller rolls back the entire fixture before continuing normal checks.
 assert.equal(await single('select public.upt_ordinary_drawer_closeout_ready() value'),true)
 const signed=async(actor,sql,params=[])=>{
  await db.exec('savepoint signed_drawer_call')
  try{
   await localActor(actor)
   await db.exec('set local role authenticated')
   const result=await single(sql,params)
   await db.exec('reset role; release savepoint signed_drawer_call')
   return result
  }catch(error){
   await db.exec('rollback to savepoint signed_drawer_call; release savepoint signed_drawer_call')
   throw error
  }
 }
 const station='tokens'
 const scope={eventId:event,workplaceId:ownTokens}
 const names={[ownTokens]:'Tokens A'}
 const bundle=await build({stdin:{sourcefile:'fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
  import React from 'react'
  import {createRoot} from 'react-dom/client'
  import {OrdinaryDrawerCloseout} from './components/sales/ordinary-drawer-closeout'
  async function rpc(name,args){
   const response=await fetch('/fixture',{method:'POST',body:JSON.stringify({name,args})})
   return response.json()
  }
  createRoot(document.querySelector('main')).render(<OrdinaryDrawerCloseout locale="nl" scope={${JSON.stringify(scope)}}
   names={${JSON.stringify(names)}} rpc={rpc}/>)
 `},bundle:true,jsx:'automatic',write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'}})
 const listSql='select public.upt_own_register_admin_drawer_windows($1,$2) value'
 const countSql='select public.upt_own_register_admin_drawer_count($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) value'
 const planSql='select public.upt_own_register_admin_plan_drawer($1,$2,$3,$4,$5,$6) value'
 const changeSql='select public.upt_own_register_admin_change_drawer($1,$2,$3,$4,$5,$6,$7,$8) value'
 const count=(actor,command,period)=>signed(actor,countSql,[command,event,ownTokens,station,period,null,null,null,null,null])
 let savedPlan, correction, responseLost=false, stale=false, submitted=0, queue=Promise.resolve()
 const server=createServer(async(req,res)=>{
  if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle.outputFiles[0].contents)}
  if(req.method!=='POST'){
   res.setHeader('content-type','text/html')
   return res.end('<!doctype html><meta name="viewport" content="width=device-width"><main></main><script src="/fixture.js"></script>')
  }
  let body='';for await(const chunk of req)body+=chunk
  const {name,args}=JSON.parse(body)
  res.setHeader('content-type','application/json')
  const respond=(data,error=null)=>res.end(JSON.stringify({data,error}))
  // Serialize the local fixture's use of one PGlite session.
  const call=queue.then(async()=>{
   assert.equal(args.p_event,event);assert.equal(args.p_workplace,ownTokens)
   if(name==='upt_own_register_admin_drawer_windows')return signed(manager,listSql,[args.p_event,args.p_workplace])
   if(name==='upt_own_register_admin_plan_drawer'){
    savedPlan=await signed(manager,planSql,[args.p_event,args.p_workplace,args.p_station,args.p_window,args.p_start,args.p_end])
    return savedPlan
   }
   if(name==='upt_own_register_admin_change_drawer'){
    const result=await signed(manager,changeSql,[args.p_event,args.p_workplace,args.p_station,args.p_window,args.p_change,args.p_start,args.p_end,args.p_confirmed])
    if(args.p_start)correction=result
    return result
   }
   assert.equal(name,'upt_own_register_admin_drawer_count')
   if(args.p_command==='confirm'){
    submitted++
    if(stale){
     stale=false
     // Model a late fixture receipt recorded inside the selected window after
     // the browser fetched its snapshot. The database must deny this submit.
     await q(`insert into upt_private.own_register_receipts(event_id,workplace_id,work_session_id,operator_id,station,request_id,
      original_cents,cash_cents,issued_vouchers,redeemed_half_units,operation_lines,recorded_at)
      select $1,$2,$3,$4,'tokens',$5,1000,1000,5,0,'[{"quantity":1}]',starts_at
      from upt_private.own_register_drawer_windows where id=$6`,[event,ownTokens,session,staff,uuid(919),args.p_window])
     await q('update upt_private.paper_register_events set paper_issued=paper_issued+5 where event_id=$1',[event])
    }
   }
   const data=await signed(manager,countSql,[args.p_command,args.p_event,args.p_workplace,args.p_station,args.p_window,
    args.p_request??null,args.p_fingerprint??null,args.p_opening??null,args.p_counted??null,args.p_confirmed??null])
   if(args.p_command==='confirm'&&!responseLost){responseLost=true;return null}
   return data
  })
  queue=call.catch(()=>undefined)
  try{
   const data=await call
   if(data===null)return respond(null,{code:'network'})
   respond(data)
  }catch(error){respond(null,{code:error.code??'fixture'})}
 })
 let browser
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const origin='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'})
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
  const page=await context.newPage()
  page.setDefaultTimeout(10000)
  const route=origin+'/portals/administration/sales'
  await page.goto(route)
  const load=page.getByRole('button',{name:'Kasvensters laden',exact:true})
  const review=page.getByRole('button',{name:'Bekijk telling',exact:true})
  await load.click()
  const planner=page.locator('[data-drawer-planner]'),date=planner.locator('input[type=datetime-local]')
  // Fixed daylight dates are well within the fixture event; no machine-local
  // timezone influences the input the browser sends.
  await planner.getByRole('combobox').selectOption(ownTokens)
  await date.nth(0).fill('2097-06-01T22:00');await date.nth(1).fill('2097-06-02T03:00')
  await planner.getByRole('button',{name:'Kasvenster opslaan',exact:true}).click()
  await planner.getByText('Kasvenster ingepland',{exact:true}).waitFor()
  assert.equal(savedPlan.station,station)
  assert.equal(new Date(savedPlan.startsAt).toISOString(),'2097-06-01T20:00:00.000Z')
  const select=page.locator('section[data-ordinary-drawer-closeout] > div select')
  await select.selectOption(savedPlan.id);await review.click()
  await page.getByText('Dit kasvenster loopt nog.',{exact:false}).waitFor()
  await assert.rejects(count(staff,'preview',savedPlan.id),{code:'42501'})
  await q('insert into upt_private.app_owners(user_id) values($1)',[manager])
  await assert.rejects(count(manager,'preview',savedPlan.id),{code:'42501'})
  await q('delete from upt_private.app_owners where user_id=$1',[manager])
  assert.equal((await signed(manager,listSql,[otherEvent,otherDesk])).status,'inactive')
  await assert.rejects(signed(manager,planSql,[otherEvent,otherDesk,station,uuid(920),savedPlan.startsAt,savedPlan.endsAt]),{code:'42501'})

  await page.locator('[data-drawer-change=replace]').click()
  await date.nth(0).fill('2097-06-01T22:15');await date.nth(1).fill('2097-06-02T03:00')
  await planner.getByRole('checkbox').check()
  await planner.getByRole('button',{name:'Correctie opslaan',exact:true}).click()
  await page.locator('[data-drawer-change-notice=corrected]').waitFor()
  await select.selectOption(correction.changeId)
  await page.locator('[data-drawer-change=cancel]').click()
  await planner.getByRole('checkbox').check()
  await planner.getByRole('button',{name:'Annulering bevestigen',exact:true}).click()
  await page.locator('[data-drawer-change-notice=cancelled]').waitFor()
  assert.equal(await single('select count(*)::int value from upt_private.own_register_drawer_windows where cancelled_at is not null'),2)
  // Preserve the unrelated historical receipt and display its own explicit
  // warning. The synthetic period, not the historical sale, is set up here.
  const orphan=uuid(924)
  await q(`insert into upt_private.own_register_drawer_windows(id,workplace_id,station,starts_at,ends_at,registered_at)
   select $3,$2,'tokens',recorded_at-interval '10 milliseconds',recorded_at+interval '10 milliseconds',recorded_at-interval '1 minute'
   from upt_private.own_register_receipts where event_id=$1 and workplace_id=$2 and request_id=$4`,[event,ownTokens,orphan,uuid(29)])
  await load.click();await select.selectOption(orphan);await review.click()
  await page.getByText('Dit venster bevat niet-toegewezen cashbonnen.',{exact:false}).waitFor()

  // Use two independently signed, normally clocked-in staff accounts and
  // the exact tracked ordinary cashier checkout RPC, not fixture inserts.
  // Earlier receipts were inserted by the broader storage fixture. Align its
  // synthetic opening paper ledger before exercising the real checkout RPC.
  await q('update upt_private.paper_register_events set paper_issued=(select sum(issued_vouchers)::int from upt_private.own_register_receipts where event_id=$1) where event_id=$1',[event])
  const staffPairs=[[staff,uuid(914),uuid(916)],[another,uuid(915),uuid(917)]]
  await q("update public.work_sessions set status='completed',ended_at=now() where id=$1",[session])
  for(const [actor,shift,workSession] of staffPairs){
   await q("insert into public.shifts values($1,$2,$3,$4,'active','accepted','event',clock_timestamp()-interval '1 minute',clock_timestamp()+interval '20 minutes')",[shift,actor,event,ownTokens])
   await q("insert into public.work_sessions values($1,$2,$3,$4,'active',clock_timestamp(),null)",[workSession,actor,event,shift])
  }
  const short=uuid(923),idOne=uuid(925),idTwo=uuid(926)
  // Bracket real settlement without changing the environment clock or waiting
  // for a UI minute boundary. The separate UI-scheduled 2097 period stays open.
  const boundary=await single(`insert into upt_private.own_register_drawer_windows(id,workplace_id,station,starts_at,ends_at,registered_at)
    values($1,$2,'tokens',clock_timestamp()-interval '500 milliseconds',clock_timestamp()+interval '7 seconds',clock_timestamp()-interval '1 second')
    returning ends_at value`,[short,ownTokens])
  const book=(actor,workSession,request)=>signed(actor,
   `select public.upt_own_register_staff_operational('checkout','tokens',$1,$2,$3,$4,1000,$5::jsonb,1) value`,
   [event,ownTokens,workSession,request,JSON.stringify([{amountCents:1000,quantity:1}])])
  const first=await book(staff,staffPairs[0][2],idOne)
  const second=await book(another,staffPairs[1][2],idTwo)
  assert.ok(first.receiptId);assert.ok(second.receiptId);assert.notEqual(first.receiptId,second.receiptId)
  assert.deepEqual(await book(staff,staffPairs[0][2],idOne),first)
  assert.equal(await single('select count(*)::int value from upt_private.own_register_receipts where drawer_window_id=$1',[short]),2)
  await delay(Math.max(0,new Date(boundary).getTime()-Date.now()+150))
  const initial=await count(manager,'preview',short)
  assert.equal(initial.status,'ready')
  assert.equal(initial.bookedCents,2000)
  await load.click();await select.selectOption(short);await review.click()
  const fields=page.locator('input[inputmode=decimal]')
  const confirm=page.getByRole('button',{name:'Telling definitief bevestigen',exact:true})
  const fill=async counted=>{
   await fields.nth(0).fill('5,00');await fields.nth(1).fill(counted);await page.getByRole('checkbox').check()
  }
  await fill('25,00');stale=true;await confirm.click()
  await page.getByText('De gegevens konden niet worden bevestigd.',{exact:false}).waitFor()
  assert.equal(await count(manager,'read',short),null)
  await review.click();await fill('35,50');await confirm.click()
  await page.getByText('De gegevens konden niet worden bevestigd.',{exact:false}).waitFor()
  assert.equal((await count(manager,'read',short)).differenceCents,50)
  await review.click();await page.getByRole('heading',{name:'Telling opgeslagen',exact:true}).waitFor()
  assert.equal(submitted,2,'stale attempt plus stored count; rechecking never writes')
  assert.equal(await single('select count(*)::int value from upt_private.own_register_drawer_counts where drawer_window_id=$1',[short]),1)
  assert.equal((await count(manager,'read',short)).receiptCount,3)
  const outside=await book(staff,staffPairs[0][2],uuid(927))
  assert.ok(outside.receiptId,'normal cashier works even when no drawer is planned')
  assert.equal(await single('select drawer_window_id value from upt_private.own_register_receipts where id=$1',[outside.receiptId]),null)
  assert.equal((await count(manager,'read',short)).receiptCount,3,'a later outside sale must not change an already confirmed count')
  assert.equal(page.url(),route)
  console.log('PASS signed browser and ordinary staff settlement: plan, two active staff, external/Maker/crew restrictions, open/orphan/stale, one saved confirmation after lost response')
 }finally{
  await queue
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
 }
}
