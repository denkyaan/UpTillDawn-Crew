import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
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
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,resetOnNavigation:true,
 fixture:'sponsor-counterparty-routed-recovery',allSources:true,
}):null
const pathOf=adminAdministrationHref('admin-counterparties')
const contact='b2750f5e-ca56-4d3e-83cf-63ccaeb2a722'
const beforeRegister=process.env.UPT_SPONSOR_BEFORE==='1'
const registerOnly=process.env.UPT_SPONSOR_REGISTER_ONLY==='1'
const registerFixture=Array.from({length:101},(_,index)=>({
 id:'fixture-register-'+index,name:'Fixture relationship '+String(index+1).padStart(3,'0'),kind:'supplier',
}))
const copy={
 nl:['Volgende','Vorige','Opnieuw proberen','Leverancier'],
 fr:['Suivant','Précédent','Réessayer','Fournisseur'],
 en:['Next','Previous','Try again','Supplier'],
 de:['Weiter','Zurück','Erneut versuchen','Lieferant'],
}

let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of beforeRegister?['nl']:['nl','fr','en','de'])for(const mobile of beforeRegister?[false]:[false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await context.newPage()
  page.setDefaultTimeout(12_000)
  const writes=[],registerReads=[]
  let testRegister=false,registerOutage=false
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Content-Range'}
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
     const action=r.request().headers()['x-uptilldawn-action-hint']
     assert.match(action,/counterparties\/page\.tsx#(?:add|update)Counterparty$/)
     const body=r.request().postData()
     assert.ok(body.includes('admin_counterparty_workspace'))
     writes.push(action)
     assert.ok(body.includes('counterparty_save_mode'))
     return r.fulfill({status:200,json:{value:['object',[['saved',['value',true]]]],refresh:false}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[event]:
     key==='admin_counterparties'?[{id:contact,name:'Fixture Supplier',kind:'supplier',vat_number:null,
      enterprise_number:null,email:'fixture@example.invalid',street_address:null,postal_code:null,city:null,country_code:null}]:[]
    if(testRegister&&key==='admin_counterparties'){
     if(registerOutage)return r.fulfill({status:503,json:{message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     const offset=Number(loc.searchParams.get('offset')||'0'),limit=Number(loc.searchParams.get('limit')||'1000')
     registerReads.push({offset,limit,order:loc.searchParams.get('order')})
     json=registerFixture.slice(offset,offset+limit)
    }
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers:{...headers,'content-range':'0-0/'+(Array.isArray(json)?json.length:1)}})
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
   testRegister=true
   for(const base of ['/admin/management/sponsors','/portals/administration/modules/sponsors']){
    const [next,previous,retry,kind]=copy[locale]
    const section=page.locator('[data-sponsor-register]')
    if(beforeRegister){
     await page.goto(origin+base+'?page=2')
     await page.locator('main').getByText('Fixture relationship 001',{exact:true}).waitFor()
     assert.equal(await page.locator('main').getByText('Fixture relationship 101',{exact:true}).count(),0)
     assert.ok(registerReads.some(row=>row.offset===0&&row.limit===100))
     console.log('Reproduced prior 100-row cutoff ignoring page=2',base)
     continue
    }
    await evidence?.start(page)
    await page.goto(origin+base)
    await section.getByText('Fixture relationship 001',{exact:true}).waitFor({timeout:4000})
    assert.equal(await section.getByText('Fixture relationship 101',{exact:true}).count(),0)
    assert.equal(await section.getByText(kind,{exact:true}).count(),100)
    await tap(section.getByRole('link',{name:next,exact:true}))
    await page.waitForURL(u=>u.pathname===base&&u.searchParams.get('page')==='2')
    const result=section.getByText('Fixture relationship 101',{exact:true})
    try{await result.waitFor({timeout:4500})}catch(error){
     console.error('Register fixture trace',JSON.stringify(registerReads.slice(-10)),(await section.textContent())?.slice(0,420))
     throw error
    }
    assert.equal(await section.getByRole('link',{name:next,exact:true}).count(),0)
    registerOutage=true
    await page.reload()
    const retryLink=section.getByRole('link',{name:retry,exact:true})
    await retryLink.waitFor()
    assert.doesNotMatch(await section.textContent(),/PRIVATE/)
    registerOutage=false
    await tap(retryLink)
    await result.waitFor()
    assert.equal(page.url(),origin+base+'?page=2')
    await tap(section.getByRole('link',{name:previous,exact:true}))
    await page.waitForURL(u=>u.pathname===base&&!u.searchParams.has('page'))
    assert.ok(registerReads.some(row=>row.offset===100&&row.limit===101&&row.order==='name.asc,id.asc'))
    assert.deepEqual(writes,[])
    await evidence?.finish(page)
    console.log('PASS older relationships and same-portal retry',base,locale,mobile?'mobile':'desktop')
   }
   testRegister=false
   registerReads.length=0
   otherPortals.length=0
   if(registerOnly||beforeRegister)continue
   await evidence?.start(page)
   await page.goto(origin+'/admin')
   await page.locator('main h1.font-black').waitFor({state:'visible'})
   await open('support','admin-sponsors')
   await tap(page.locator('main a[href="'+pathOf+'"]'))
   await path(pathOf)
   const filter=page.getByRole('search')
   await filter.locator('input[name="q"]').fill('Fixture')
   await filter.locator('select').selectOption('supplier')
   await tap(filter.locator('button'))
   await page.waitForURL(u=>u.pathname===pathOf&&u.searchParams.get('q')==='Fixture'&&u.searchParams.get('kind')==='supplier')
   await tap(page.locator('main a[href*="edit='+contact+'"]'))
   await page.waitForURL(u=>u.pathname===pathOf&&u.searchParams.get('edit')===contact)
   const edit=page.locator('form').filter({has:page.locator('input[name="id"]')})
   await edit.locator('input[name="name"]').fill('Fixture Supplier updated')
   await tap(edit.locator('button'))
   await edit.getByRole('status').waitFor()
   assert.equal(new URL(page.url()).searchParams.get('edit'),contact)
   assert.equal(new URL(page.url()).searchParams.get('q'),'Fixture')
   const create=page.locator('form').filter({has:page.locator('input[name="name"]'),hasNot:page.locator('input[name="id"]')})
   await create.locator('input[name="name"]').fill('Fixture New Contact')
   await tap(create.locator('button'))
   await create.getByRole('status').waitFor()
   assert.equal(new URL(page.url()).searchParams.get('q'),'Fixture')
   assert.equal(new URL(page.url()).pathname,pathOf)
   assert.equal(writes.length,2)
   assert.ok(writes[0].endsWith('#updateCounterparty')&&writes[1].endsWith('#addCounterparty'))
   await tap(page.locator('main a[href="/admin"]').first())
   await path('/admin')
   assert.deepEqual(otherPortals,[])
   await evidence?.finish(page)
   console.log('PASS Admin sponsor to counterparties, search, edit/save, create and return',locale,mobile?'mobile':'desktop')
  }catch(error){console.error('Admin-only counterparty fixture failure',locale,mobile?'mobile':'desktop',new URL(page.url()).pathname);throw error}
  finally{await context.close()}
 }
 if(!beforeRegister)evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
