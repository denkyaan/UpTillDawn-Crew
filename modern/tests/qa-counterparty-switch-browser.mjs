import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {adminAdministrationHref} from '../../lib/admin-administration-navigation.ts'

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
 const types={js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(resolve(root,'.'+asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'counterparty-switch-routed',
 tracked:['app/(app)/portals/administration/counterparties/page.tsx'],
}):null
const paths=[adminAdministrationHref('admin-counterparties'),'/portals/administration/counterparties']
const locales=['nl','fr','en','de']
const contact='b2750f5e-ca56-4d3e-83cf-63ccaeb2a722'
const other='c028ccb4-659d-4c65-b9bc-e1a6f42e39d0'
const rows=[
 {id:contact,name:'Fixture Supplier',kind:'supplier',vat_number:null,enterprise_number:null,email:'fixture@example.invalid',street_address:'Fixture A street 4',postal_code:'3000',city:'Leuven',country_code:'BE'},
 {id:other,name:'Second Supplier',kind:'supplier',vat_number:null,enterprise_number:null,email:'second@example.invalid',street_address:'Fixture B street 8',postal_code:'9000',city:'Gent',country_code:'BE'},
]
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of locales)for(const mobile of [false,true]){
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
     writes.push('action');return r.fulfill({status:403,json:{}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    const requested=loc.searchParams.get('id')?.slice(3)
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='events'?[event]:
     key==='admin_counterparties'?(requested?rows.filter(row=>row.id===requested):rows):[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers:{...headers,'content-range':'0-0/'+(Array.isArray(json)?json.length:1)}})
   })
   const tap=target=>mobile?target.tap({timeout:15_000}):target.click({timeout:15_000})
   const goto=async target=>{await evidence?.start(page);await page.goto(target,{waitUntil:'domcontentloaded'})}
   const edit=page.locator('form').filter({has:page.locator('input[name="id"]')})
   for(const pathOf of paths){
    const target=origin+pathOf+'?q=Supplier&kind=supplier&edit='
    await goto(target+contact)
    const address=edit.locator('input[name="street_address"]')
    await address.waitFor()
    assert.equal(await address.inputValue(),'Fixture A street 4')
    await address.fill('Unsaved draft from A')
    await edit.locator('input[name="name"]').fill('Draft A name')
    await edit.locator('input[name="email"]').fill('draft-a@example.invalid')
    await edit.locator('input[name="city"]').fill('Draft A city')
    const second=page.locator('article').filter({hasText:'Second Supplier'}).getByRole('link')
    await tap(second)
    await page.waitForURL(url=>url.searchParams.get('edit')===other)
    await page.getByRole('heading',{name:/Second Supplier/}).waitFor()
    const observed=await address.inputValue()
    const postal=await edit.locator('input[name="postal_code"]').inputValue()
    assert.equal(await edit.locator('input[name="id"]').inputValue(),other)
    assert.equal(await edit.locator('input[name="name"]').inputValue(),'Second Supplier')
    assert.equal(await edit.locator('input[name="email"]').inputValue(),'second@example.invalid')
    assert.equal(await edit.locator('input[name="city"]').inputValue(),'Gent')
    assert.equal(observed,'Fixture B street 8')
    assert.equal(postal,'9000')
    assert.deepEqual(writes,[])
    console.log('PASS distinct counterparty identity resets the entire edit form',pathOf,locale,mobile?'mobile':'desktop')
    const search=page.getByRole('search')
    assert.equal(await search.locator('input[name="q"]').inputValue(),'Supplier')
    assert.equal(await search.locator('select[name="kind"]').inputValue(),'supplier')
    await search.locator('input[name="q"]').fill('Unsaved search draft')
    await tap(search.getByRole('link'))
    await page.waitForURL(url=>!url.search)
    await search.getByRole('link').waitFor({state:'detached'})
    await edit.waitFor({state:'detached'})
    assert.equal(await search.locator('input[name="q"]').inputValue(),'')
    assert.equal(await search.locator('select[name="kind"]').inputValue(),'')
    assert.deepEqual(writes,[])
    console.log('PASS filter reset clears the query and type visibly',pathOf,locale,mobile?'mobile':'desktop')
    await evidence?.finish(page)
   }
  }catch(error){console.error('Admin-only counterparty fixture failure',locale,mobile?'mobile':'desktop',new URL(page.url()).pathname);throw error}
  finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
