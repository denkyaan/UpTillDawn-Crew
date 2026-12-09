import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {adminAdministrationHref,adminAdministrationLabel} from '../../lib/admin-administration-navigation.ts'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const event={id:eventId,name:'Fictief evenement',status:'draft',venue:'Fictieve zaal',created_by:actorId,start_at:'2035-01-01T10:00:00Z',end_at:'2035-01-01T12:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(resolve(root,'.'+asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const caseId='b2750f5e-ca56-4d3e-83cf-63ccaeb2a722'
const openedAt='2034-01-03T14:00:00Z'
const kinds=['permits','logistics']
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ['nl','fr','en','de'])for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await context.newPage()
  page.setDefaultTimeout(12_000)
  const writes=[]
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Content-Range'}
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
     assert.equal(r.request().headers()['x-uptilldawn-action-hint'],'components/administration/operational-work-queue.tsx#saveCase')
     writes.push(r.request().postData())
     return r.fulfill({status:200,json:{value:['undefined'],refresh:true}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[event]:
     key==='admin_operational_obligations'?[{id:caseId,title:'Fixture dossier',status:'open',due_at:openedAt,updated_at:openedAt,created_by:actorId,details:'Fixture'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers:{...headers,'content-range':key==='admin_operational_obligations'?'0-0/51':'0-0/'+(Array.isArray(json)?json.length:1)}})
   })
   const tap=target=>mobile?target.tap({timeout:15_000}):target.click({timeout:15_000})
   const path=target=>page.waitForURL(u=>u.pathname===target,{timeout:12_000})
   const nav=mobile?page.locator('nav').filter({has:page.locator('#role-navigation-subtabs')}):page.locator('aside nav')
   const group=key=>page.locator(`nav [data-role-category="${key}"]:visible`)
   const open=async(category,key)=>{
    await tap(group(category))
    const link=nav.getByRole('link',{name:adminAdministrationLabel(key,locale),exact:true})
    assert.equal(await link.getAttribute('href'),adminAdministrationHref(key))
    await tap(link)
    await path(adminAdministrationHref(key))
   }
   const otherPortals=[]
   page.on('framenavigated',frame=>{if(frame===page.mainFrame()&&frame.url().startsWith(origin+'/portals/'))otherPortals.push(frame.url())})
   await page.goto(origin+'/admin')
   await page.locator('main h1.font-black').waitFor({state:'visible'})
   for(const kind of kinds){
    const target=adminAdministrationHref('admin-'+kind)
    await open(kind==='permits'?'events':'work','admin-'+kind)
    const queue=page.locator('#administration-work-queue')
    await queue.getByText('Fixture dossier',{exact:true}).waitFor()
    await tap(queue.locator('a[href="'+target+'?page=1&status=open"]'))
    await page.waitForURL(u=>u.pathname===target&&u.searchParams.get('status')==='open')
    await tap(queue.locator('a[href="'+target+'?page=2&status=open"]'))
    await page.waitForURL(u=>u.pathname===target&&u.searchParams.get('page')==='2')
    const form=queue.locator('form').filter({has:page.locator('select[name="event"]')})
    await form.locator('input[name="title"]').fill('Fixture '+kind)
    await form.locator('input[name="deadline"]').fill('2035-02-01')
    await tap(form.locator('button'))
    await page.waitForFunction(()=>document.querySelector('#administration-work-queue'))
    assert.equal(new URL(page.url()).pathname,target)
   }
   assert.equal(writes.length,2)
   assert.ok(writes[0].includes('permits')&&writes[1].includes('logistics'))
   const quick=page.locator('[data-qa-control="office-logistics-workspace"]')
   assert.deepEqual(await quick.evaluateAll(links=>links.map(x=>x.getAttribute('href'))),['/operations','/workplaces','/briefings','/guestlist','/incidents'])
   await tap(page.locator('main a[href="/admin/management/inventory"]'))
   await path('/admin/management/inventory')
   await page.locator('#inventory-receipts').waitFor()
   await tap(page.locator('main a[href="/admin"]').first())
   await path('/admin')
   assert.deepEqual(otherPortals,[])
   console.log('PASS Admin permits/logistics filter, pagination, save and inventory',locale,mobile?'mobile':'desktop')
  }catch(error){console.error('Admin-only operations fixture failure',locale,mobile?'mobile':'desktop',new URL(page.url()).pathname);throw error}
  finally{await context.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
