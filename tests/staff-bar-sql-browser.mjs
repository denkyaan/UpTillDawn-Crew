import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer,request as httpRequest} from 'node:http'
import {Readable} from 'node:stream'
import {staffRegisterRequest} from '../lib/venue/staff-register-request.ts'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const labels={
 nl:['1 halve bon ontvangen','1 bonnetje ontvangen','Afrekenen','Ontvangst geboekt','Volgende bestelling','Opnieuw controleren'],
 en:['Receive 1 half voucher','Receive 1 voucher','Checkout','Checkout recorded','Next order','Check again'],
 fr:['Recevoir 1 demi-ticket','Recevoir 1 ticket','Encaisser','Encaissement enregistré','Commande suivante','Vérifier à nouveau'],
 de:['1 halben Bon annehmen','1 Bon annehmen','Abrechnen','Buchung erfasst','Nächste Bestellung','Erneut prüfen'],
}
const voucherReset={nl:'Geen bonnetjes ontvangen of bonnetjes teruggegeven',en:'No vouchers taken or vouchers returned',fr:'Aucun ticket reçu ou tickets rendus',de:'Keine Bons angenommen oder Bons zurückgegeben'}
const voucherCheck={nl:'Controleer vóór ontvangst',en:'Check before accepting',fr:'Vérifier avant de recevoir',de:'Vor Annahme prüfen'}
const cupLabels={nl:'Beker toevoegen',en:'Add cup',fr:'Ajouter un gobelet',de:'Becher hinzufügen'}
const tokenLabels={
 nl:['Afrekenen','Bevestig ontvangen cash','Terug','Ontvangst geboekt','Volgende bestelling','Opnieuw controleren'],
 en:['Checkout','Confirm cash received','Back','Checkout recorded','Next order','Check again'],
 fr:['Encaisser','Confirmer les espèces reçues','Retour','Encaissement enregistré','Commande suivante','Vérifier à nouveau'],
 de:['Abrechnen','Bargeldempfang bestätigen','Zurück','Buchung erfasst','Nächste Bestellung','Erneut prüfen'],
}
const cashReturned={nl:'Geen cash ontvangen of cash teruggegeven',en:'No cash taken or cash returned',fr:'Aucune espèce reçue ou espèces rendues',de:'Kein Bargeld angenommen oder Bargeld zurückgegeben'}
const closingLabels={
 nl:['Poging afsluiten','Poging afsluiten zonder verkoop'],
 en:['Close attempt','Close attempt without a sale'],
 fr:['Clôturer la tentative','Clôturer sans enregistrer de vente'],
 de:['Versuch abschließen','Versuch ohne Verkauf abschließen'],
}
export async function exerciseStaffRegisterBrowser({actorId,scope,privateBackend,book,lookup,inspect,resetCase,closeUnbooked,transfer,endShift,restartShift,paperMismatch,ecoCup=false,photoProof}){
 const nextOrigin=process.env.UPT_DISPOSABLE_STAFF_NEXT_ORIGIN
 if(nextOrigin&&!/^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(nextOrigin))throw Error('Next fixture requires a literal loopback origin')
 const appRoot=process.env.UPT_DISPOSABLE_STAFF_APP_ROOT||nextOrigin
 if(nextOrigin&&process.env.UPT_DISPOSABLE_STAFF_APP_ROOT)throw Error('Choose exactly one app fixture')
 const ordinary=process.env.UPT_DISPOSABLE_STAFF_SIGNED_UI==='1'
 const liveMode=ordinary&&process.env.UPT_DISPOSABLE_STAFF_OPERATIONAL_UI==='1'
 const packedBrowser=process.env.UPT_DISPOSABLE_STAFF_PACKED_BROWSER==='1'
 if(packedBrowser&&(!ordinary||nextOrigin||resolve(appRoot??'.')!==resolve('test-results/main-disposable-register/assets')))
  throw Error('Packed browser requires the exact local disposable artifact')
 const localeFilter=process.env.UPT_DISPOSABLE_STAFF_APP_LOCALE
 if(localeFilter&&(!ordinary||!Object.hasOwn(labels,localeFilter)))throw Error('Use a supported locale in the signed disposable UI')
 if(photoProof&&!ordinary)throw Error('Photo fixture requires the compiled signed Workplaces route')
 if(ordinary&&(!appRoot||nextOrigin))throw Error('Choose a compiled native UI for the signed staff fixture')
 const mockOrigin='https://uptilldawn-main.uptilldawn.workers.dev'
 const apiPrefix=ordinary?'/api/crew/register':appRoot?'/api/uptilldawn/staff-register-rehearsal':''
 const authOrigin=ordinary?'https://npbjrtiolqperdgljnhi.supabase.co':'http://127.0.0.1:54321'
 const cookieName=ordinary?'sb-npbjrtiolqperdgljnhi-auth-token':'sb-127-auth-token'
 const fixtureUser={id:actorId,email:'register@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
 const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
 const expires_at=Math.floor(Date.now()/1000)+3600
 const authSession={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
  token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:fixtureUser}
 const tokens=scope.station==='tokens'
 const merch=scope.station==='merch'
 const compiled=appRoot?null:await build({stdin:{sourcefile:'staff-bar-sql-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {StaffWorkplaceRegister} from './components/crew/staff-workplace-register'
 const actorId=${JSON.stringify(actorId)},card=${JSON.stringify({eventId:scope.eventId,workplaceId:scope.workplaceId})}
 const params=new URLSearchParams(location.search)
 const locale=params.get('locale')
 const workplaceId=params.get('other')==='1'?'ff000000-0000-4000-8000-000000000001':card.workplaceId
 const request=async (path,options)=>{
  const response=await fetch(path,{...options,cache:'no-store'})
  if(!response.ok)throw Error('fixture unavailable')
  return response.json()
 }
 createRoot(document.querySelector('#root')).render(<StaffWorkplaceRegister actorId={actorId} eventId={card.eventId} workplaceId={workplaceId} locale={locale}
  discover={signal=>request('/active-register',{signal})}
  loadCatalogue={(scope,signal)=>request('/catalogue?'+new URLSearchParams(scope),{signal})}
  transport={{
   checkout:(intent,signal)=>request('/checkout',{method:'POST',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify(intent)}),
   receipt:(ref,signal)=>request('/receipt?'+new URLSearchParams(ref),{signal}),
   ${closeUnbooked?"closeUnbooked:(ref,tenderClear,signal)=>request('/close-unbooked',{method:'POST',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify({ref,tenderClear})}),":""}
  }}/>)
 `},jsx:'automatic',bundle:true,write:false,outfile:'fixture.js'})
 const assets=new Map(compiled?.outputFiles.map(f=>[f.path.endsWith('.css')?'/fixture.css':'/fixture.js',f.contents]))
 const nonce=randomUUID()
 const signedCookie=cookieName+'=base64-'+encode(authSession)
 let visibleScope=scope
 const syntheticEventName='UPT-QA-REGISTER-'+scope.eventId
 const activeEventName=ordinary&&!liveMode?syntheticEventName:'Ordinary local event'
 let fixtureEventName=activeEventName
 function supabaseFixture(u,accept){
  const name=u.pathname.split('/').at(-1)
  const shift={id:visibleScope.workSessionId,event_id:scope.eventId,workplace_id:visibleScope.workplaceId,user_id:actorId,status:'active',role_name:'Crew',
   shift_kind:'event',response_status:'accepted',scheduled_start:'2026-01-01T00:00:00Z',scheduled_end:'2035-01-01T00:00:00Z',
   events:{name:fixtureEventName},workplaces:{name:'Fixture till'}}
  const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',
   email:fixtureUser.email,verified_email:fixtureUser.email}
  let result=name==='upt_current_session_context'||name==='upt_visible_operational_profiles'?[profile]:
   u.pathname==='/auth/v1/user'?fixtureUser:
   name==='events'?[{id:scope.eventId,name:fixtureEventName,status:'active',start_at:'2026-01-01T00:00:00Z',end_at:'2035-01-01T00:00:00Z'}]:
   name==='workplaces'?[{id:visibleScope.workplaceId,event_id:scope.eventId,name:'Fixture till',sort_order:1,is_active:true,minimum_staff:0,target_staff:0,maximum_staff:null}]:
   name==='shifts'?[shift]:
   name==='upt_chat_unread_total'||name==='upt_notification_badge_count'?0:[]
  if(String(accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(result))result=result[0]??null
  return result
 }
 const nextReads=[]
 // SSR requests do not pass through Playwright routing. Only this test-only
 // loopback stand-in accepts the exact synthetic bearer; it exposes no data or writes.
 const nextSupabase=nextOrigin?createServer((req,res)=>{
  const u=new URL(req.url,authOrigin)
  res.setHeader('content-type','application/json')
  res.setHeader('cache-control','no-store')
  if(req.headers.authorization!=='Bearer '+authSession.access_token||
     !(/^(?:GET|HEAD)$/.test(req.method)||req.method==='POST'&&u.pathname==='/rest/v1/rpc/upt_current_session_context')){
   res.statusCode=401;return res.end(JSON.stringify({message:'Not an authorized fixture read'}))
  }
  nextReads.push(u.pathname)
  res.end(JSON.stringify(supabaseFixture(u,req.headers.accept)))
 }):null
 let calls=[],lastIntent=null,badReceiptReads=0,failDiscovery=false,skipBooking=false
 let discoveryOverride=undefined,failSummary=false,malformedDiscovery=false,failPhoto=false,denyDiscovery=false
 let summaryReadsCount=0
 let tariffChanged=false,merchChange=null,barChange=null
 let boundary
 const sameDesk=ref=>['station','eventId','workplaceId'].every(k=>ref[k]===scope[k])
 const exactScope=ref=>sameDesk(ref)&&ref.workSessionId===scope.workSessionId
 const backend={
  async discover(){
   calls.push('discover')
   if(failDiscovery){failDiscovery=false;throw Error('Fixture discovery unavailable')}
   if(discoveryOverride!==undefined){const result=discoveryOverride;discoveryOverride=undefined;return result}
   return privateBackend.discover()
  },
  async catalogue(ref){
   calls.push('catalogue')
   const catalogue=await privateBackend.catalogue(ref)
   if(tariffChanged&&catalogue?.station==='tokens'){
    tariffChanged=false
    return {...catalogue,tariff:{...catalogue.tariff,revision:catalogue.tariff.revision+1,voucherCents:250}}
   }
   if(merchChange&&catalogue?.station==='merch'){
    const kind=merchChange;merchChange=null
    return {...catalogue,tiles:catalogue.tiles.map(tile=>tile.name!=='Shirt'?tile:kind==='stock'?{...tile,available:0}:{...tile,price:tile.price+1})}
   }
   if(barChange&&catalogue?.station==='bar'){
    const kind=barChange;barChange=null
    return {...catalogue,tariff:{...catalogue.tariff,...(kind==='half'?{allowHalf:false}:{ecoCup:{revision:2,unitHalfUnits:2}})}}
   }
   if(!photoProof?.beforePhoto)return catalogue
   return {...catalogue,tiles:catalogue.tiles.map(tile=>{const legacy={...tile};delete legacy.hasPhoto;return legacy})}
  },
  async photo(ref){
   calls.push('photo')
   if(failPhoto){failPhoto=false;throw Error('Temporary image read failure')}
   return privateBackend.photo(ref)
  },
  ...(ordinary?{async shiftSummary(ref){
   summaryReadsCount++
   assert.deepEqual(ref,visibleScope)
   if(failSummary){failSummary=false;throw Error('Summary fixture unavailable')}
   return privateBackend.shiftSummary(ref)
  }}:{}),
  async checkout(intent){
   assert.ok(exactScope(intent))
   lastIntent=intent
   calls.push('checkout')
   if(skipBooking){skipBooking=false;throw Error('No transaction started')}
   const booked=await privateBackend.checkout(intent)
   assert.equal(booked.receipt.requestId,intent.requestId)
   throw Error('Lost reply after SQL commit')
  },
  async receipt(ref){
   assert.ok(sameDesk(ref))
   calls.push('receipt')
   const result=await privateBackend.receipt(ref)
   if(result.status==='found'&&badReceiptReads>0){
    badReceiptReads--
    return {status:'found',receipt:{...result.receipt,...(tokens?{looseVouchers:999}:merch?{cashCents:1238}:{receivedHalfPieces:3})}}
   }
   return result
  },
  ...(closeUnbooked||process.env.UPT_DISPOSABLE_STAFF_RESTART==='1'?{async closeUnbooked(ref,tenderClear){
   assert.ok(sameDesk(ref))
   assert.equal(tenderClear,true)
   calls.push('close')
   const result=await privateBackend.closeUnbooked(ref,tenderClear)
   assert.equal(result.status,'closed-unbooked')
   assert.equal(result.closure.requestId,ref.requestId)
   throw Error('Lost close acknowledgement after commit')
  }}:{}),
 }
 // Only the disposable package routes the same browser through Workerd for both
 // assets and the cashier API. Browser auth and Worker REST terminate locally.
 let packedRuntime
 let packagedDocuments=0,packagedAssets=0
 const packagedOperations=new Set()
 const violations=[]
 if(packedBrowser){
  const {openPackedStaffRegisterRuntime}=await import('../modern/tests/packed-staff-register-runtime.mjs')
  const {testEnvironment,fixturePilotExpiry}=await import('../modern/tests/staff-register-http-fixture.mjs')
  async function signedFixture(request){
   const u=new URL(request.url)
   if(u.origin!==authOrigin||request.method!=='POST'||request.headers.get('authorization')!=='Bearer '+authSession.access_token||
      request.headers.get('apikey')!==testEnvironment.SUPABASE_ANON_KEY||
      !['upt_current_session_context','upt_own_register_staff_transport'].some(name=>u.pathname==='/rest/v1/rpc/'+name)){
    violations.push('non-fixture backend request')
    return Response.json({}, {status:503})
   }
   if(u.pathname.endsWith('/upt_current_session_context'))return Response.json(denyDiscovery?[]:supabaseFixture(u))
   const args=await request.json()
   const ref={station:args.p_station,eventId:args.p_event,workplaceId:args.p_workplace,workSessionId:args.p_session,requestId:args.p_request}
   packagedOperations.add(args.p_command)
   try{
    let result
    switch(args.p_command){
     case 'discover':result=await backend.discover();break
     case 'catalogue':delete ref.requestId;result=await backend.catalogue(ref);break
     case 'shift-summary':delete ref.requestId;result=await backend.shiftSummary(ref);break
     case 'tile-photo':delete ref.requestId;result=await backend.photo({...ref,tileId:args.p_request});break
     case 'receipt':{
      const reply=await backend.receipt(ref)
      result=reply.status==='absent'?{receipt:null,closure:null}:reply.status==='found'?{receipt:reply.receipt,closure:null}:
       reply.status==='closed-unbooked'?{receipt:null,closure:reply.closure}:null
      break
     }
     case 'close':result=await backend.closeUnbooked(ref,args.p_tender_clear);break
     case 'checkout':result=await backend.checkout({...ref,tiles:args.p_tiles?.items??args.p_tiles,...(args.p_tiles?.ecoCup?{ecoCup:args.p_tiles.ecoCup}:{}),...(ref.station==='bar'?
      {receivedHalfUnits:args.p_received,receivedHalfPieces:args.p_half_pieces}:
      {receivedCents:args.p_received,...(ref.station==='tokens'?{tariffRevision:args.p_tariff}:{})})});break
     default:violations.push('unknown register operation');return Response.json({}, {status:503})
    }
    return Response.json(result)
   }catch(error){
    if(error instanceof assert.AssertionError)violations.push(error.message)
    return Response.json({code:'42501',message:'Disposable fixture operation unavailable'},{status:403})
   }
  }
  packedRuntime=await openPackedStaffRegisterRuntime({...testEnvironment,UPT_STAFF_REGISTER_PILOT_EXPIRES_AT:fixturePilotExpiry(),UPT_STAFF_REGISTER_MAIN_TEST_EVENT:scope.eventId,
   UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR:actorId},signedFixture,true,true)
 }
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1')
  const json=(status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data))}
  if(packedRuntime){
   try{
    const target=new URL(req.url,mockOrigin)
    if(target.origin!==mockOrigin)return json(403,{})
    const method=req.method,headers=new Headers(req.headers)
    if(!new Set(headers.get('cookie')?.split(/;\s*/)??[]).has('staff_register_fixture='+nonce))headers.delete('cookie')
    const response=await packedRuntime.call(new Request(target,{method,headers,
     ...(method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{})}))
    if(response.ok&&url.pathname==='/workplaces')++packagedDocuments
    if(response.ok&&url.pathname.startsWith('/assets/'))++packagedAssets
    // Miniflare/Node may decompress internally; the loopback response is raw bytes.
    const outgoing=new Headers(response.headers)
    outgoing.delete('content-encoding');outgoing.delete('content-length')
    res.writeHead(response.status,Object.fromEntries(outgoing))
    return res.end(Buffer.from(await response.arrayBuffer()))
   }catch{if(!res.headersSent)res.writeHead(500);return res.end()}
  }
  if(nextOrigin&&!url.pathname.startsWith(apiPrefix)){
   if(!/^(?:GET|HEAD)$/.test(req.method))return json(405,{})
   const headers={...req.headers,host:new URL(nextOrigin).host}
   delete headers['x-forwarded-host']
   delete headers['x-forwarded-proto']
   const target=new URL(nextOrigin);target.pathname=url.pathname;target.search=url.search
   const upstream=httpRequest(target,{method:req.method,headers},response=>{
    const outgoing={...response.headers}
    if(outgoing.location?.startsWith(nextOrigin+'/'))outgoing.location=outgoing.location.slice(nextOrigin.length)
    res.writeHead(response.statusCode,outgoing);response.pipe(res)
   })
   upstream.on('error',()=>{if(!res.headersSent)json(502,{});else res.destroy()})
   return req.pipe(upstream)
  }
  if(appRoot&&!url.pathname.startsWith(apiPrefix)){
   const clean=url.pathname
   const asset=/^\/assets\/[a-zA-Z0-9._-]+$/.test(clean)||/^\/[a-zA-Z0-9._-]+\.(js|png|svg|json|webmanifest)$/.test(clean)?clean.slice(1):'index.html'
   const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
   try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');return res.end(await readFile(join(resolve(appRoot),asset)))}
   catch{return json(404,{})}
  }
  if(assets.has(url.pathname)){
   res.setHeader('content-type',url.pathname.endsWith('.css')?'text/css':'text/javascript');return res.end(assets.get(url.pathname))
  }
  if(url.pathname==='/workplaces'){
   res.setHeader('content-type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Isolated staff register fixture</title><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>')
  }
  try{
   const method=req.method
   const response=await boundary(new Request(new URL(req.url,ordinary?mockOrigin:origin),{method,headers:req.headers,
    ...(method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{})}))
   res.writeHead(response.status,Object.fromEntries(response.headers))
   res.end(Buffer.from(await response.arrayBuffer()))
  }catch{res.writeHead(500,{'cache-control':'no-store'});res.end()}
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const origin='http://127.0.0.1:'+server.address().port
 const url=ordinary?mockOrigin:origin
 boundary=staffRegisterRequest({origin:url,prefix:apiPrefix,authorize:async request=>{
  if(denyDiscovery&&new URL(request.url).pathname===apiPrefix+'/active-register')return null
  const cookies=new Set(request.headers.get('cookie')?.split(/;\s*/)??[])
  return cookies.has('staff_register_fixture='+nonce)&&(!appRoot||cookies.has(signedCookie))?backend:null
 }})
 let browser
 try{
  if(nextSupabase){
   await new Promise((resolve,reject)=>nextSupabase.once('error',reject).listen(54321,'127.0.0.1',resolve))
   const blocked=await fetch(url+'/workplaces?register=rehearsal',{redirect:'manual'})
   assert.equal(blocked.status,307)
   assert.equal(new URL(blocked.headers.get('location'),url).pathname,'/login')
   assert.deepEqual(nextReads,[])
  }
  assert.equal((await fetch(origin+apiPrefix+'/active-register')).status,401)
  const beforeWrongDesk=await inspect()
  const wrongDesk='ff000000-0000-4000-8000-000000000001'
  const otherCatalogue=await fetch(origin+apiPrefix+'/catalogue?'+new URLSearchParams({...scope,workplaceId:wrongDesk}),{
   headers:{Cookie:'staff_register_fixture='+nonce+(appRoot?'; '+signedCookie:'')},
  })
  assert.equal(otherCatalogue.status,503,'the actual SQL guard refuses a different desk even with the signed fixture session')
  assert.deepEqual(await otherCatalogue.json(),{status:'unavailable'})
  assert.deepEqual(await inspect(),beforeWrongDesk)
  assert.deepEqual(calls,['catalogue'],'the request reached the guarded backend without falling back')
  calls=[]
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
  for(const [locale,[first,second,third,recorded,next,retry]] of Object.entries(tokens||merch?tokenLabels:labels))for(const mobile of [false,true]){
   if(localeFilter&&localeFilter!==locale)continue
   if(appRoot&&process.env.UPT_DISPOSABLE_STAFF_APP_SMOKE==='1'&&!(locale==='nl'&&!mobile||locale==='fr'&&mobile))continue
   const [half,whole,checkout]=[first,second,tokens?first:merch?second:third]
   const confirm=second,back=third
   const station=tokens?'token':merch?'merch':'bar'
   calls=[];lastIntent=null;badReceiptReads=1
   let context
   try{
    context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
    await context.addCookies([{name:'staff_register_fixture',value:nonce,url},...(appRoot?[
     {name:cookieName,value:'base64-'+encode(authSession),url},
     {name:'uptilldawn-language',value:locale,url},{name:'uptilldawn-language-source',value:'account',url},
    ]:[])])
    if(appRoot)await context.routeWebSocket('**/*',ws=>ws.close())
    await context.route('**/*',async route=>{
     const u=new URL(route.request().url())
     if(u.origin===url){
      if(!ordinary)return route.continue()
      // Fulfill the real compiled origin on loopback only. No requests are
      // sent to Main or its actual Supabase instance.
      const request=route.request()
      const headers=await request.allHeaders()
      const response=await fetch(origin+u.pathname+u.search,{
       method:request.method(),headers,redirect:'manual',
       ...(request.postDataBuffer()?{body:request.postDataBuffer()}:{}),
      })
      if(malformedDiscovery&&u.pathname===apiPrefix+'/active-register'&&response.ok){
       malformedDiscovery=false
       return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({station:scope.station})})
      }
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),
       body:Buffer.from(await response.arrayBuffer())})
     }
     if(!appRoot||u.origin!==authOrigin)return route.abort()
     const headers={'access-control-allow-origin':url,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
     if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
     const result=supabaseFixture(u,route.request().headers().accept)
     return route.fulfill({status:200,json:result,headers})
    })
    const createPage=async()=>{
     const p=await context.newPage()
     if(appRoot){p.setDefaultTimeout(8500);p.on('pageerror',error=>console.error('Staff app fixture page error:',error.message))}
     return p
    }
    let page=await createPage()
    const pageUrl=url+'/workplaces?locale='+locale+(appRoot?(ordinary?'':'&register=rehearsal')+
     '&event='+scope.eventId+'&workplace='+scope.workplaceId:'')
    const registerMarker=ordinary?'[data-staff-app-register]':'[data-staff-app-rehearsal]'
    const register=()=>appRoot?page.locator(registerMarker):page
    const ordinaryName=tokens?{nl:'Tokens',en:'Tokens',fr:'Jetons',de:'Wertmarken'}[locale]:
     merch?'Merch':{nl:'Drank',en:'Drinks',fr:'Boissons',de:'Getränke'}[locale]
    const button=name=>register().getByRole('button',{name,exact:true})
    const physicalKey=['upt-register-intent-v1',actorId,scope.station,scope.eventId,scope.workplaceId,'physical-tender'].join(':')
    async function hasOtherTabTenderAccess(){
     const colleague=await context.newPage()
     const address=url+'/fixture-tender-tab'
     try{
      await colleague.route(address,r=>r.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Tender fixture</title>'}))
      await colleague.goto(address)
      return await colleague.evaluate(key=>navigator.locks.request(key,{ifAvailable:true},held=>Boolean(held)),physicalKey)
     }finally{await colleague.close()}
    }
    async function verifyTenderCannotCollapse(){
     if(!ordinary)return
     assert.equal(await hasOtherTabTenderAccess(),false,'a second tab cannot start collecting physical tender at the same desk')
     const tab=button(ordinaryName)
     // This is the actual signed application's tab, not a component stub.
     await tab.and(register().locator('[aria-expanded="true"]')).waitFor()
     await tab.dispatchEvent('click')
     assert.equal(await tab.getAttribute('aria-expanded'),'true','the till must remain open until tender is resolved')
     assert.equal(await tab.getAttribute('aria-disabled'),'true')
     assert.equal(await register().locator('[data-staff-tender-pending]').count(),1)
     assert.equal(await page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))),true)
     assert.ok(!calls.includes('checkout'),'guarding the tab must not book a sale')
     const location=page.url()
     const home=page.locator('nav [data-role-category="home"]:visible').first()
     await home.waitFor()
     await activate(home)
     assert.equal(page.url(),location,'actual app home navigation cannot close an unresolved physical tender')
     const linkChecks=await page.evaluate(()=>{
      const shell=document.querySelector('[data-app-shell-ready="true"]')
      const run=(href,{target='',ctrlKey=false,download=false}={})=>{
       const a=document.createElement('a')
       a.href=href;a.target=target
       if(download)a.download=''
       shell.append(a)
       let allowed=false
       a.addEventListener('click',event=>{allowed=!event.defaultPrevented;event.preventDefault()},{once:true})
       a.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,button:0,ctrlKey}))
       a.remove()
       return allowed
      }
      return [run('/tasks'),run('#register-fixture-anchor'),run('/incidents'),run('/help'),
       run('/tasks',{target:'_blank'}),run('/tasks',{ctrlKey:true}),run('/tasks',{download:true})]
     })
     assert.deepEqual(linkChecks,[false,true,true,true,true,true,true],'guard only interrupts ordinary navigation, never help or separate tabs')
     assert.equal(await register().locator('[data-staff-tender-pending]').evaluate(el=>document.activeElement===el),true)

    }
    const assertTenderTabReleased=async()=>{
     if(!ordinary)return
     await register().locator('[data-staff-tender-pending]').waitFor({state:'detached'})
     assert.equal(await button(ordinaryName).getAttribute('aria-disabled'),null)
     assert.equal(await page.evaluate(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true}))),true)
     assert.equal(await hasOtherTabTenderAccess(),true,'explicitly resolving tender lets another tab open a new order')
     const linkReleases=await page.evaluate(()=>{
      const a=document.createElement('a')
      a.href='/tasks';document.querySelector('[data-app-shell-ready="true"]').append(a)
      let allowed=false
      a.addEventListener('click',event=>{allowed=!event.defaultPrevented;event.preventDefault()},{once:true})
      a.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,button:0}))
      a.remove()
      return allowed
     })
     assert.equal(linkReleases,true,'ordinary links are immediately usable after exiting tender')
    }
    const alert=()=>register().getByRole('alert')
    const open=location=>page.goto(location,{waitUntil:'domcontentloaded'})
    const activate=target=>mobile?target.tap():target.click()
    const before=await inspect()
    const previousTotals=ordinary?(await privateBackend.shiftSummary(scope)).totals:null
    const language={nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'}[locale]
    const formattedCash=cents=>new Intl.NumberFormat(language,{style:'currency',currency:'EUR'}).format(cents/100)
    const formattedVouchers=halves=>new Intl.NumberFormat(language).format(halves/2)
    async function verifyShiftTotal(receipt){
     const verified=page.locator('[data-staff-shift-total="verified"]')
     await verified.waitFor()
     if(merch||tokens){
      const expectedCash=formattedCash(previousTotals.bookedCashCents+(receipt?.cashCents??0))
      await verified.locator('[data-staff-shift-cash]').filter({hasText:expectedCash}).waitFor()
      assert.equal(await verified.locator('[data-staff-shift-cash]').textContent(),expectedCash)
     }else{
      const expectedVouchers=formattedVouchers(previousTotals.redeemedHalfUnits+(receipt?.redeemedHalfUnits??0))
      await verified.locator('[data-staff-shift-vouchers]').filter({hasText:expectedVouchers}).waitFor()
      assert.equal(await verified.locator('[data-staff-shift-cash]').count(),0,'paper-voucher checkout has no cash total')
     }
     if(merch)assert.equal(await verified.locator('[data-staff-shift-before]').textContent(),
      formattedCash(previousTotals.originalCashSalesCents+(receipt?.originalCents??0)))
     else assert.equal(await verified.locator('[data-staff-shift-vouchers]').textContent(),
      formattedVouchers(tokens?previousTotals.issuedHalfUnits+(receipt?.issuedVouchers??0)*2:
       previousTotals.redeemedHalfUnits+(receipt?.redeemedHalfUnits??0)))
    }
    if(ordinary){
     fixtureEventName=liveMode?syntheticEventName:'Ordinary synthetic event'
     const premature=[]
     const capture=request=>{if(new URL(request.url()).pathname.startsWith(apiPrefix+'/'))premature.push(request.url())}
     page.on('request',capture)
     try{
      await open(pageUrl)
      await page.getByText(fixtureEventName,{exact:true}).first().waitFor()
      // The visible card proves app routing and fixture reads completed.
      // Let React settle before asserting there is no register request.
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
      assert.equal(await register().count(),0)
      assert.deepEqual(premature,[],'ordinary event must not request the trial transport')
     }finally{
      fixtureEventName=activeEventName
      page.off('request',capture)
     }
    }
    if(photoProof){
     failPhoto=!photoProof.beforePhoto&&locale==='nl'&&!mobile
     const failedPhoto=failPhoto?page.waitForResponse(r=>new URL(r.url()).pathname===apiPrefix+'/tile-photo'&&r.status()===503):null
     await open(pageUrl)
     await register().waitFor()
     await activate(button(ordinaryName))
     const tile=register().getByRole('button',{name:new RegExp('^'+photoProof.product+',')})
     await tile.waitFor()
     if(photoProof.beforePhoto){
      assert.equal(await tile.locator('img').count(),0)
      console.log('Reproduced missing saved photo on ordinary signed '+station+' tile')
      return
     }
     if(failedPhoto){
      await tile.scrollIntoViewIfNeeded()
      await failedPhoto
      await tile.locator('img').waitFor({state:'detached'})
      assert.ok(await tile.isEnabled(),'an unavailable picture must not break tile selection')
      assert.ok(!calls.includes('checkout'))
      calls=[]
      await open(pageUrl)
      await register().waitFor()
      await activate(button(ordinaryName))
     }
     const img=tile.locator('img')
     await img.scrollIntoViewIfNeeded()
     await page.waitForFunction(([selector,tileId])=>[...document.querySelectorAll(selector)].some(
      node=>node.src.includes('tileId='+tileId)&&node.complete&&node.naturalWidth===12&&node.naturalHeight===12),
      ['[data-staff-app-register] img',photoProof.tileId])
     const url=new URL(await img.getAttribute('src'),page.url())
     assert.equal(url.pathname,apiPrefix+'/tile-photo')
     assert.deepEqual(Object.fromEntries(url.searchParams),{...scope,tileId:photoProof.tileId})
     assert.equal(calls.filter(x=>x==='photo').length,1)
     await activate(tile)
     assert.equal(await tile.getAttribute('data-selected'),'true')
     assert.ok(!calls.includes('checkout'),'image load and tile selection may not settle anything')
     assert.deepEqual(await inspect(),before)
     console.log('Signed Workplaces photo rendered and tile still works:',station,locale,mobile?'mobile':'desktop')
     continue
    }
    if(appRoot){
     console.log('Staff app signed workplace route:',locale,mobile?'mobile':'desktop')
     await open(pageUrl.replace('&workplace='+scope.workplaceId,'&workplace=ff000000-0000-4000-8000-000000000001'))
     await page.locator('article[id="workplace-'+scope.workplaceId+'"]').waitFor().catch(async error=>{
      console.error('Staff app fixture route state:',new URL(page.url()).pathname,(await page.locator('body').innerText()).slice(0,320))
      throw error
     })
     assert.equal(await page.locator(registerMarker).count(),0)
     assert.equal(await button(checkout).count(),0)
     assert.deepEqual(calls,[],'an unassigned card does not mount or read the rehearsal')
     if(!ordinary){
      await open(pageUrl.replace('&register=rehearsal',''))
      await page.locator('article[id="workplace-'+scope.workplaceId+'"]').waitFor()
      assert.equal(await page.locator(registerMarker).count(),0,'normal signed work list is unchanged')
      assert.deepEqual(calls,[])
     }
    }else{
     await open(pageUrl+'&other=1')
     await page.locator('[data-staff-register-entry="different-workplace"]').waitFor()
     assert.equal(await button(checkout).count(),0)
     assert.deepEqual(calls,['discover'],'viewing a stale workpost never opens an unrelated sale')
    }
    if(ordinary&&(process.env.UPT_DISPOSABLE_STAFF_SHIFT_SUMMARY==='1'||process.env.UPT_DISPOSABLE_STAFF_REDISCOVERY==='combined')){
     assert.ok(endShift,'requires real disposable signed shift transition')
     await page.clock.install()
     await page.addInitScript(()=>{
      let visible=true,online=true
      Object.defineProperty(document,'visibilityState',{get:()=>visible?'visible':'hidden',configurable:true})
      Object.defineProperty(navigator,'onLine',{get:()=>online,configurable:true})
      window.fixtureVisible=value=>{visible=value;document.dispatchEvent(new Event('visibilitychange'))}
      window.fixtureOnline=value=>{online=value;if(value)window.dispatchEvent(new Event('online'))}
     })
     await open(pageUrl)
     await register().waitFor()
     await activate(button(ordinaryName))
     await verifyShiftTotal()
     const tile=tokens?page.getByRole('button',{name:/^(?:€\s*5[.,]00|5[.,]00\s*€),/}):
      page.getByRole('button',{name:merch?/^Shirt,/:/^Cola,/})
     await activate(tile)
     const basket=await tile.getAttribute('aria-label')
     assert.match(basket,/: 1$/)
     const panel=page.locator('[data-staff-shift-total]')
     const summaryReads=()=>summaryReadsCount
     const initialCount=summaryReads()
     const refreshButton=panel.getByRole('button')
     await activate(refreshButton)
     await verifyShiftTotal()
     assert.equal(summaryReads(),initialCount+1,'manual refresh reads the same live shift')
     try{
      await page.evaluate(()=>window.fixtureVisible(false))
      await page.clock.fastForward(61_000)
      assert.equal(summaryReads(),initialCount+1,'hidden tab does not poll')
      await page.evaluate(()=>window.fixtureOnline(false))
      await page.evaluate(()=>window.fixtureVisible(true))
      await page.clock.fastForward(61_000)
      assert.equal(summaryReads(),initialCount+1,'offline tab does not poll')
      await endShift(true)
      await page.evaluate(()=>window.fixtureOnline(true))
      await panel.and(page.locator('[data-staff-shift-total="unavailable"]')).waitFor()
      assert.equal(await panel.locator('[data-staff-shift-cash]').count(),0,'no stale current amount after the shift ends')
      assert.equal(await tile.getAttribute('aria-label'),basket)
      assert.equal(summaryReads(),initialCount+2)
     }finally{await endShift(false)}
     await page.clock.fastForward(31_000)
     await verifyShiftTotal()
     assert.equal(await tile.getAttribute('aria-label'),basket)
     assert.equal(summaryReads(),initialCount+3)
     assert.ok(!calls.includes('checkout'))
     assert.deepEqual(await inspect(),before)
     const last=summaryReads()
     await activate(button(ordinaryName))
     await panel.waitFor({state:'detached'})
     await page.clock.fastForward(61_000)
     assert.equal(summaryReads(),last,'closing the register stops summary polling')
     console.log('Staff '+station+' signed Workplaces: current shift totals refreshed without touching basket or checkout',locale,mobile?'mobile':'desktop')
     if(process.env.UPT_DISPOSABLE_STAFF_SHIFT_SUMMARY==='1')continue
     await page.close()
     page=await createPage()
     calls=[]
    }
    if(ordinary&&['1','combined'].includes(process.env.UPT_DISPOSABLE_STAFF_REDISCOVERY)){
     await page.clock.install()
     await page.addInitScript(()=>{
      let visible=true
      Object.defineProperty(document,'visibilityState',{get:()=>visible?'visible':'hidden',configurable:true})
      window.fixtureVisible=value=>{
       visible=value
       document.dispatchEvent(new Event('visibilitychange'))
      }
     })
     const isDiscovery=r=>new URL(r.url()).pathname===apiPrefix+'/active-register'
     const inactive=page.waitForResponse(isDiscovery)
     discoveryOverride=null
     await open(pageUrl)
     assert.equal(await (await inactive).json(),null)
     await page.waitForLoadState('networkidle')
     assert.equal(await register().count(),0)
     await page.clock.fastForward(31_000)
     await button(ordinaryName).and(register().locator('[aria-expanded="false"]')).waitFor()
     assert.equal(await button(checkout).count(),0)
     assert.deepEqual(calls,['discover','discover'],'a new active shift is discovered without reloading or opening checkout')
     await page.evaluate(()=>window.fixtureVisible(false))
     await page.clock.fastForward(91_000)
     assert.deepEqual(calls,['discover','discover'],'a hidden tab does not poll')
     discoveryOverride=null
     await page.evaluate(()=>window.fixtureVisible(true))
     await register().waitFor({state:'detached'})
     assert.deepEqual(calls,['discover','discover','discover'],'returning to the tab retires a shift that ended while hidden')
     await page.clock.fastForward(31_000)
     await button(ordinaryName).and(register().locator('[aria-expanded="false"]')).waitFor()
     await activate(button(ordinaryName))
     await page.locator('[data-staff-shift-total="verified"]').waitFor()
     await button(ordinaryName).and(register().locator('[aria-expanded="true"]')).waitFor()
     const beforeOpenPoll=calls.length
     await page.clock.fastForward(61_000)
     assert.equal(calls.length,beforeOpenPoll,'background rediscovery must not replace an already open checkout')
     assert.equal(calls.filter(call=>call==='discover').length,5)
     assert.ok(!calls.includes('checkout'))
     assert.deepEqual(await inspect(),before)
     console.log('Staff '+station+' signed Workplaces: active shift refresh, no hidden/open discovery, no checkout',locale,mobile?'mobile':'desktop')
     if(process.env.UPT_DISPOSABLE_STAFF_REDISCOVERY==='1')continue
     await page.close()
     page=await createPage()
     calls=[]
    }
    if(ordinary&&locale==='nl'&&!mobile){
     discoveryOverride=null
     const noShift=page.waitForResponse(r=>new URL(r.url()).pathname===apiPrefix+'/active-register')
     await open(pageUrl)
     assert.equal(await (await noShift).json(),null)
     assert.equal(await register().count(),0,'no active assignment has no clickable cash tab')
     calls=[]
    }
    if(ordinary){
     // The first GET is a previous advertisement; opening and retrying get
     // the ordinary authoritative shift from the disposable database.
     discoveryOverride={...scope,workSessionId:'ff000000-0000-4000-8000-000000000001'}
     await open(pageUrl)
     await register().waitFor()
     await activate(button(ordinaryName))
     await page.locator('[data-staff-register-entry="inactive"]').waitFor()
     assert.equal(await button(checkout).count(),0,'a shift change between showing and opening a tab cannot use it')
     const recoveryLabel={nl:'Opnieuw controleren',en:'Check again',fr:'Vérifier à nouveau',de:'Erneut prüfen'}[locale]
     await activate(button(recoveryLabel))
     await button(ordinaryName).and(register().locator('[aria-expanded="false"]')).waitFor()
     assert.equal(await page.locator('[data-staff-register-entry]').count(),0,'the refreshed tab is closed pending an explicit open')
     assert.deepEqual(calls,['discover','discover','discover'],'switching the advertised shift only reads the signed context')
     malformedDiscovery=true
     await activate(button(ordinaryName))
     await page.locator('[data-staff-register-entry="unavailable"]').waitFor()
     assert.equal(await button(checkout).count(),0,'malformed opening status does not establish a station')
     await activate(button(recoveryLabel))
     await button(ordinaryName).and(register().locator('[aria-expanded="false"]')).waitFor()
     assert.deepEqual(calls,['discover','discover','discover','discover','discover'],'recovery after a malformed reply only reads')
     assert.deepEqual(await inspect(),before)
     calls=[]
    }
    const firstReads=appRoot&&!ordinary?['discover','discover']:['discover','discover','discover']
    failDiscovery=true
    const readsBefore=nextReads.length
    await open(pageUrl)
    if(ordinary){
     const discoveryError=page.locator('[data-staff-app-register-discovery-error]')
     await discoveryError.getByRole('status').waitFor()
     assert.equal(await register().count(),0)
     assert.deepEqual(calls,['discover'],'initial discovery failure exposes no checkout or automatic retry')
     const retryText=(liveMode?{nl:'Kassa opnieuw controleren',en:'Check register again',fr:'Revérifier la caisse',de:'Kasse erneut prüfen'}
      :{nl:'Proefkassa opnieuw controleren',en:'Check test register again',fr:'Revérifier la caisse de test',de:'Testkasse erneut prüfen'})[locale]
     await activate(discoveryError.getByRole('button',{name:retryText,exact:true}))
     await register().waitFor()
     assert.equal(await discoveryError.count(),0)
     assert.deepEqual(calls,['discover','discover'],'only a read is retried in the same context')
     assert.deepEqual(await inspect(),before)
     assert.equal(await button(checkout).count(),0,'register actions stay closed until the tab is opened')
     const notice=page.locator('[data-staff-rehearsal-notice]')
     if(liveMode)assert.equal(await notice.count(),0)
     else {await notice.waitFor()
     assert.match(await notice.textContent(),{nl:/Proefkassa.*geen echt geld/,en:/test register.*real money/,fr:/Caisse de test.*argent réel/,de:/Testkasse.*echtes Geld/}[locale])}
     if(process.env.UPT_DISPOSABLE_STAFF_DISCOVERY_ONLY==='1'){
      console.log('Staff '+station+' signed Workplaces: shift change recovery, manual initial retry, confirmed tab, no checkout',locale,mobile?'mobile':'desktop')
      continue
     }
     failSummary=locale==='nl'&&!mobile
     await activate(button(ordinaryName))
     if(locale==='nl'&&!mobile){
      await page.locator('[data-staff-shift-total="unavailable"]').waitFor()
      assert.equal(await page.locator('[data-staff-shift-cash]').count(),0)
      await activate(button('Shifttotaal opnieuw laden'))
     }
     await verifyShiftTotal()
    }else{
     await page.locator('[data-staff-register-entry="unavailable"]').waitFor().catch(async error=>{
      if(nextSupabase)console.error('Next fixture state:',(await page.locator('body').innerText()).slice(0,1700),nextReads.slice(readsBefore),calls,
       'marker:',await page.locator('[data-staff-app-rehearsal]').count())
      throw error
     })
     if(nextSupabase){
      const requests=nextReads.slice(readsBefore)
      for(const p of ['/rest/v1/rpc/upt_current_session_context','/rest/v1/shifts','/rest/v1/workplaces'])
       assert.ok(requests.includes(p),'Next SSR authenticated read: '+p)
      assert.deepEqual(calls,['discover'],'the fallback must not start a second discovery')
      assert.equal(await page.locator('[data-shell-hydrating] [data-staff-app-rehearsal]').count(),0)
     }
     if(appRoot)await page.locator('[data-app-shell-ready] [data-workplace-context-ready="true"] [data-staff-app-rehearsal]').waitFor()
     assert.equal(await button(checkout).count(),0)
     await activate(button(retry))
    }
    const reopenReads=ordinary?['discover','discover']:['discover']
    const tile=()=>tokens?page.getByRole('button',{name:/^(?:€\s*5[.,]00|5[.,]00\s*€),/}):page.getByRole('button',{name:merch?/^Shirt,/:/^Cola,/})
    const checkoutReads=tokens||merch?['catalogue','catalogue']:['catalogue','catalogue','catalogue']
    async function verifyPaperMismatch(){
     if(!ordinary||!paperMismatch)return
     const reads=calls.length
     try{
      await paperMismatch(true)
      const operation=page.waitForResponse(r=>new URL(r.url()).pathname===apiPrefix+'/catalogue')
      await activate(button(tokens?checkout:voucherCheck[locale]))
      assert.equal((await operation).status(),503,'signed SQL rejects a mismatch before accepting tender')
      await page.locator('[data-staff-'+station+'-tender-status="unavailable"]').waitFor()
      if(tokens)assert.equal(await button(confirm).count(),0)
      else{
       assert.equal(await button(whole).isDisabled(),true)
       assert.equal(await button(half).isDisabled(),true)
       assert.equal(await button(checkout).isDisabled(),true)
      }
      assert.match(await tile().getAttribute('aria-label'),tokens ? /: 2$/ : /: 1$/)
      assert.deepEqual(calls.splice(reads),['catalogue'])
     }finally{await paperMismatch(false)}
     assert.deepEqual(await inspect(),before)
     console.log('Paper ledger pre-tender recovery, no checkout and basket retained:',station,locale,mobile?'mobile':'desktop')
    }
    if(ordinary&&['1','transfer'].includes(process.env.UPT_DISPOSABLE_STAFF_INTERRUPTED_TENDER)){
     await activate(tile())
     if(tokens)await activate(tile())
     await activate(button(tokens?checkout:merch?{nl:'Cash',en:'Cash',fr:'Espèces',de:'Bar'}[locale]:voucherCheck[locale]))
     await register().locator('[data-staff-tender-pending]').waitFor()
     if(process.env.UPT_DISPOSABLE_STAFF_INTERRUPTED_TENDER==='transfer'){
      assert.ok(transfer,'use a real fixture workplace transfer')
      const previousTab=page,oldCalls=calls;calls=[]
      visibleScope=await transfer(true)
      try{
       page=await createPage()
       const newUrl=pageUrl.replace(scope.workplaceId,visibleScope.workplaceId)
       await open(newUrl)
       const newTab=()=>register().locator('button[aria-expanded]')
       await newTab().waitFor()
       const previous=()=>page.locator('[data-staff-previous-tender]')
       const recovery=()=>previous().locator('[data-staff-interrupted-tender]')
       await recovery().waitFor()
       assert.equal(await newTab().getAttribute('aria-disabled'),'true','do not accept new tender while the old receipt-free cash step is unresolved')
       assert.equal(await recovery().getByRole('button').isDisabled(),true)
       await activate(recovery().getByRole('checkbox'))
       await activate(recovery().getByRole('button'))
       await recovery().getByRole('status').waitFor()
       assert.equal(await newTab().getAttribute('aria-disabled'),'true','cannot clear the other live tab')
       await previousTab.close({runBeforeUnload:false})
       await page.close({runBeforeUnload:false})
       page=await createPage()
       await open(newUrl)
       await recovery().waitFor()
       assert.equal(await recovery().getByRole('checkbox').isChecked(),false)
       await activate(recovery().getByRole('checkbox'))
       await activate(recovery().getByRole('button'))
       await previous().waitFor({state:'detached'})
       assert.equal(await newTab().getAttribute('aria-disabled'),null)
       assert.equal(await newTab().getAttribute('aria-expanded'),'false')
       assert.ok(calls.every(call=>call==='discover'),'no opening, booking or mutation before a new deliberate choice')
       assert.deepEqual(await inspect(),before)
       const [openedCatalogue]=await Promise.all([
        page.waitForResponse(r=>new URL(r.url()).pathname===apiPrefix+'/catalogue'),
        activate(newTab()),
       ])
       assert.equal(openedCatalogue.status(),200)
       assert.equal(new URL(openedCatalogue.url()).searchParams.get('workplaceId'),visibleScope.workplaceId)
       await register().locator('[data-staff-shift-total="verified"]').waitFor()
       assert.ok(!calls.includes('checkout')&&!calls.includes('receipt'))
       assert.deepEqual(await inspect(),before)
       console.log('Staff '+station+' prior physical tender: recovered after signed desk transfer, no booking or refund',locale,mobile?'mobile':'desktop')
      }finally{await transfer(false);visibleScope=scope;calls=oldCalls}
      continue
     }
     const oldTab=page
     page=await createPage()
     await open(pageUrl)
     await activate(button(ordinaryName))
     const guarded=()=>page.locator('[data-staff-interrupted-tender]')
     await guarded().waitFor()
     assert.equal(await tile().count(),0,'no new basket while the previous physical step is unresolved')
     assert.equal(await button(checkout).count(),0)
     const release=()=>guarded().getByRole('button')
     assert.equal(await release().isDisabled(),true)
     await activate(guarded().getByRole('checkbox'))
     await activate(release())
     await guarded().getByRole('status').waitFor()
     assert.equal(await tile().count(),0,'another tab cannot clear a lock still held by the original tab')
     await oldTab.close({runBeforeUnload:false})
     await page.close({runBeforeUnload:false})
     page=await createPage()
     await open(pageUrl)
     await activate(button(ordinaryName))
     await guarded().waitFor()
     assert.equal(await release().isDisabled(),true)
     assert.equal(await guarded().getByRole('checkbox').isChecked(),false)
     const marker=await page.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith('upt-register-tender-v1:')))
     assert.equal(marker.length,1)
     assert.equal(marker[0][1],'1','no basket, amount or customer details are persisted')
     await activate(guarded().getByRole('checkbox'))
     await activate(release())
     await tile().waitFor()
     assert.equal(await guarded().count(),0)
     assert.ok(!calls.includes('checkout')&&!calls.includes('receipt'))
     assert.deepEqual(await inspect(),before)
     console.log('Staff '+station+' interrupted physical step: active tab denied, explicit return after forced close, no sale or refund',locale,mobile?'mobile':'desktop')
     continue
    }
    if(tokens){
     await activate(tile())
     assert.equal(await button(checkout).isDisabled(),true,'five euros is below minimum')
     await activate(tile())
     const preview=page.locator('[data-staff-token-preview-handout]')
     assert.match(await preview.textContent(),/^1 /)
     await verifyPaperMismatch()
     if(ordinary&&endShift){
      const reads=calls.length
      try{
       await endShift(true)
       await activate(button(checkout))
       await Promise.race([
        page.locator('[data-staff-token-tender-status="unavailable"]').waitFor(),
        button(confirm).waitFor().then(()=>assert.fail('an ended shift was asked to accept cash')),
       ])
       assert.equal(await button(confirm).count(),0)
       assert.match(await preview.textContent(),/^1 /,'a failed read retains the basket')
       assert.deepEqual(calls.splice(reads),['catalogue'],'no checkout write when the shift has stopped')
       assert.deepEqual(await inspect(),before)
      }finally{await endShift(false)}
     }
     await activate(button(checkout));await button(confirm).waitFor()
     await verifyTenderCannotCollapse()
     const beforeCashReturn=calls.slice()
     const basketBeforeReturn=await preview.textContent()
     assert.equal(await button(back).count(),0,'Tokens must not offer an unconditional Back while cash may be in hand')
     const giveBack=button(cashReturned[locale])
     const guidance=await giveBack.getAttribute('aria-describedby')
     assert.ok(guidance&&await page.locator('[id="'+guidance+'"]').isVisible(),'the cashier can see when physical return is required')
     await activate(giveBack)
     await assertTenderTabReleased()
     assert.equal(await button(confirm).count(),0,'another tender confirmation requires a fresh catalogue check')
     assert.equal(await preview.textContent(),basketBeforeReturn,'ending tender retains the same order')
     assert.deepEqual(calls,beforeCashReturn,'acknowledging physical return does not write or refund')
     assert.deepEqual(await inspect(),before)
     await activate(button(checkout))
     await button(confirm).waitFor()
     assert.deepEqual(calls,[...firstReads,'catalogue',...checkoutReads],'opening or cancelling confirmation only reads')
     await activate(button(confirm))
    }else if(merch){
     await activate(tile())
     assert.equal(await button(checkout).isDisabled(),true,'no cash tender selected')
     assert.equal(await button('PayPal-QR').count(),0,'no unsupported provider option')
     const selectCash=()=>button({nl:'Cash',en:'Cash',fr:'Espèces',de:'Bar'}[locale])
     if(ordinary&&endShift){
      const reads=calls.length
      try{
       await endShift(true)
       await activate(selectCash())
       await Promise.race([
        page.locator('[data-staff-merch-tender-status="unavailable"]').waitFor(),
        page.locator('[data-merch-rounded]').waitFor().then(()=>assert.fail('an ended Merch shift was asked to accept cash')),
       ])
       assert.match(await tile().getAttribute('aria-label'),/: 1$/)
       assert.equal(await button(checkout).isDisabled(),true)
       assert.deepEqual(calls.splice(reads),['catalogue'])
       assert.deepEqual(await inspect(),before)
      }finally{await endShift(false)}
     }
     await activate(selectCash())
     await page.locator('[data-merch-rounded]').waitFor()
     await verifyTenderCannotCollapse()
     const beforeReset=calls.slice()
     const returnedLabel=cashReturned[locale]
     assert.equal(await tile().isDisabled(),true,'a verified cash amount must not be erased by editing a product')
     assert.equal(await selectCash().isDisabled(),true,'cash must not be reselected while a verified amount is open')
     const cancelLabel={nl:'Afbreken',en:'Cancel',fr:'Annuler',de:'Abbrechen'}[locale]
     assert.equal(await button(cancelLabel).isDisabled(),true,'cancel cannot clear a verified cash amount')
     await tile().dispatchEvent('click')
     assert.match(await tile().getAttribute('aria-label'),/: 1$/)
     assert.equal(await button(checkout).isEnabled(),true)
     assert.match(await page.locator('[data-merch-rounded]').textContent(),/12[.,]40/)
     await activate(button(returnedLabel))
     await assertTenderTabReleased()
     assert.equal(await button(checkout).isDisabled(),true,'returned cash requires a fresh check before recording')
     assert.match(await tile().getAttribute('aria-label'),/: 1$/,'returning cash preserves the basket')
     assert.deepEqual(calls,beforeReset,'returning cash is not an API refund, mutation or recheck')
     await activate(tile())
     await tile().press('-')
     await activate(selectCash())
     await page.locator('[data-merch-rounded]').waitFor()
     assert.match(await page.locator('[data-merch-unrounded]').textContent(),/12[.,]38/)
     assert.match(await page.locator('[data-merch-rounded]').textContent(),/12[.,]40/)
     assert.deepEqual(calls,[...firstReads,'catalogue',...checkoutReads],'choosing cash only checks the order')
     await activate(button(checkout))
    }else{
     await activate(tile())
     if(ecoCup){
      await activate(tile());await activate(tile())
      for(let n=0;n<3;n++)await activate(button(cupLabels[locale]))
      assert.equal(await button(cupLabels[locale]).isDisabled(),true)
      const marked=page.locator('[data-signed-cups]')
      assert.equal(await marked.textContent(),'3')
      await tile().press('-');await tile().press('-')
      assert.equal(await marked.textContent(),'1','removing drinks recaps previously marked cups')
      assert.ok(await page.locator('[data-bar-cup-deposit]').textContent())
      assert.equal(await page.locator('[data-bar-cup-deposit]').textContent(),await page.locator('[data-bar-cup-deduction]').textContent())
     }
     await verifyPaperMismatch()
     if(ordinary&&endShift){
      const reads=calls.length
      try{
       await endShift(true)
       assert.equal(await button(half).isDisabled(),true,'an ended Drank shift must not invite receipt of half vouchers')
       await activate(button(voucherCheck[locale]))
       await page.locator('[data-staff-bar-tender-status="unavailable"]').waitFor()
       assert.equal(await button(whole).isDisabled(),true)
       assert.match(await tile().getAttribute('aria-label'),/: 1$/)
       assert.deepEqual(calls.splice(reads),['catalogue'])
       assert.deepEqual(await inspect(),before)
      }finally{await endShift(false)}
     }
     const enabledHalf=()=>button(half).and(page.locator('button:not([disabled])'))
     await activate(button(voucherCheck[locale]));await enabledHalf().waitFor()
     await tile().and(page.locator('button[disabled]')).waitFor({timeout:3000}).catch(()=>{
      throw Error('after verification the first paper voucher may already be in hand, even before a count')
     })
     const beforeFirstCount=calls.slice()
     await verifyTenderCannotCollapse()
     assert.ok(!calls.includes('checkout'))
     await activate(button(voucherReset[locale]))
     await assertTenderTabReleased()
     assert.equal(await button(half).isDisabled(),true,'explicitly ending the physical exchange requires a fresh read')
     assert.deepEqual(calls,beforeFirstCount,'cancel before count neither reads nor books')
     assert.match(await tile().getAttribute('aria-label'),/: 1$/)
     await activate(tile())
     await tile().press('-')
     await activate(button(voucherCheck[locale]));await enabledHalf().waitFor()
     await activate(button(half))
     assert.equal(await tile().isDisabled(),true,'do not silently discard counted vouchers on product edit')
     await verifyTenderCannotCollapse()
     await activate(button(voucherReset[locale]))
     await assertTenderTabReleased()
     assert.equal(await tile().isDisabled(),false,'the order can be edited after a deliberate return and reset')
     assert.equal(await button(half).isDisabled(),true,'return and reset requires a fresh read')
     await activate(button(voucherCheck[locale]));await enabledHalf().waitFor()
     await activate(button(half));await activate(button(half));await activate(button(whole))
     await activate(button(checkout))
    }
    await alert().waitFor()
    await assertTenderTabReleased()
    assert.equal(await button(checkout).count(),0,'unknown outcome has no repeat checkout')
    assert.deepEqual(calls,[...firstReads,'catalogue',...checkoutReads,'checkout'])
    if(tokens){
     assert.deepEqual(lastIntent.tiles,[{amountCents:500,quantity:2}])
     assert.equal(lastIntent.tariffRevision,1);assert.equal(lastIntent.receivedCents,1000)
    }else if(merch){
     assert.equal(lastIntent.receivedCents,1240)
     assert.equal(lastIntent.tiles.length,1);assert.equal(lastIntent.tiles[0].quantity,1);assert.equal(lastIntent.tiles[0].unitCents,1238)
    }else{
     assert.equal(lastIntent.receivedHalfPieces,2)
     assert.equal(lastIntent.tiles[0].unitVouchers,2)
     if(ecoCup)assert.deepEqual(lastIntent.ecoCup,{revision:1,returned:1})
    }
    const after=tokens?{receipts:before.receipts+1,issued:before.issued+5,movements:before.movements}:
     {receipts:before.receipts+1,movements:before.movements+1,stock:before.stock-1}
    assert.deepEqual(await inspect(),after)
    const committed=await lookup(scope.workSessionId,lastIntent.requestId)
    if(ordinary)await verifyShiftTotal(committed)
    if(ordinary&&restartShift&&process.env.UPT_DISPOSABLE_STAFF_RESTART==='1'){
     const oldCalls=calls;calls=[]
     const key=await page.evaluate(prefix=>Object.keys(localStorage).find(key=>key.startsWith(prefix)),
      'upt-register-intent-v1:'+actorId+':')
     const raw=await page.evaluate(key=>localStorage.getItem(key),key)
     assert.ok(raw)
     visibleScope=await restartShift(true)
     assert.equal(visibleScope.workplaceId,scope.workplaceId)
     assert.notEqual(visibleScope.workSessionId,scope.workSessionId)
     try{
      badReceiptReads=1
      await open(pageUrl)
      await activate(button(ordinaryName))
      await alert().waitFor()
      assert.equal(await button(checkout).count(),0)
      const [closeLabel,finalize]=closingLabels[locale]
      await activate(register().getByText(closeLabel,{exact:true}))
      const previousShift=page.locator('[data-staff-previous-shift]')
      await previousShift.waitFor()
      assert.equal(await button(finalize).isDisabled(),true,'no closure without explicit physical tender confirmation')
      assert.match(await previousShift.textContent(),{nl:/vorige shift/,en:/previous shift/,fr:/service précédent/,de:/vorherigen Schicht/}[locale])
      await activate(button(retry))
      await register().getByText(recorded,{exact:true}).waitFor()
      assert.equal(await page.locator('[data-staff-'+station+'-receipt]').textContent(),committed.receiptId)
      if(merch||tokens)assert.equal(await page.locator('[data-staff-shift-cash]').textContent(),formattedCash(0),'the recovered receipt belongs to the old shift')
      else{
       assert.equal(await page.locator('[data-staff-shift-vouchers]').textContent(),formattedVouchers(0),'the recovered receipt belongs to the old shift')
       assert.equal(await page.locator('[data-staff-shift-cash]').count(),0)
      }
      await activate(button(next))
      await tile().waitFor()
      assert.deepEqual(calls,['discover','discover','receipt','receipt','receipt','catalogue'])
      assert.deepEqual(await inspect(),after,'opening a new shift and finding the old receipt cannot book anything')
      const lost=JSON.parse(raw)
      lost.reference.requestId=await page.evaluate(()=>crypto.randomUUID())
      lost.receiptId=null
      await page.evaluate(({key,lost})=>localStorage.setItem(key,JSON.stringify(lost)),{key,lost})
      calls=[]
      await open(pageUrl)
      await activate(button(ordinaryName))
      await alert().waitFor()
      await activate(register().getByText(closeLabel,{exact:true}))
      assert.equal(await button(finalize).isDisabled(),true)
      await activate(register().getByRole('checkbox'))
      await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===apiPrefix+'/close-unbooked'),activate(button(finalize))])
      await button(retry).and(page.locator('button:not([disabled])')).waitFor()
      assert.equal(await page.locator('[data-staff-attempt="closed"]').count(),0,'lost closure reply does not clear the pending checkout')
      await activate(button(retry))
      await page.locator('[data-staff-attempt="closed"]').waitFor()
      await activate(button(next))
      await tile().waitFor()
      assert.deepEqual(calls,['discover','discover','receipt','close','receipt','receipt','catalogue'])
      assert.deepEqual(await inspect(),after,'old shift closure does not alter sales, cash, vouchers or stock')
      console.log('Same desk, new signed PostgreSQL shift: exact receipt or manual closure after lost reply; no rebooking',station,locale,mobile?'mobile':'desktop')
     }finally{
      await page.evaluate(({key,raw})=>localStorage.setItem(key,raw),{key,raw})
      visibleScope=await restartShift(false)
      calls=oldCalls
      badReceiptReads=1
     }
    }
    if(ordinary&&endShift){
     const oldCalls=calls;calls=[]
     const key=await page.evaluate(prefix=>Object.keys(localStorage).find(key=>key.startsWith(prefix)),
      'upt-register-intent-v1:'+actorId+':')
     assert.ok(key)
     const raw=await page.evaluate(key=>localStorage.getItem(key),key)
     await endShift(true)
     try{
      badReceiptReads=0
      await Promise.all([page.waitForResponse(response=>new URL(response.url()).pathname===apiPrefix+'/active-register'),open(pageUrl)])
      await page.waitForFunction(()=>document.querySelector('[data-workplace-context-ready="true"]'))
      const marker=page.locator('[data-staff-earlier-register]')
      if(process.env.UPT_DISPOSABLE_STAFF_ENDED_RECEIPT==='before'){
       assert.equal(await marker.count(),0,'baseline loses the receipt control after SQL confirms shift ended')
       assert.equal(await register().count(),0)
       assert.deepEqual(calls,['discover'])
       console.log('Baseline confirmed: receipt recovery disappeared after shift ended.')
      }else{
       await marker.locator('summary').waitFor()
       assert.equal(await register().count(),0,'no cashier reopens after shift ends')
       assert.deepEqual(calls,['discover'],'no receipt lookup until the employee asks')
       await activate(marker.locator('summary'))
       const previousButton=marker.getByRole('button')
       assert.equal(await previousButton.count(),1)
       await activate(previousButton)
       const confirmed=marker.locator('[data-staff-earlier-result="confirmed"]')
       await confirmed.waitFor()
       assert.equal(await confirmed.locator('output').first().textContent(),committed.receiptId)
       assert.deepEqual(calls,['discover','receipt'],'only lookup, never checkout/close/catalogue')
       assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),raw)
       assert.deepEqual(await inspect(),after,'the receipt read cannot change money, vouchers or stock')
       denyDiscovery=true
       const [denied]=await Promise.all([page.waitForResponse(response=>new URL(response.url()).pathname===apiPrefix+'/active-register'),open(pageUrl)])
       assert.equal(denied.status(),401)
       assert.equal(await marker.count(),0,'no earlier receipts on an unauthorized register host')
       assert.equal(await register().count(),0)
       assert.deepEqual(calls,['discover','receipt'],'access denial does not run a read or a write')
       console.log('Signed Workplaces: ended shift, only original receipt recovered:',station,locale,mobile?'mobile':'desktop')
      }
     }finally{
      denyDiscovery=false
      await endShift(false)
      calls=oldCalls
      badReceiptReads=1
     }
    }
    if(ordinary&&transfer){
     const oldCalls=calls;calls=[]
     const prefix='upt-register-intent-v1:'+actorId+':'
     const pinned=await page.evaluate(prefix=>Object.keys(localStorage).filter(key=>key.startsWith(prefix)).map(key=>[key,localStorage.getItem(key)]),prefix)
     assert.equal(pinned.length,1)
     const [pinKey,rawPin]=pinned[0]
     const extraKeys=await page.evaluate(({pinKey,rawPin,actorId})=>{
      const foreignActor=pinKey.replace(actorId,'ff000000-0000-4000-8000-000000000001')
      const corruptKey=pinKey.replace(/:[^:]+$/,':ff000000-0000-4000-8000-000000000002')
      const foreignPin=JSON.parse(rawPin)
      const foreignEvent='ff000000-0000-4000-8000-000000000003'
      const foreignKey=pinKey.replace(foreignPin.reference.eventId,foreignEvent)
      foreignPin.reference.eventId=foreignEvent
      localStorage.setItem(foreignActor,rawPin)
      localStorage.setItem(corruptKey,rawPin)
      localStorage.setItem(foreignKey,JSON.stringify(foreignPin))
      return [foreignActor,corruptKey,foreignKey]
     },{pinKey,rawPin,actorId})
     visibleScope=await transfer(true)
     try{
      badReceiptReads=1
      await open(pageUrl.replace(scope.workplaceId,visibleScope.workplaceId))
      const marker=page.locator('[data-staff-earlier-register]')
      await marker.locator('summary').waitFor()
      const previousLabel={nl:'Bonnetje van je vorige kassa',en:'Receipt from your previous register',
       fr:'Reçu de votre caisse précédente',de:'Beleg deiner vorherigen Kasse'}[locale]
      assert.equal(await marker.locator('summary').textContent(),previousLabel)
      assert.equal(await register().getAttribute('data-staff-app-register'),visibleScope.station)
      assert.equal(await register().locator('button[aria-expanded]').getAttribute('aria-expanded'),'false')
      assert.equal(await page.locator('article[id="workplace-'+scope.workplaceId+'"]').count(),0)
      assert.deepEqual(calls,['discover'],'old receipt is not read without explicit action')
      await activate(marker.locator('summary'))
      const previousButton=marker.getByRole('button')
      assert.equal(await previousButton.count(),1,'foreign actor/event and wrong desk key stay hidden')
      await activate(previousButton)
      await marker.locator('[data-staff-earlier-result="unverified"]').waitFor()
      assert.equal(await marker.locator('output').count(),0)
      await activate(previousButton)
      await marker.locator('[data-staff-earlier-result="confirmed"]').waitFor()
      const recovered=marker.locator('[data-staff-earlier-result="confirmed"]')
      assert.equal(await recovered.locator('output').first().textContent(),committed.receiptId)
      if(!tokens&&!merch){
       assert.equal(await recovered.locator('[data-staff-bar-half-pieces]').textContent({timeout:1500}),String(committed.receivedHalfPieces))
       assert.match(await recovered.locator('[data-staff-bar-total]').textContent(),/^2 /u)
       if(ecoCup){
        const cups=recovered.locator('[data-staff-bar-eco] dd')
        assert.match(await cups.nth(0).textContent(),/^1 /u)
        assert.match(await cups.nth(1).textContent(),/^1 · 1 /u)
       }
      }
      if(merch){
       assert.match(await recovered.locator('[data-staff-merch-gross]').textContent({timeout:1500}),/12[.,]38/u)
       assert.match(await recovered.locator('[data-staff-merch-cash]').textContent(),/12[.,]40/u)
      }
      assert.deepEqual(calls,['discover','receipt','receipt'],'no checkout, catalogue, or mutation on either desk')
      assert.equal(await page.evaluate(key=>localStorage.getItem(key),pinKey),rawPin)
      assert.deepEqual(await inspect(),after,'old receipt recovery is a database and stock no-op')
      console.log('Staff '+station+' earlier receipt: actual desk transfer, old signed receipt recovered once without booking',locale,mobile?'mobile':'desktop')
     }finally{
      await page.evaluate(keys=>keys.forEach(key=>localStorage.removeItem(key)),extraKeys)
      await transfer(false)
      visibleScope=scope
      calls=oldCalls
      badReceiptReads=1
     }
    }
    await page.close()
    page=await createPage()
    await open(pageUrl)
    if(ordinary)await activate(button(ordinaryName))
    await alert().waitFor().catch(async error=>{
     if(nextSupabase)console.error('Next missing receipt alert:',calls,(await page.locator('body').innerText()).slice(0,2000))
     throw error
    })
    assert.equal(await button(checkout).count(),0,'malformed receipt details cannot unlock checkout')
    const output=page.locator(tokens?'[data-staff-token-handout]':merch?'[data-staff-merch-cash]':'[data-staff-bar-total]')
    assert.equal(await output.count(),0)
    await activate(button(retry)).catch(async error=>{
     if(nextSupabase)console.error('Next receipt controls:',new URL(page.url()).pathname,
      'locale:',await page.locator('html').getAttribute('lang'),'calls:',calls,
      'texts:',await register().getByRole('button').allTextContents(),'alerts:',await alert().allTextContents())
     throw error
    })
    await register().getByText(recorded,{exact:true}).waitFor()
    assert.equal(await page.locator('[data-staff-'+station+'-receipt]').textContent(),committed.receiptId)
    if(tokens){
     assert.match(await output.textContent(),/^1 /)
     assert.match(await page.locator('[data-staff-token-cash]').textContent(),/10[.,]00/)
    }else if(merch){
     assert.deepEqual(await page.locator('[data-staff-merch-lines] li').allTextContents(),['1× Shirt'])
     assert.match(await page.locator('[data-staff-merch-gross]').textContent(),/12[.,]38/)
     assert.match(await output.textContent(),/12[.,]40/)
    }else{
     assert.deepEqual(await page.locator('[data-staff-bar-lines] li').allTextContents(),['1× Cola'])
     assert.match(await output.textContent(),/^2 /)
     assert.equal((await page.locator('[data-staff-bar-half-pieces]').textContent()).trim(),'2')
     if(ecoCup){
      assert.deepEqual([committed.cupEligible,committed.cupReturned,committed.cupUnitHalfUnits,committed.cashCents],[1,1,1,0])
      assert.match(await page.locator('[data-staff-bar-eco]').textContent(),/1/)
     }
    }
    if(ordinary)await verifyShiftTotal(committed)
    assert.deepEqual(calls,[...firstReads,'catalogue',...checkoutReads,'checkout',...reopenReads,'receipt','receipt'],'reopen reads the committed receipt without a sale')
    if(tokens||merch){
     badReceiptReads=1
     await activate(button(next))
     await alert().waitFor()
     assert.equal(await button(checkout).count(),0,'invalid receipt at Next still preserves the exact pending reference')
     await activate(button(retry))
     await page.getByText(recorded,{exact:true}).waitFor()
    }
    await activate(button(next))
    await tile().waitFor()
    assert.deepEqual(calls,[...firstReads,'catalogue',...checkoutReads,'checkout',...reopenReads,'receipt','receipt',...(tokens||merch?['receipt','receipt']:[]),'receipt','catalogue'])
    assert.deepEqual(await inspect(),after)
    if(closeUnbooked){
     calls=[];skipBooking=true
     await activate(tile());await activate(tile())
     await activate(button(checkout));await activate(button(confirm))
     await alert().waitFor()
     await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===apiPrefix+'/receipt'),activate(button(retry))])
     await button(retry).and(page.locator('button:not([disabled])')).waitFor()
     assert.equal(await button(checkout).count(),0,'an absent receipt alone cannot release checkout')
     const [action,finalize]=closingLabels[locale]
     await activate(page.getByText(action,{exact:true}))
     assert.equal(await button(finalize).isDisabled(),true)
     await activate(page.getByRole('checkbox'))
     await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===apiPrefix+'/close-unbooked'),activate(button(finalize))])
     await button(retry).and(page.locator('button:not([disabled])')).waitFor()
     assert.deepEqual(calls,['catalogue','checkout','receipt','close'])
     assert.equal(await page.locator('[data-staff-attempt="closed"]').count(),0,'lost close reply is not proof')
     await page.reload({waitUntil:'domcontentloaded'})
     if(ordinary)await activate(button(ordinaryName))
     await page.locator('[data-staff-attempt="closed"]').waitFor()
     assert.equal(await page.locator('[data-staff-token-receipt]').count(),0)
     await activate(button(next));await tile().waitFor()
     await assert.rejects(book(lastIntent),{code:'22023',message:'own_register_attempt_closed_unbooked'})
     assert.deepEqual(calls,['catalogue','checkout','receipt','close',...reopenReads,'receipt','receipt','catalogue'])
     assert.deepEqual(await inspect(),after,'closing never issues vouchers or changes stock')
     console.log('Staff Tokens browser: explicit physical check, no booking, lost close response recovered safely',locale,mobile?'mobile':'desktop')
    }
    if(tokens){
     const reads=calls.length
     await activate(tile());await activate(tile())
     tariffChanged=true
     await activate(button(checkout))
     await page.locator('[data-staff-token-tender-status="changed"]').waitFor()
     await page.locator('[data-staff-token-preview]').filter({hasText:/0[.,]00/}).waitFor()
     assert.equal(await button(confirm).count(),0)
     assert.equal(await button(checkout).isDisabled(),true,'changed tariffs reset the basket before any collection')
     assert.deepEqual(calls.slice(reads),['catalogue'],'the synthetic changed tariff does not create an intent')
     assert.deepEqual(await inspect(),after)
    }
    if(merch){
     const reads=calls.length
     await activate(tile())
     merchChange=mobile?'stock':'price'
     await activate(button({nl:'Cash',en:'Cash',fr:'Espèces',de:'Bar'}[locale]))
     await page.locator('[data-staff-merch-tender-status="changed"]').waitFor()
     if(mobile)assert.equal(await tile().isDisabled(),true,'depleted stock is no longer selectable')
     else assert.match(await tile().getAttribute('aria-label'),/12[.,]39/)
     assert.match(await tile().getAttribute('aria-label'),/: 0$/)
     assert.equal(await button(checkout).isDisabled(),true,'changed price or insufficient stock must stop collection')
     assert.deepEqual(calls.slice(reads),['catalogue'])
     assert.deepEqual(await inspect(),after)
    }
    if(!tokens&&!merch){
     const reads=calls.length
     await activate(tile())
     barChange=mobile&&!ecoCup?'half':'eco'
     await activate(button(voucherCheck[locale]))
     await page.locator('[data-staff-bar-tender-status="changed"]').waitFor()
     assert.equal(await button(checkout).isDisabled(),true)
     assert.match(await tile().getAttribute('aria-label'),/: 0$/)
     assert.deepEqual(calls.slice(reads),['catalogue'],'changed voucher conditions never receive or book')
     assert.deepEqual(await inspect(),after)
    }
    await context.close()
    await resetCase(committed)
    assert.deepEqual(await inspect(),before,'remove only this exact synthetic order after committed receipt proof')
    console.log('Staff '+(tokens?'Tokens':merch?'Merch':'Bar')+(ordinary?' normal /workplaces app':appRoot?' real /workplaces app':'')+' browser + disposable SQL: signed discovery, no cross-workplace fallback, one checkout after a lost reply',locale,mobile?'mobile':'desktop')
   }finally{await context?.close()}
  }
  if(packedBrowser){
   assert.ok(packagedDocuments>0&&packagedAssets>0&&['discover','catalogue','checkout','receipt'].every(op=>packagedOperations.has(op)),'same Workerd instance must serve SPA HTML, assets and signed cashier operations')
   assert.deepEqual(violations,[])
   console.log('INTEGRATED_DISPOSABLE_REGISTER_BROWSER '+scope.station+' signed browser → packaged assets, Workerd and disposable SQL')
  }
 }finally{await browser?.close();await packedRuntime?.close();nextSupabase?.closeAllConnections();if(nextSupabase?.listening)await new Promise(resolve=>nextSupabase.close(resolve));await new Promise(resolve=>server.close(resolve))}
}
