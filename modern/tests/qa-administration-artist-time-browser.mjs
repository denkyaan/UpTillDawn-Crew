import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const port=55456, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='all'?builtBrowserChunkEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'administration-artist-local-clock',tracked:['app/(app)/portals/administration/modules/artists/new/page.tsx']}):null

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d', shiftId='22712aba-2273-4ad0-9c0f-d0e828eb86e2', workplaceId='20894b90-415e-4e06-9b9c-38405d9e2764'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'
const path='/portals/administration/modules/artists/new'
const action='app/(app)/portals/administration/modules/artists/new/page.tsx#createBooking'
const detailAction='app/(app)/portals/administration/modules/artists/[id]/page.tsx#updateBooking'
const overdue='2001-02-02T13:34:12.123456+00:00'
const agency='635fed14-00f9-4add-ae55-000000000103', revision='2026-12-05T10:00:00.123456+00:00'
const missing='635fed14-00f9-4add-ae55-000000000101',booking='635fed14-00f9-4add-ae55-000000000102'
const copy={
 nl:['Het gekozen evenement is niet beschikbaar.','De boekingsgegevens konden niet worden geladen.','Opnieuw proberen','Tijdzone van je toestel'],
 fr:['L’événement sélectionné est indisponible.','Impossible de charger les données de réservation.','Réessayer','Fuseau horaire de votre appareil'],
 en:['The selected event is unavailable.','Booking details could not be loaded.','Try again','Your device’s time zone'],
 de:['Die gewählte Veranstaltung ist nicht verfügbar.','Die Buchungsdaten konnten nicht geladen werden.','Erneut versuchen','Zeitzone deines Geräts'],
}
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,words] of Object.entries(copy)) for(const mobile of [false,true]) {
  const ctx=await browser.newContext({locale,timezoneId:'Europe/Brussels',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try {
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let writes=0, dependents=0, temporary=false
   let bookingRow={id:booking,status:'negotiating',artist_name:'QA booking',internal_notes:null,rider_notes:null,event_id:eventId,agency_contact_id:null,performance_at:null,fee_amount:null,currency:'EUR',follow_up_at:overdue,updated_at:revision}
   const partner={id:agency,name:'QA agency',email:'qa@example.invalid',kind:'supplier'}
   let pretendAdmin=false
   const assignments=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
   const rpc=async(key)=>{
    if(key==='upt_current_session_context')return {data:[pretendAdmin?{...profile,role:'admin',effective_role:'admin'}:profile],error:null}
    if(key==='upt_my_portal_assignments')return {data:assignments,error:null}
    if(key==='upt_is_admin')return {data:pretendAdmin,error:null}
    throw Error('unexpected native RPC '+key)
   }
   const db={auth:{getUser:async()=>({data:{user:actor},error:null})},rpc,from(table){
    if(table==='events')return {select:()=>({eq:(name,event)=>({maybeSingle:async()=>{
     assert.equal(name,'id');assert.equal(event,eventId);return {data:{id:eventId},error:null}
    }})})}
    if(table==='admin_counterparties')return {select:()=>({eq:(name,id)=>{
     assert.equal(name,'id');assert.equal(id,agency)
     const q={retry(value){assert.equal(value,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},maybeSingle:async()=>({data:partner,error:null})}
     return q
    }})}
    if(table==='admin_artist_bookings')return {
     select:()=>({eq:(name,id)=>{
      assert.equal(name,'id');assert.equal(id,booking)
      const q={retry(value){assert.equal(value,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},maybeSingle:async()=>({data:bookingRow,error:null})}
      return q
     }}),
     update:row=>{
      const conditions={}
      const q={
       eq(k,v){conditions[k]=v;return q},
       is(k,v){conditions[k]=v;return q},
       select(column){assert.equal(column,'id');return q},
       retry(value){assert.equal(value,false);return q},
       abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
       async maybeSingle(){
        assert.deepEqual(conditions,{id:booking,status:'negotiating',updated_at:bookingRow.updated_at,internal_notes:null})
        assert.equal(row.performance_at,'2030-07-12T19:30:00.000Z')
        assert.equal(row.agency_contact_id,agency);assert.equal(row.fee_amount,150.25)
        if(row.status==='confirmed')assert.equal(row.follow_up_at,null)
        else assert.ok(!('follow_up_at' in row),'unrelated save must not overwrite an overdue reminder')
        bookingRow={...bookingRow,...row};writes++;return {data:{id:booking},error:null}
       }
      }
      return q
     },
     insert:row=>{
      const q={
       select(column){assert.equal(column,'id');return q},
       retry(enabled){assert.equal(enabled,false);return q},
       abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
       async maybeSingle(){
        assert.match(row.id,/^[a-f0-9-]{36}$/)
        assert.equal(row.performance_at,'2030-07-12T19:30:00.000Z')
        assert.equal(row.event_id,eventId);writes++;return {data:{id:row.id},error:null}
       },
      }
      return q
     }}
    throw Error('unexpected table: '+table)
   }}
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST')return r.fulfill({status:200,json:{value:[]}})
    if(loc.origin===origin&&loc.pathname==='/api/migration/actions'&&method==='POST'){
     const actionId=r.request().headers()['x-uptilldawn-action-hint']
     assert.ok([action,detailAction].includes(actionId))
     const resp=await finalAdminDetailsResponse(new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()}),db,actionId)
     return r.fulfill({status:resp.status,body:await resp.text(),headers:{'content-type':resp.headers.get('content-type')}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='events'&&temporary)return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture unavailable'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
    if(key==='admin_counterparties'||key==='admin_artist_bookings')dependents++
    let json=key==='upt_current_session_context'?[pretendAdmin?{...profile,role:'admin',effective_role:'admin'}:profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?pretendAdmin:key==='upt_can_manage_administration'?true:key==='upt_my_portal_assignments'?assignments:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'&&loc.searchParams.get('id')==='eq.'+eventId?[{id:eventId,name:'Synthetic event'}]:
     key==='admin_artist_bookings'&&loc.searchParams.get('id')==='eq.'+booking?[bookingRow]:
     key==='admin_counterparties'?[partner]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    if(Array.isArray(json)&&(r.request().headers().prefer||'').includes('count=exact')){
     const start=Number(loc.searchParams.get('offset')||0)
     return r.fulfill({status:200,json,headers:{...headers,'content-range':(json.length?`${start}-${start+json.length-1}`:'*')+'/'+json.length,
      'access-control-expose-headers':'Content-Range'}})
    }
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(7500)
   await evidence?.start(page)
   await page.goto(origin+path+'?contract=1&event='+missing,{waitUntil:'domcontentloaded'})
   await page.getByText(words[0],{exact:false}).waitFor()
   assert.equal(await page.locator('[name=artist_name]').count(),0)
   assert.equal(dependents,0)
   temporary=true
   const target=origin+path+'?event='+eventId
   await page.goto(target,{waitUntil:'domcontentloaded'})
   await page.getByText(words[1],{exact:true}).waitFor().catch(async e=>{console.error(page.url(),(await page.locator('main').last().innerText()).slice(0,2000));throw e})
   assert.equal(dependents,0)
   temporary=false
   const retry=page.getByRole('link',{name:words[2],exact:true})
   await (mobile?retry.tap():retry.click())
   await page.getByText(words[3],{exact:true}).waitFor()
   assert.equal(page.url(),target)
   await page.locator('[name=artist_name]').fill('Synthetic artist')
   const time=page.locator('input[type=datetime-local]')
   await time.fill('2030-03-31T02:30')
   assert.equal(await time.evaluate(el=>el.validity.valid),false)
   await time.fill('2030-07-12T21:30')
   assert.equal(await page.locator('[name=performance_at]').inputValue(),'2030-07-12T19:30:00.000Z')
   const save=page.locator('form').filter({has:page.locator('[name=artist_name]')}).getByRole('button')
   const response=page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']===action)
   await (mobile?save.tap():save.click())
   assert.equal((await response).status(),200)
   assert.equal(writes,1)
   const detailUrl=origin+path.replace('/new','/')+booking
   await page.goto(detailUrl,{waitUntil:'domcontentloaded'})
   const detail=page.locator('form').filter({has:page.locator('[name=booking_revision]')})
   const fee=detail.locator('[name=fee_amount]')
   await fee.waitFor()
   const description=await fee.getAttribute('aria-describedby')
   assert.ok(description)
   assert.match(await page.locator('#'+description).innerText(),/150/)
   const follow=detail.locator('[name=follow_up_at]')
   assert.equal(await follow.inputValue(),'2001-02-02T13:34')
   const followHint=await follow.getAttribute('aria-describedby')
   assert.ok(followHint)
   assert.match(await page.locator('#'+followHint).innerText(),/UTC/)
   await detail.locator('[name=agency_contact_id]').selectOption(agency)
   await detail.locator('input[type=datetime-local]').first().fill('2030-07-12T21:30')
   await fee.fill('999999999.01')
   assert.equal(await fee.evaluate(input=>input.validity.rangeOverflow),true)
   const updateButton=detail.getByRole('button')
   await (mobile?updateButton.tap():updateButton.click())
   assert.equal(writes,1,'an over-limit edit must not reach the booking writer')
   await fee.fill('150.25')
   const update=page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']===detailAction)
   await (mobile?updateButton.tap():updateButton.click())
   assert.equal((await update).status(),200)
   assert.equal(writes,2)
   assert.equal(page.url(),detailUrl)
   await page.reload({waitUntil:'domcontentloaded'})
   await fee.waitFor()
   assert.equal(await fee.inputValue(),'150.25')
   assert.equal(await detail.locator('[name=agency_contact_id]').inputValue(),agency)
   assert.equal(bookingRow.performance_at,'2030-07-12T19:30:00.000Z')
   assert.equal(await follow.inputValue(),'2001-02-02T13:34')
   assert.equal(bookingRow.follow_up_at,overdue)
   pretendAdmin=true
   await page.reload({waitUntil:'domcontentloaded'})
   const status=detail.locator('[name=status]')
   await status.selectOption('confirmed')
   partner.kind='customer'
   const rejected=page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']===detailAction)
   await (mobile?updateButton.tap():updateButton.click())
   assert.equal((await rejected).status(),422)
   assert.equal(writes,2)
   assert.equal(page.url(),detailUrl)
   const failure=page.locator('[data-app-error=true]')
   await failure.waitFor()
   partner.kind='both'
   const reopen=failure.getByRole('button',{name:words[2],exact:true})
   await (mobile?reopen.tap():reopen.click())
   await status.selectOption('confirmed')
   assert.equal(page.url(),detailUrl)
   assert.equal(writes,2,'returning to the form must not replay the failed save')
   const confirmed=page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']===detailAction)
   await (mobile?updateButton.tap():updateButton.click())
   const confirmation=await confirmed
   assert.equal(confirmation.status(),200,await confirmation.text())
   assert.equal(writes,3)
   assert.equal(bookingRow.status,'confirmed')
   console.log(JSON.stringify({locale,mobile,unavailableAndRetry:true,invalidClockBlocked:true,exactUtcSaved:true,incompleteDraftCompleted:true,overdueReminderPreserved:true,invalidExistingAgencyRejected:true,eligibleExistingAgencyConfirmed:true}))
   await evidence?.finish(page)
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
