import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'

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
 return Object.freeze({name,assignedName,otherName,
  seed:()=>{try{run(setup)}catch{throw Error('ASSIGNED_RESPONSIBLE_FIXTURE_SETUP')}},
  cleanup:()=>{try{assert.equal(run(remove),'t')}catch{throw Error('ASSIGNED_RESPONSIBLE_FIXTURE_CLEANUP')}}
 })
}

export async function assertAssignedOperations(page,origin,fixture){
 const required=fixture.name+' · '+fixture.assignedName
 const summary=page.getByText(required,{exact:true}).and(page.locator('summary'))
 const open=()=>page.goto(origin+'/operations',{waitUntil:'domcontentloaded',timeout:12000})
 assert.equal((await open())?.status(),200,'ASSIGNED_RESPONSIBLE_OPERATIONS_HTTP')
 assert.equal(new URL(page.url()).pathname,'/operations','ASSIGNED_RESPONSIBLE_OPERATIONS_ROUTE')
 await summary.first().waitFor({state:'visible',timeout:12000})
 assert.equal(await page.getByText(fixture.otherName,{exact:false}).count(),0,'ASSIGNED_RESPONSIBLE_WORKPLACE_SCOPE')
 await page.reload({waitUntil:'domcontentloaded',timeout:12000})
 await summary.first().waitFor({state:'visible',timeout:12000})
 assert.equal(new URL(page.url()).pathname,'/operations','ASSIGNED_RESPONSIBLE_REOPEN')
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
 }catch{throw Error('ASSIGNED_RESPONSIBLE_ORIGINAL_'+phase)}
 finally{await context.close()}
}
