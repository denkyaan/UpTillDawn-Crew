import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'

const dbOrigin='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,dbOrigin,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='635fed14-00f9-4add-ae55-000000000001',bookingId='635fed14-00f9-4add-ae55-000000000002'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,approved:true,account_blocked:false,is_owner:false,full_name:'Synthetic staff',verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const sess={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const rowId=n=>'77000000-0000-4000-8000-'+String(n).padStart(12,'0')
const make=(label,offset)=>Array.from({length:501},(_,i)=>({id:rowId(i+1+offset),name:label+' '+String(i+1)}))
const events=make('Synthetic event',0),agencies=make('Synthetic agency',600)
const previousAgency={id:rowId(1400),name:'Previously linked agency',email:'linked@example.invalid'}
const booking={id:bookingId,artist_name:'Synthetic booking',event_id:events[0].id,agency_contact_id:previousAgency.id,
 status:'negotiating',performance_at:null,fee_amount:null,currency:'EUR',internal_notes:null,rider_notes:null,follow_up_at:null,updated_at:'2026-12-01T12:00:00.000000+00:00'}
const labels={
 nl:['De boekingsgegevens konden niet worden geladen.','De agentschappen konden niet worden geladen. Herlaad om boekingsgegevens te wijzigen.','Opnieuw proberen'],
 fr:['Impossible de charger les données de réservation.','Impossible de charger les agences. Rechargez pour modifier la réservation.','Réessayer'],
 en:['Booking details could not be loaded.','Agencies could not be loaded. Reload to edit the booking details.','Try again'],
 de:[/^(?:Die )?Buchungsdaten konnten nicht geladen werden\.$/,'Die Agenturen konnten nicht geladen werden. Lade die Seite neu, um die Buchung zu bearbeiten.','Erneut versuchen'],
}
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(dist,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist,origin,
 fixture:'artist-booking-catalogue-full-pagination'})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[createError,editError,retry]] of Object.entries(labels))await Promise.all([false,true].map(async mobile=>{
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(sess),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let adminMode=false,writes=0,partial=''
   const reads=[]
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST')return r.fulfill({json:{value:[]}})
    if(!['GET','HEAD','OPTIONS'].includes(method)&&(loc.origin===origin||!loc.pathname.includes('/rpc/')))writes++
    if(loc.origin!==dbOrigin)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS',
     'access-control-expose-headers':'Content-Range, Retry-After','retry-after':'0'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    const id=loc.searchParams.get('id')
    if(!id&&['events','admin_counterparties'].includes(key)){
     const list=key==='events'?events:agencies
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||1000)
     reads.push([key,offset,loc.searchParams.get('order')])
     const data=partial===key&&offset>=500?[]:list.slice(offset,offset+limit)
     const range=(data.length?`${offset}-${offset+data.length-1}`:'*')+'/'+list.length
     return r.fulfill({json:data,headers:{...headers,'content-range':range}})
    }
    const role=adminMode?'admin':'staff'
    let json=key==='upt_current_session_context'?[{...profile,role,effective_role:role}]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?adminMode:key==='upt_can_manage_administration'?true:key==='upt_current_profile_completion'?[{required:false,completed:true}]:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
     key==='events'&&id==='eq.'+booking.event_id?[events[0]]:
     key==='admin_counterparties'&&id==='eq.'+previousAgency.id?[previousAgency]:
     key==='admin_artist_bookings'&&id==='eq.'+bookingId?[booking]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({json,headers})
   })
   const p=await ctx.newPage();p.setDefaultTimeout(13_000)
   await evidence?.start(p)
   const tap=target=>mobile?target.tap():target.click()
   for(const base of ['/portals/administration/modules/artists','/admin/management/artists']){
    adminMode=base.startsWith('/admin/')
    const target=origin+base+'/new?contract=1'
    const form=p.locator('form').filter({has:p.locator('[name="artist_name"]')})
    const eventSelection=form.locator('select[name="event_id"]')
    const agencySelection=form.locator('select[name="agency_contact_id"]')
    for(const broken of ['events','admin_counterparties']){
     partial=broken
     await p.goto(target,{waitUntil:'domcontentloaded'})
     await p.getByRole('alert').getByText(createError,{exact:true}).waitFor()
     assert.equal(await form.count(),0,'incomplete second page must not permit creation')
     partial=''
     await tap(p.getByRole('link',{name:retry,exact:true}))
     await eventSelection.waitFor()
     assert.equal(p.url(),target)
     await eventSelection.selectOption(events.at(-1).id)
     await agencySelection.selectOption(agencies.at(-1).id)
     assert.equal(await eventSelection.inputValue(),events.at(-1).id)
     assert.equal(await agencySelection.inputValue(),agencies.at(-1).id)
    }
   }
   adminMode=false
   const detail=origin+'/portals/administration/modules/artists/'+bookingId
   const options=p.locator('select[name="agency_contact_id"]')
   partial='admin_counterparties'
   await p.goto(detail,{waitUntil:'domcontentloaded'})
   await p.getByText(editError,{exact:true}).waitFor()
   assert.equal(await options.count(),0)
   assert.equal(await p.locator('input[name="booking_revision"]').count(),0)
   await p.getByText('Previously linked agency', {exact:false}).first().waitFor()
   partial=''
   await tap(p.getByRole('link',{name:retry,exact:true}))
   await options.waitFor()
   assert.equal(p.url(),detail)
   assert.equal(await options.inputValue(),previousAgency.id)
   await options.selectOption(agencies.at(-1).id)
   assert.equal(await options.inputValue(),agencies.at(-1).id)
   assert.ok(reads.some(([key,offset,order])=>key==='events'&&offset===500&&order.includes('id.asc')))
   assert.ok(reads.some(([key,offset,order])=>key==='admin_counterparties'&&offset===500&&order.includes('id.asc')))
   assert.equal(writes,0)
   await evidence?.finish(p)
   console.log('PASS older DJ events and agencies, fail-closed creation, retained existing agency',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
