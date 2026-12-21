import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

const dbOrigin='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,dbOrigin,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',event='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),ex=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:ex,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:ex,expires_in:3600,user:actor}
const retryReadCopy={nl:'Opnieuw proberen',en:'Try again',fr:'Réessayer',de:'Erneut versuchen'}
const emptyWorkplace={nl:'Nog geen evenementwerkplekken.',en:'No event workplaces yet.',fr:'Aucun poste d’événement pour l’instant.',de:'Noch keine Veranstaltungsarbeitsplätze.'}
const workplace='ae2331f8-a3ff-4072-9805-75289af461f6'
const secondEvent='a78a7484-182f-4d34-a110-33206d10fad3',secondWorkplace='abe20950-8dde-4886-a146-fcd86efd6b1a'
let site, unexpectedActions=0
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,site).pathname
  if(path==='/api/migration/actions'&&req.method==='POST'){unexpectedActions++;res.statusCode=405;res.end();return}
  if(path==='/api/migration/view-data'&&req.method==='POST'){res.setHeader('content-type','application/json');res.end(JSON.stringify({value:[]}));return}
  if(path.startsWith('/api/')){res.statusCode=404;res.end();return}
  const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
  const types={js:'application/javascript; charset=utf-8',html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json'}
  res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream')
  res.end(await readFile(join(dist,asset)))
 }catch(error){res.statusCode=500;res.end(String(error))}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
site='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of Object.keys(retryReadCopy))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   unexpectedActions=0
   let readMode='workplaces',includeSecond=false
   const route='/inventory?event='+event+'&workplace='+workplace
   const target=site+route
   const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,real_is_admin:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:site},{name:'uptilldawn-language',value:locale,url:site},{name:'uptilldawn-language-source',value:'account',url:site}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===site)return r.continue()
    if(loc.origin!==dbOrigin)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':site,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if((readMode==='workplaces'&&key==='workplaces'&&loc.searchParams.get('select')==='id,event_id,name,is_active')||
       (readMode==='materials'&&key==='inventory_items'&&loc.searchParams.get('select')?.includes('asset_code')))
     return r.fulfill({status:503,headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'},json:{code:'PGRST000',message:'fixture unavailable'}})
    assert.ok(method==='GET'||method==='HEAD'||loc.pathname.includes('/rpc/'),'no hosted write')
    let value=key==='upt_current_session_context'||key==='upt_current_profile'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     ['upt_is_admin','upt_is_approved','upt_can_manage_administration'].includes(key)?true:
     key==='upt_current_effective_role'?'admin':key==='upt_my_portal_assignments'?[{portal:'administration',role:'admin',approved:true,revoked_at:null}]:
     key==='events'?(readMode==='missing-event'?[]:[{id:event,name:'Fixture event',status:'published'},...(includeSecond&&readMode!=='partial-event'?[{id:secondEvent,name:'Fixture second event',status:'published'}]:[])]):
     key==='workplaces'?[{id:workplace,event_id:event,name:'Fixture event workplace',is_active:true},...(includeSecond?[{id:secondWorkplace,event_id:secondEvent,name:'Fixture second workplace',is_active:true}]:[])]:
     key==='inventory_items'&&loc.searchParams.get('select')?.includes('asset_code')?
       readMode==='malformed-materials'?[null]:[{id:'693ee24d-b568-4733-adc1-abdc6488adac',workplace_id:workplace,name:'Fixture material',category:'Test',total_quantity:3,available_quantity:readMode==='balanced-zero'?0:3,issued_quantity:readMode==='contradictory-materials'?2:readMode==='balanced-zero'?1:0,damaged_quantity:readMode==='balanced-zero'?1:0,missing_quantity:readMode==='balanced-zero'?1:0,item_kind:'consumable'}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(value))value=value[0]??null
    return r.fulfill({json:value,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(22000)
   if(process.env.UPT_STOCK_BALANCE_MODE)readMode='contradictory-materials'
   await page.goto(target,{waitUntil:'domcontentloaded'})
   const retryWorkplace=page.locator('[data-inventory-read-retry="workplaces"]')
   const retryMaterial=page.locator('[data-inventory-read-retry="materials"]')
   const workplaceHeading=page.getByRole('heading',{name:'Fixture event workplace',exact:true})
   if(process.env.UPT_STOCK_BALANCE_MODE){
    const material=page.getByText('Fixture material',{exact:true})
    if(process.env.UPT_STOCK_BALANCE_MODE==='before'){
     await material.first().waitFor()
     assert.equal(await retryMaterial.count(),0)
     console.log('RED contradictory inventory displayed as verified',locale,mobile?'mobile':'desktop')
    }else{
     await retryMaterial.getByRole('status').waitFor()
     assert.equal(await workplaceHeading.count(),1)
     assert.equal(await material.count(),0)
     readMode='balanced-zero'
     await retryMaterial.getByRole('link',{name:retryReadCopy[locale],exact:true}).click()
     await material.first().waitFor()
     assert.equal(page.url(),target)
     assert.equal(await retryMaterial.count(),0)
     assert.equal(unexpectedActions,0)
     console.log('PASS contradictory stock stopped; verified zero available shown after same-route retry',locale,mobile?'mobile':'desktop')
    }
    continue
   }
   await retryWorkplace.getByRole('status').waitFor()
   assert.equal(await page.getByText(emptyWorkplace[locale],{exact:false}).count(),0)
   assert.equal(await workplaceHeading.count(),0)
   readMode='ok'
   await retryWorkplace.getByRole('link',{name:retryReadCopy[locale],exact:true}).click()
   await workplaceHeading.waitFor()
   assert.equal(page.url(),target)
   assert.equal(await retryWorkplace.count(),0)
   console.log('PASS workplace failure, localized retry and preserved event/filter',locale,mobile?'mobile':'desktop')

   for(const failure of ['malformed-materials','materials']){
   readMode=failure
   await page.goto(target,{waitUntil:'domcontentloaded'})
   await retryMaterial.getByRole('status').waitFor()
   assert.equal(await workplaceHeading.count(),1)
   const counts={nl:'0 ITEMS',en:'0 ITEMS',fr:'0 ARTICLES',de:'0 ARTIKEL'}
   const material=page.getByText('Fixture material',{exact:true})
   assert.equal(await page.getByText(counts[locale],{exact:true}).count(),0)
   assert.equal(await material.count(),0)
   readMode='ok'
   await retryMaterial.getByRole('link',{name:retryReadCopy[locale],exact:true}).click()
   await workplaceHeading.waitFor()
   assert.equal(page.url(),target)
   assert.equal(await retryMaterial.count(),0)
   await material.first().waitFor()
   assert.equal(unexpectedActions,0)
   console.log('PASS material failure not reported as zero, same-route retry without write',failure,locale,mobile?'mobile':'desktop')
   }
   for(const partial of [false,true]){
    readMode=partial?'partial-event':'missing-event'
    includeSecond=partial
    await page.goto(target,{waitUntil:'domcontentloaded'})
    await retryWorkplace.getByRole('status').waitFor()
    assert.equal(await page.getByText(emptyWorkplace[locale],{exact:false}).count(),0)
    assert.equal(await workplaceHeading.count(),partial?1:0)
    const second=page.getByRole('heading',{name:'Fixture second workplace',exact:true})
    assert.equal(await second.count(),0)
    readMode='ok'
    await retryWorkplace.getByRole('link',{name:retryReadCopy[locale],exact:true}).click()
    await workplaceHeading.waitFor()
    if(partial)await second.waitFor()
    assert.equal(page.url(),target)
    assert.equal(await retryWorkplace.count(),0)
    assert.equal(unexpectedActions,0)
    console.log('PASS missing event join warns, keeps confirmed rows, and retries in place',partial?'partial':'all',locale,mobile?'mobile':'desktop')
   }
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
