import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {createClient} from '@supabase/supabase-js'
import {createServerClient} from '@supabase/ssr'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const db='http://127.0.0.1:54321'
const pg='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const original='http://127.0.0.1:3000'
export function assignedResponsibleFixture(env=process.env){
 assert.equal(env.UPT_LOCAL_ASSIGNED_RESPONSIBLE_QA,'1')
 assert.equal(env.NEXT_PUBLIC_SUPABASE_URL,db)
 assert.equal(env.BOT_SUPABASE_URL,db)
 assert.equal(env.BOT_DB_URL,pg)
 const ids={event:randomUUID(),assigned:randomUUID(),other:randomUUID()}
 const name='Assigned QA '+ids.event.slice(0,8),assignedName='QA own workstation',otherName='QA unrelated workstation'
 const setup=`
BEGIN;
CREATE TEMP TABLE qa_assigned_actor ON COMMIT DROP AS
 SELECT p.id FROM auth.users u JOIN public.profiles p USING(id)
 WHERE u.email='bot-02-responsible-fr@bots.uptilldawn.test'
   AND p.approved AND NOT p.account_blocked AND p.role='responsible_lead';
DO $$ BEGIN
 IF (SELECT count(*) FROM qa_assigned_actor)<>1 THEN RAISE EXCEPTION 'exact disposable Responsible missing'; END IF;
END $$;
INSERT INTO public.events(id,name,start_date,end_date,start_at,end_at,status,created_by)
 SELECT :'event'::uuid, :'name', now()-interval '15 minutes',now()+interval '2 hours',
 now()-interval '15 minutes',now()+interval '2 hours','active',id FROM qa_assigned_actor;
INSERT INTO public.workplaces(id,event_id,name,sort_order) VALUES
 (:'assigned'::uuid,:'event'::uuid,:'assignedName',10),
 (:'other'::uuid,:'event'::uuid,:'otherName',20);
INSERT INTO public.event_members(event_id,user_id,event_role)
 SELECT :'event'::uuid,id,'responsible_lead' FROM qa_assigned_actor;
INSERT INTO public.responsible_assignments(event_id,workplace_id,user_id)
 SELECT :'event'::uuid,:'assigned'::uuid,id FROM qa_assigned_actor;
SELECT id FROM qa_assigned_actor;
COMMIT;
`
 const remove=`
BEGIN;
DELETE FROM public.events WHERE id=:'event'::uuid AND name=:'name' AND status='active'
 AND created_by=(SELECT id FROM auth.users WHERE email='bot-02-responsible-fr@bots.uptilldawn.test');
SELECT NOT EXISTS(SELECT 1 FROM public.events WHERE id=:'event'::uuid)
 AND NOT EXISTS(SELECT 1 FROM public.workplaces WHERE id IN (:'assigned'::uuid,:'other'::uuid))
 AND NOT EXISTS(SELECT 1 FROM public.event_members WHERE event_id=:'event'::uuid)
 AND NOT EXISTS(SELECT 1 FROM public.responsible_assignments WHERE event_id=:'event'::uuid);
COMMIT;
`
 const args=Object.entries({...ids,name,assignedName,otherName}).flatMap(([k,v])=>['-v',k+'='+v])
 const run=sql=>execFileSync('psql',[pg,'-X','-qAt','-v','ON_ERROR_STOP=1',...args],{input:sql,encoding:'utf8',timeout:8000,stdio:['pipe','pipe','pipe']}).trim()
 let userId=null
 return Object.freeze({name,assignedName,otherName,...ids,
  userId:()=>userId,
  seed:()=>{try{
   userId=run(setup)
   assert.match(userId,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/)
  }catch{throw Error('ASSIGNED_RESPONSIBLE_FIXTURE_SETUP')}},
  cleanup:()=>{try{assert.equal(run(remove),'t')}catch{throw Error('ASSIGNED_RESPONSIBLE_FIXTURE_CLEANUP')}}
 })
}

const check=(condition,step)=>{if(!condition)throw Error('ASSIGNED_RESPONSIBLE_'+step)}
const safeStage=error=>/^ASSIGNED_RESPONSIBLE_[A-Z_]{1,48}$/.test(error?.message??'')?error.message:null
async function assertSignedFixture(page,origin,fixture){
 check(process.env.UPT_LOCAL_ASSIGNED_RESPONSIBLE_QA==='1'&&process.env.BOT_SUPABASE_URL===db&&
  process.env.BOT_DB_URL===pg&&process.env.NEXT_PUBLIC_SUPABASE_URL===db&&fixture.userId(),'SIGNED_FIXTURE_SCOPE')
 check(origin===original||origin===MAIN_ORIGIN,'SIGNED_FIXTURE_ORIGIN')
 const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
 check(key&&key!==process.env.BOT_SERVICE_ROLE_KEY,'SIGNED_FIXTURE_KEY')
 const project=origin===original?db:MAIN_QA_DATABASE
 const jar=await page.context().cookies(origin)
 const reader=createServerClient(project,key,{
  global:{fetch:async()=>{throw Error('ASSIGNED_RESPONSIBLE_COOKIE_REFRESH_BLOCKED')}},
  cookies:{getAll:()=>jar.map(({name,value})=>({name,value})),setAll:()=>{}}
 })
 const local=await reader.auth.getSession()
 const token=local.data.session?.access_token
 check(!local.error&&token,'SIGNED_FIXTURE_COOKIE')
 const client=createClient(db,key,{global:{headers:{Authorization:'Bearer '+token}},
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
 const actor=await client.rpc('upt_current_session_context')
 const session=actor.data?.[0]
 check(!actor.error&&actor.data?.length===1&&session?.id===fixture.userId()&&
  session.role==='responsible_lead'&&session.is_owner===false,'SIGNED_FIXTURE_ACTOR')
 check(session.effective_role==='responsible_lead','SIGNED_FIXTURE_EFFECTIVE_ROLE')
 const [event,assignment,workplace]=await Promise.all([
  client.from('events').select('id,name,status').eq('id',fixture.event).maybeSingle(),
  client.from('responsible_assignments').select('event_id,workplace_id,user_id').eq('event_id',fixture.event)
   .eq('workplace_id',fixture.assigned).eq('user_id',fixture.userId()).maybeSingle(),
  client.from('workplaces').select('id,event_id,name').eq('id',fixture.assigned).eq('event_id',fixture.event).maybeSingle()
 ])
 check(!event.error&&event.data?.name===fixture.name&&event.data?.status==='active','SIGNED_FIXTURE_EVENT')
 check(!assignment.error&&assignment.data?.workplace_id===fixture.assigned,'SIGNED_FIXTURE_ASSIGNMENT')
 check(!workplace.error&&workplace.data?.name===fixture.assignedName,'SIGNED_FIXTURE_WORKPLACE')
 console.log('PASS isolated signed Responsible role, event and assigned workplace')
}

export async function assertAssignedOperations(page,origin,fixture){
 await assertSignedFixture(page,origin,fixture)
 // The exact fixture ID identifies the handover form across locale changes.
 const summary=page.locator('details:has(> form > input[name="workplace_id"][value="'+fixture.assigned+'"]) > summary')
 const otherInput=page.locator('form input[name="workplace_id"][value="'+fixture.other+'"]')
 const open=()=>page.goto(origin+'/operations',{waitUntil:'domcontentloaded',timeout:12000})
 try{check((await open())?.status()===200,'OPERATIONS_HTTP')}
 catch(error){throw Error(safeStage(error)||'ASSIGNED_RESPONSIBLE_OPERATIONS_NAVIGATION')}
 check(new URL(page.url()).pathname==='/operations','OPERATIONS_ROUTE')
 const wait=async()=>{
  try{await summary.first().waitFor({state:'visible',timeout:10000})}
  catch{
   const body=await page.locator('body').textContent({timeout:1500}).catch(()=>null)||''
   const stage=body.includes('Shift overdrachten konden niet worden geladen')?'HANDOVER_UNAVAILABLE':
    body.includes('Werkgegevens konden niet worden geladen')?'WORK_DATA_UNAVAILABLE':
    body.includes('Operationele controles konden niet worden geladen')?'OPERATIONAL_CHECKS_UNAVAILABLE':
    body.includes('Live personeelstatus kon niet worden geladen')?'LIVE_CREW_UNAVAILABLE':
    'ASSIGNED_PANEL_MISSING'
   throw Error('ASSIGNED_RESPONSIBLE_'+stage)
  }
  check((await summary.first().textContent()).includes(fixture.assignedName),'ASSIGNED_PANEL_LABEL')
  check(await otherInput.count()===0,'OPERATIONS_WORKPLACE_SCOPE')
 }
 await wait()
 await page.reload({waitUntil:'domcontentloaded',timeout:12000})
 await wait()
 check(new URL(page.url()).pathname==='/operations','OPERATIONS_REOPEN')
}
export async function proveOriginalAssignedOperations(browser,fixture,password){
 const context=await browser.newContext({locale:'nl-BE',serviceWorkers:'block'})
 let phase='ROUTE_SETUP'
 try{
  await context.routeWebSocket('**/*',socket=>socket.close())
  await context.route('**/*',route=>{
   const url=new URL(route.request().url())
   return [db,original].includes(url.origin)?route.continue():route.abort('blockedbyclient')
  })
  phase='OPEN_FORM'
  const page=await context.newPage()
  assert.equal((await page.goto(original+'/login/responsible',{waitUntil:'domcontentloaded',timeout:12000}))?.status(),200)
  await page.locator('form[data-login-hydrated="true"]').waitFor()
  await page.locator('input[name="email"]').fill('bot-02-responsible-fr@bots.uptilldawn.test')
  await page.locator('input[name="password"]').fill(password)
  phase='SUBMIT'
  const [response]=await Promise.all([
   page.waitForResponse(r=>r.url()===original+'/api/auth/portal-login'&&r.request().method()==='POST',{timeout:12000}),
   page.locator('form button[type="submit"]').click({timeout:8000})
  ])
  assert.equal(response.status(),200)
  // Chromium consumes the response during immediate full navigation. Prove
  // signed access through the resulting page instead of reading it twice.
  phase='SIGNED_REDIRECT'
  await page.waitForURL(u=>u.origin===original&&u.pathname==='/',{timeout:10000})
  phase='ASSIGNED_OPERATIONS'
  await assertAssignedOperations(page,original,fixture)
 }catch(error){throw Error(safeStage(error)||'ASSIGNED_RESPONSIBLE_ORIGINAL_'+phase)}
 finally{await context.close()}
}
