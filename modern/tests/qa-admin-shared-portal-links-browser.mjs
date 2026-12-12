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
const previousEventId='79aa86bc-306a-4f69-be21-2fcff741642d'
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
const labels={nl:['Zoek promotietaken','Bewijzen, strikes en blokkeringen'],fr:['Rechercher des tâches','Preuves et restrictions'],en:['Search promotion tasks','Evidence, strikes and restrictions'],de:['Promotionsaufgaben suchen','Nachweise und Sperren']}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[search,review]] of Object.entries(labels))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await ctx.newPage()
  try{
   await page.addInitScript(disable=>{
    const get=Storage.prototype.getItem
    Storage.prototype.getItem=function(key){
     if(key==='uptilldawn-admin-selection-v1'){
      if(disable)throw new Error('fixture: selection storage blocked')
      return '{damaged saved selection'
     }
     return get.call(this,key)
    }
    const set=Storage.prototype.setItem
    Storage.prototype.setItem=function(key,value){
     if(disable&&key==='uptilldawn-admin-selection-v1')throw new Error('fixture: selection storage blocked')
     return set.call(this,key,value)
    }
   },mobile)
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let changes=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/')))){changes++}
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[event,{...event,id:previousEventId,name:'Fictief vorig evenement'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   page.setDefaultTimeout(12_000)
   const tap=target=>mobile?target.tap():target.click()
   const navigation=mobile?page.locator('nav').filter({has:page.locator('#role-navigation-subtabs')}):page.locator('aside nav')
   const group=key=>page.locator(`nav [data-role-category="${key}"]:visible`)
   const tasks=adminAdministrationHref('admin-promotion-tasks'),reviewPath=adminAdministrationHref('admin-promotion-discipline'),payroll=adminAdministrationHref('admin-payroll')
   const route=path=>page.waitForURL(u=>u.pathname===path,{timeout:12_000})
   const adminDashboard=async()=>{
    await route('/admin')
    await page.locator('main h1.font-black').waitFor({state:'visible'})
   }
   const otherPortals=[]
   page.on('framenavigated',frame=>{if(frame===page.mainFrame()&&frame.url().startsWith(origin+'/portals/'))otherPortals.push(frame.url())})
   await page.goto(origin+'/admin?event='+eventId)
   await adminDashboard()
   const clearContext={nl:'Context wissen',fr:'Effacer le contexte',en:'Clear context',de:'Kontext löschen'}[locale]
   const clear=page.getByRole('button',{name:clearContext,exact:true})
   await clear.waitFor({timeout:5000})
   assert.equal(await page.locator('aside a[href="/admin?event='+eventId+'"]').count()>0,true,'navigation keeps the linked event without saved storage')
   await clear.click()
   await clear.waitFor({state:'hidden',timeout:5000})
   const homeContext=id=>page.locator('aside a[href="/admin?event='+id+'"]').first()
   await page.goto(origin+'/admin?event='+previousEventId)
   await adminDashboard()
   await homeContext(previousEventId).waitFor({state:'attached'})
   const command='/events/'+eventId+'/command'
   await page.locator('main a[href^="'+command+'"]').first().click()
   await route(command)
   await clear.waitFor({timeout:5000})
   await homeContext(eventId).waitFor({state:'attached'})
   await page.goBack()
   await adminDashboard()
   await homeContext(previousEventId).waitFor({state:'attached',timeout:5000})
   await page.goForward()
   await route(command)
   await page.locator('aside a[href="/events?event='+eventId+'"]').first().waitFor({state:'attached',timeout:5000})
   await page.goto(origin+'/admin')
   await adminDashboard()
   await group('team').waitFor()
   await tap(group('team'))
   const taskLink=navigation.getByRole('link',{name:adminAdministrationLabel('admin-promotion-tasks',locale),exact:true})
   assert.equal(await taskLink.getAttribute('href'),tasks)
   await tap(taskLink)
   await route(tasks)
   const taskRegion=page.locator('section[aria-labelledby="promotion-tasks-title"]')
   const form=taskRegion.getByRole('search')
   await form.getByRole('textbox',{name:search,exact:true}).fill('fixture')
   assert.equal(await form.getAttribute('action'),tasks)
   await form.locator('button[type="submit"],button:not([type])').first().click()
   await page.waitForURL(u=>u.pathname===tasks&&u.searchParams.get('q')==='fixture')
   await tap(taskRegion.getByRole('link',{name:review,exact:true}))
   await route(reviewPath)
   const backToAdmin=page.locator('main a[href="/admin/management"]')
   await backToAdmin.waitFor({state:'visible'})
   assert.match(await backToAdmin.textContent(),/admin/i)
   await tap(backToAdmin)
   await adminDashboard()
   await tap(group('team'))
   await tap(navigation.getByRole('link',{name:adminAdministrationLabel('admin-promotion-discipline',locale),exact:true}))
   await route(reviewPath)
   await backToAdmin.waitFor({state:'visible'})
   await tap(group('work'))
   await tap(navigation.getByRole('link',{name:adminAdministrationLabel('admin-payroll',locale),exact:true}))
   await route(payroll)
   await page.getByRole('heading',{name:adminAdministrationLabel('admin-payroll',locale),exact:true}).waitFor()
   assert.equal(await page.getByRole('link',{name:'Fictief evenement · CSV',exact:true}).getAttribute('href'),'/api/administration/payroll/export?event='+eventId)
   const returnLink=page.locator('main a[href="/admin"]').filter({hasText:'←'})
   assert.equal(await returnLink.count(),1)
   await tap(returnLink)
   await adminDashboard()
   for(const [category,key] of [['manage','admin-reports'],['manage','admin-automations'],['support','admin-marketing']]){
    await tap(group(category))
    const destination=adminAdministrationHref(key)
    await tap(navigation.getByRole('link',{name:adminAdministrationLabel(key,locale),exact:true}))
    await route(destination)
    await page.getByRole('heading',{name:adminAdministrationLabel(key,locale),exact:true}).waitFor()
    if(key==='admin-marketing'){
     for(const link of [tasks,reviewPath])assert.equal(await page.locator('main a[href="'+link+'"]').count(),1)
     await tap(page.locator('main a[href="'+tasks+'"]'))
     await route(tasks)
     continue
    }
    await tap(page.locator('main a[href="/admin"]').filter({hasText:'←'}))
    await adminDashboard()
   }
   assert.deepEqual(otherPortals,[])
   assert.equal(changes,0)
   console.log('PASS six Admin-local shared tools',locale,mobile?'mobile':'desktop')
  }catch(error){
   console.error('Admin-only fixture failure',locale,mobile?'mobile':'desktop',new URL(page.url()).pathname,
    (await page.locator('main').first().innerText().catch(()=>'' )).slice(0,320))
   throw error
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
