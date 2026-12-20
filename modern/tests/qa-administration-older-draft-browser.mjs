import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

const port=55431, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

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
import {finalOperationsActionResponse} from '../src/api/native-final-operations-actions.ts'
const draftId='635fed14-00f9-4add-ae55-000000000101',foreign='635fed14-00f9-4add-ae55-000000000102'
const path='/portals/administration/modules/events'
const readRecovery=process.env.UPT_EVENT_REGISTER_RECOVERY_ONLY==='1'
const recoveryCopy={
 nl:['Evenementen konden niet worden geladen.','Opnieuw proberen','Geen evenementen gevonden.','Dit concept is niet beschikbaar.'],
 fr:['Impossible de charger les événements.','Réessayer','Aucun événement.','Ce brouillon est indisponible.'],
 en:['Unable to load events.','Try again','No events found.','This draft is unavailable.'],
 de:['Veranstaltungen konnten nicht geladen werden.','Erneut versuchen','Keine Veranstaltungen gefunden.','Dieser Entwurf ist nicht verfügbar.'],
}
const action='app/(app)/portals/administration/modules/[slug]/page.tsx#saveAdministrationEventDraft'
const newer=Array.from({length:50},(_,i)=>({id:'635fed14-00f9-4add-ae55-'+String(i+1).padStart(12,'0'),status:'draft',name:'Later fixture '+i,created_by:actorId,venue:'',start_at:'2034-01-21T11:00:00Z',end_at:'2034-01-21T13:00:00Z'}))
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ['nl','fr','en','de']) for(const mobile of [false,true]) {
  const ctx=await browser.newContext({locale,timezoneId:'Europe/Brussels',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try {
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let exact=0,writes=0,geocodes=0,scene,listReads=0,pendingRead=''
   const assignments=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
   const rpc=async(key,args)=>{
    let data
    if(key==='upt_current_session_context')data=[profile]
    else if(key==='upt_my_portal_assignments')data=assignments
    else if(key==='upt_administration_save_located_event_draft'){
     assert.equal(args.p_event_id,writes===0?null:draftId)
     assert.equal(args.p_name,'Old signed draft fixture')
     assert.equal(args.p_start_at,'2030-01-10T09:00:00.000Z')
     assert.equal(args.p_end_at,'2030-01-10T10:00:00.000Z')
     assert.equal(args.p_venue,'Loopback Hall')
     assert.equal(args.p_address,writes===0?'Fixture Street 42':'Replacement Street 5')
     assert.equal(args.p_latitude,writes===0?0:null)
     assert.equal(args.p_longitude,writes===0?4.125:null)
     scene={id:draftId,name:args.p_name,venue:args.p_venue,address:args.p_address,latitude:args.p_latitude,longitude:args.p_longitude,status:'draft',created_by:actorId,start_at:args.p_start_at,end_at:args.p_end_at}
     writes++;data=draftId
    }else throw Error('unexpected native RPC '+key)
    return {data,error:null}
   }
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/geocode/autocomplete'){
     geocodes++
     assert.equal(loc.searchParams.get('lang'),locale)
     return r.fulfill({status:200,json:{results:[{id:'fixture-hall',name:'Loopback Hall',formatted:'Fixture Street 42',addressLine1:'Fixture Street 42',resultType:'ngi-address',latitude:0,longitude:4.125}]}})
    }
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST')return r.fulfill({status:200,json:{value:[]}})
    if(loc.origin===origin&&loc.pathname==='/api/migration/actions'&&method==='POST'){
     assert.equal(r.request().headers()['x-uptilldawn-action-hint'],action)
     const resp=await finalOperationsActionResponse(new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()}),{auth:{getUser:async()=>({data:{user:actor},error:null})},rpc},action)
     return r.fulfill({status:resp.status,body:await resp.text(),headers:{'content-type':resp.headers.get('content-type')}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?false:key==='upt_can_manage_administration'?true:key==='upt_my_portal_assignments'?assignments:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if(key==='events'){
     if(loc.searchParams.has('id')){
      exact++
      if(pendingRead==='draft')return
      assert.equal(loc.searchParams.get('created_by'),'eq.'+actorId)
      assert.equal(loc.searchParams.get('status'),'eq.draft')
      json=scene&&loc.searchParams.get('id')==='eq.'+draftId?[scene]:[]
     }else{
      listReads++
      if(pendingRead==='list')return
      json=newer
     }
    }
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(7500)
   page.on('pageerror',e=>console.error('PAGEERROR',e.message))
   if(readRecovery){
    const target=origin+path+'?draft='+draftId
    const [warn,retry,empty,absent]=recoveryCopy[locale]
    const editor=page.locator('details[open] input[name=event_id][value="'+draftId+'"]')
    scene={...newer[0],id:draftId,name:'Independently confirmed draft'}
    await page.addInitScript(()=>{const timer=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...a)=>timer(fn,ms===3400?500:ms,...a)})
    for(const mode of ['list','draft']){
     pendingRead=mode;listReads=0;exact=0
     await page.goto(target,{waitUntil:'domcontentloaded'})
     const status=mode==='list'?page.getByRole('alert').filter({hasText:warn}):page.locator('[data-draft-read-unavailable]')
     await status.waitFor({timeout:4000})
     assert.equal(await page.getByText(empty,{exact:true}).count(),0)
     assert.equal(await page.getByText(absent,{exact:false}).count(),0)
     assert.equal(await editor.count(),mode==='list'?1:0)
     assert.equal(await page.getByText('Later fixture 0',{exact:true}).count(),mode==='draft'?1:0)
     assert.equal(page.url(),target)
     assert.ok(listReads>=1);assert.ok(exact>=1)
     pendingRead=''
     const again=status.locator('..').getByRole('link',{name:retry,exact:true})
     await (mobile?again.tap():again.click())
     await editor.waitFor({state:'attached'})
     await status.waitFor({state:'detached'})
     assert.equal(page.url(),target)
     assert.deepEqual([writes,geocodes],[0,0])
     console.log('PASS event register preserves confirmed data',mode,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   await page.goto(origin+path+'?create=1',{waitUntil:'domcontentloaded'})
   await page.locator('[data-qa-control="office-draft-name"]').fill('Old signed draft fixture')
   await page.locator('#administration-event-draft input[type=datetime-local]').nth(0).fill('2030-01-10T10:00')
   await page.locator('#administration-event-draft input[type=datetime-local]').nth(1).fill('2030-01-10T11:00')
   const create=page.locator('#administration-event-draft')
   const locationNames={
    nl:['Locatie','Adres'],fr:['Lieu','Adresse'],en:['Venue','Address'],de:['Ort','Adresse'],
   }[locale]
   const venue=create.getByRole('combobox',{name:locationNames[0],exact:true})
   await venue.fill('Manual pending')
   assert.equal(geocodes,0)
   await create.getByRole('checkbox').check()
   await venue.fill('Loopback')
   const suggestion=create.getByRole('option',{name:/Loopback Hall/})
   await (mobile?suggestion.tap():suggestion.click())
   assert.equal(await create.getByRole('combobox',{name:locationNames[1],exact:true}).inputValue(),'Fixture Street 42')
   assert.equal(await create.locator('[name=latitude]').inputValue(),'0')
   const save=page.locator('[data-qa-control="office-draft-save"]')
   await (mobile?save.tap():save.click())
   await page.waitForURL(origin+path+'?draft='+draftId)
   const editor=page.locator('details[open] input[name=event_id][value="'+draftId+'"]')
   await editor.waitFor({state:'attached'})
   assert.equal(await page.getByText('Old signed draft fixture',{exact:true}).count(),1)
   assert.ok(exact>=1);assert.equal(writes,1)
   await page.reload({waitUntil:'domcontentloaded'});await editor.waitFor({state:'attached'})
   const draftForm=page.locator('details[open] form').filter({has:page.locator('input[name=event_id][value="'+draftId+'"]')})
   const address=draftForm.getByRole('combobox',{name:locationNames[1],exact:true})
   assert.equal(await address.inputValue(),'Fixture Street 42')
   assert.equal(await draftForm.locator('[name=longitude]').inputValue(),'4.125')
   await address.fill('Replacement Street 5')
   assert.equal(await draftForm.locator('[name=latitude]').inputValue(),'')
   assert.equal(await draftForm.locator('[name=longitude]').inputValue(),'')
   const saveEdit=draftForm.locator('button[type=submit]')
   const saveRequest=page.waitForResponse(resp=>resp.url()===origin+'/api/migration/actions'&&resp.request().method()==='POST')
   await (mobile?saveEdit.tap():saveEdit.click())
   assert.equal((await saveRequest).status(),200)
   await page.reload({waitUntil:'domcontentloaded'});await editor.waitFor({state:'attached'})
   assert.equal(await address.inputValue(),'Replacement Street 5')
   assert.equal(await draftForm.locator('[name=longitude]').inputValue(),'')
   assert.equal(geocodes,1,'no address lookup without this form’s own opt-in')
   await page.goto(origin+path+'?draft='+foreign,{waitUntil:'domcontentloaded'})
   const warning={nl:'Dit concept is niet beschikbaar.',fr:'Ce brouillon est indisponible.',en:'This draft is unavailable.',de:'Dieser Entwurf ist nicht verfügbar.'}[locale]
   await page.getByText(warning,{exact:false}).waitFor()
   assert.equal(await page.locator('[name=event_id][value="'+foreign+'"]').count(),0)
   assert.equal(writes,2)
   console.log(JSON.stringify({locale,mobile,olderDraftKeptVisible:true,foreignDraftNotEditable:true,gpsPersistedAndInvalidatedOnAddressEdit:true,writes,geocodes}))
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
