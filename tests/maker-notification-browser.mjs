import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {notificationInboxIntent} from '../lib/notification-inbox-intent.ts'

assert.ok(process.argv[2]?.startsWith('/'),'provide the local PGlite module path')
const {PGlite}=await import(pathToFileURL(process.argv[2]).href)
const db=new PGlite()
const staff='00000000-0000-4000-8000-000000000001'
const maker='00000000-0000-4000-8000-000000000002'
const protectedId='00000000-0000-4000-8000-000000000003'
const oldCount=52
await db.exec(`
 create role authenticated; create role anon; create role service_role;
 create schema auth; grant usage on schema auth to authenticated;
 create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('qa.actor',true),'')::uuid
 $$;
 create function public.upt_is_approved() returns boolean language sql stable as $$ select auth.uid() is not null $$;
 create table public.crew_notifications(id uuid primary key default gen_random_uuid(),user_id uuid not null,kind text,created_at timestamptz not null default now(),read_at timestamptz,title text,body text,link text);
 alter table crew_notifications enable row level security;
 create policy own_notifications on crew_notifications for select to authenticated using(user_id=auth.uid());
 grant select on crew_notifications to authenticated;
 insert into crew_notifications(user_id,kind,title)
 select '${staff}','briefing','Fixture notice '||i from generate_series(1,${oldCount}) i;
 insert into crew_notifications(id,user_id,kind,title) values ('${protectedId}','${staff}','error_report','Protected report');
 insert into crew_notifications(user_id,kind,title) values ('${maker}','briefing','Other account notice');
`)
await db.exec(await readFile(new URL('../supabase/migrations/20261204103500_notification_inbox_bulk_actions.sql',import.meta.url),'utf8'))

// Only framework and transport boundaries are substituted. Browser renders
// the actual login, Maker choice, inbox and confirmation form from this tree.
const stubs={
 'next/link':'export default function Link({prefetch,children,...rest}){return <a {...rest}>{children}</a>}',
 'next/image':'export default function Image({priority,...rest}){return <img {...rest}/>}' ,
 'next/navigation':`export function redirect(path){throw Object.assign(new Error('fixture redirect'),{path})}`,
 '@/lib/server-locale':`export async function requestUiLocale(){return (document.cookie.match(/qa_language=(nl|fr|en|de)/)||[])[1]||'nl'}`,
 '@/lib/supabase/crew-server':`
 export async function createClient(){
  const fixture=await fetch('/fixture/state').then(r=>r.json())
  return {auth:{getUser:async()=>({data:{user:fixture.user?{id:fixture.user}:null}})},
   rpc:name=>{
    if(name!=='upt_current_is_owner')return Promise.resolve({data:fixture.badgeError?null:fixture.badge,error:fixture.badgeError?{code:'TEST_BADGE_UNAVAILABLE'}:null})
    const response=Promise.resolve({data:fixture.owner,error:null})
    return Object.assign(response,{retry(enabled){if(enabled!==false)throw Error('Owner read must not retry automatically');return this},abortSignal(signal){if(signal.aborted)throw signal.reason;return response}})
   },
   from:()=>{
    let unread=false,projection='full',limit=0
    const filtered=()=>unread?fixture.rows.filter(r=>!r.read_at):projection==='read_at'?[...fixture.rows].sort((a,b)=>Number(Boolean(a.read_at))-Number(Boolean(b.read_at))):fixture.rows
    const q={select:columns=>{if(columns==='read_at')projection='read_at';return q},eq:()=>q,neq:()=>q,order:()=>q,is:()=>{unread=true;return q},
     range:async(from,to)=>({data:filtered().slice(from,to+1)}),limit:n=>{limit=n;return q},
     maybeSingle:async()=>({data:projection==='read_at'&&limit===1?filtered()[0]||null:null})}
    return q
   }}
 }`,
 '@/lib/actions/god-mode':`export async function enterGodModeFromMakerSession(fd){const r=await fetch('/fixture/choice/god',{method:'POST',body:fd});location.assign((await r.json()).next)}`,
 '@/lib/actions/auth':`export async function enterNormalAppFromMakerSession(fd){const r=await fetch('/fixture/choice/normal',{method:'POST',body:fd});location.assign((await r.json()).next)}`,
 '@/lib/actions/uptilldawn':`export async function markAllNotificationsRead(fd){const r=await fetch('/fixture/inbox',{method:'POST',body:fd});if(!r.ok)throw Error('fixture inbox action rejected');window.dispatchEvent(new Event('fixture-inbox-refresh'))} export async function markNotificationRead(){throw Error('not part of this fixture')}`,
 '@/components/notification-badge-sync':`export function NotificationBadgeSync({count}){return <span hidden data-fixture-badge={count}/>}`,
 '@/components/admin/notification-open-link':`export function NotificationOpenLink(props){return <a {...props}/>}`,
}
const plugin={name:'isolated-maker-inbox-transport',setup(b){
 b.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'fixture'}:undefined)
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'jsx',resolveDir:process.cwd(),contents:stubs[path]}))
}}
const {outputFiles}=await build({stdin:{sourcefile:'maker-inbox-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {LoginForm} from './components/auth/login-form'
 import MakerModePage from './app/maker-mode/page'
 import NotificationsPage from './app/(app)/notifications/page'
 const root=createRoot(document.querySelector('#root'))
 async function draw(){
  const path=location.pathname
  const params=Object.fromEntries(new URLSearchParams(location.search))
  try{
   if(path==='/login/admin')root.render(<LoginForm portal="admin"/>)
   else if(path==='/maker-mode')root.render(await MakerModePage({searchParams:Promise.resolve(params)}))
   else if(path.endsWith('/notifications')){
    const scope=path.includes('/administration/')?'administration':path.includes('/promotion/')?'promotion':null
    root.render(await NotificationsPage({searchParams:Promise.resolve({...params,scope})}))
   }else root.render(<main><h1>{path}</h1></main>)
  }catch(error){if(error.path)location.assign(error.path);else throw error}
 }
 window.addEventListener('fixture-inbox-refresh',()=>void draw())
 void draw()
`},jsx:'automatic',bundle:true,format:'esm',write:false,outfile:'fixture.js',plugins:[plugin]})
const posted=[]
let forceBadgeError=false
let signedQueue=Promise.resolve()
const runSigned=(actor,fn)=>{
 const queued=signedQueue.then(()=>db.transaction(async tx=>{
  await tx.exec('set local role authenticated')
  await tx.query("select set_config('qa.actor',$1,true)",[actor])
  return fn(tx)
 }))
 signedQueue=queued.catch(()=>{})
 return queued
}
const html='<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>'
const server=createServer(async(req,res)=>{
 const json=(value,status=200)=>{res.statusCode=status;res.setHeader('content-type','application/json');return res.end(JSON.stringify(value))}
 const actor=(req.headers.cookie||'').includes('qa_actor=maker')?maker:(req.headers.cookie||'').includes('qa_actor=staff')?staff:null
 const payload=async()=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);return new Request('http://fixture.invalid',{method:'POST',headers:{'content-type':req.headers['content-type']},body:Buffer.concat(chunks)}).formData()}
 try{
  if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(outputFiles[0].contents)}
  if(req.url==='/api/auth/portal-login'){
   const data=await payload()
   assert.equal(data.get('portal'),'admin')
   assert.equal(data.get('email'),'maker@example.invalid')
   res.setHeader('set-cookie','qa_actor=maker; Path=/; SameSite=Lax')
   return json({success:true,redirectTo:'/maker-mode?portal=administration'})
  }
  if(req.url==='/fixture/state'){
   if(!actor)return json({user:null,owner:false,rows:[]})
   const {rows}=await runSigned(actor,tx=>tx.query("select * from crew_notifications where kind<>'error_report' order by created_at desc,id desc"))
   return json({user:actor,owner:actor===maker,rows,badge:rows.filter(r=>!r.read_at).length,badgeError:forceBadgeError})
  }
  if(req.url?.startsWith('/fixture/choice/')){
   assert.equal(actor,maker)
   const fd=await payload()
   const god=req.url.endsWith('/god')
   if(!god)assert.equal(fd.get('portal'),'administration')
   posted.push(god?'god':'normal')
   return json({next:god?'/god-mode':'/portals/administration'})
  }
  if(req.url==='/fixture/inbox'){
   assert.equal(actor,staff)
   const args=notificationInboxIntent(await payload())
   const result=await runSigned(actor,tx=>tx.query('select public.upt_manage_own_notification_inbox($1,$2) as changed',[args.p_action,args.p_notification??null]))
   posted.push(args.p_action)
   return json(result.rows[0])
  }
  res.setHeader('content-type','text/html');return res.end(html)
 }catch(error){console.error('fixture error:',error.message);return json({error:'fixture_error'},500)}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url='http://127.0.0.1:'+server.address().port
const visible=(locator)=>locator.waitFor({state:'visible',timeout:6000})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const copies={
  nl:['Kies je modus','Normale app','Het gekozen portaal'],
  fr:['Choisissez votre mode','Application normale','Impossible d’ouvrir le portail'],
  en:['Choose your mode','Normal app','Could not open the selected portal'],
  de:['Wähle deinen Modus','Normale App','Das gewählte Portal'],
 }
 for(const [language,[heading,normal,error]] of Object.entries(copies))for(const device of ['desktop','mobile']){
  const mobile=device==='mobile'
  const context=await browser.newContext({locale:language,viewport:mobile?{width:390,height:844}:{width:1280,height:850},isMobile:mobile,hasTouch:mobile})
  try{
   await context.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort())
   await context.routeWebSocket('**/*',socket=>socket.close())
   await context.addCookies([{name:'qa_language',value:language,url}])
   const page=await context.newPage()
   await page.goto(url+'/login/admin')
   await page.locator('#email').fill('maker@example.invalid')
   await page.locator('#password').fill('isolated-fixture-not-a-secret')
   const login=page.locator('form button[type=submit]')
   await (mobile?login.tap():login.click())
   await page.waitForURL('**/maker-mode?portal=administration')
   await visible(page.getByRole('heading',{name:heading,exact:true}))
   await visible(page.getByRole('button',{name:new RegExp(normal)}))
   await page.goto(url+'/maker-mode?portal=administration&error=role-mode')
   assert.match(await page.getByRole('alert').innerText(),new RegExp(error))
   const god=page.getByRole('button',{name:/God Mode/})
   await (mobile?god.tap():god.click())
   await page.waitForURL('**/god-mode')
   await page.goto(url+'/maker-mode?portal=administration')
   const ordinary=page.getByRole('button',{name:new RegExp(normal)})
   await (mobile?ordinary.tap():ordinary.click())
   await page.waitForURL('**/portals/administration')
  }finally{await context.close()}
 }
 assert.deepEqual(posted,Array.from({length:8},()=>['god','normal']).flat())
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort())
  await context.routeWebSocket('**/*',socket=>socket.close())
  await context.addCookies([{name:'qa_language',value:'nl',url},{name:'qa_actor',value:'staff',url}])
  const page=await context.newPage()
  await page.goto(url+'/maker-mode')
  await page.waitForURL('**/unauthorized')
  const inbox='/portals/administration/modules/notifications'
  const mark=page.getByRole('button',{name:/Alles als gelezen/})
  await page.goto(url+inbox+'?scope=administration')
  await visible(page.getByRole('link',{name:'Ongelezen (52)',exact:true}))
  assert.equal(await page.locator('[data-fixture-badge="52"]').count(),1)
  forceBadgeError=true
  await page.goto(url+inbox+'?scope=administration&page=9')
  await visible(mark)
  assert.equal(await page.locator('main article').count(),0)
  await visible(page.getByText('Geen meldingen op deze pagina.',{exact:true}))
  assert.equal(await page.getByRole('link',{name:'Ongelezen (0)',exact:true}).count(),0,'a failed count may not say zero')
  assert.equal(await page.locator('[data-fixture-badge]').count(),0,'a failed count may not clear the app badge')
  await page.goto(url+inbox+'?scope=administration')
  await visible(mark)
  assert.equal(await page.locator('main article').count(),50)
  await mark.tap()
  await visible(page.getByText('Geen ongelezen meldingen.',{exact:true}))
  const remove=page.getByRole('button',{name:'Alle meldingen verwijderen',exact:true})
  await remove.tap()
  const cancel=page.getByRole('button',{name:'Annuleren',exact:true})
  await cancel.tap()
  assert.equal(await page.getByRole('button',{name:'Verwijderen bevestigen'}).count(),0)
  assert.equal(posted.filter(x=>x==='dismiss_all').length,0)
  await remove.tap()
  await page.getByRole('button',{name:'Verwijderen bevestigen',exact:true}).tap()
  await page.getByRole('button',{name:'Alle meldingen verwijderen',exact:true}).waitFor({state:'hidden',timeout:6000})
  assert.equal(new URL(page.url()).pathname,inbox)
  forceBadgeError=false
  for(const path of ['/notifications','/portals/promotion/notifications',inbox]){
   await page.goto(url+path+'?view=all')
   await visible(page.getByText('Geen meldingen.',{exact:true}))
   await visible(page.getByRole('link',{name:'Ongelezen (0)',exact:true}))
   assert.equal(await page.locator('[data-fixture-badge="0"]').count(),1,'a confirmed empty inbox clears the badge')
  }
 }finally{await context.close()}
 assert.deepEqual(posted.slice(-2),['read_all','dismiss_all'])
 const {rows:[result]}=await db.query("select count(*)::int as total,count(*) filter(where user_id=$1 and kind='briefing' and read_at is not null and dismissed_at is not null)::int as hidden,count(*) filter(where id=$2 and dismissed_at is null)::int as protected,count(*) filter(where user_id=$3 and read_at is null and dismissed_at is null)::int as untouched from crew_notifications",[staff,protectedId,maker])
 assert.deepEqual(result,{total:oldCount+2,hidden:oldCount,protected:1,untouched:1})
 console.log('PASS isolated Chromium: Maker choice and both buttons in four languages on desktop and mobile; notification read-all and confirmed inbox removal across pages, 52 retained records, other actor and protected error unaffected.')
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));await db.close()}
