import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

let origin
const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const matrices={
 "WEEZTIX_123456": [
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00001111111011100011111110000",
  "00001000001010110010000010000",
  "00001011101001011010111010000",
  "00001011101011010010111010000",
  "00001011101001110010111010000",
  "00001000001000100010000010000",
  "00001111111010101011111110000",
  "00000000000011111000000000000",
  "00001011011101110010010110000",
  "00001101100010010110011000000",
  "00000101101101110101000110000",
  "00000011110100110100110010000",
  "00001111001010111111101100000",
  "00000000000011001011000110000",
  "00001111111010100001110000000",
  "00001000001010101000011010000",
  "00001011101001100100100100000",
  "00001011101010111100101100000",
  "00001011101011101010000000000",
  "00001000001001101010000010000",
  "00001111111010000011110000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000"
 ]
}

const eventId='635fed14-00f9-4add-ae55-000000000001',postId='635fed14-00f9-4add-ae55-000000000002',shiftId='635fed14-00f9-4add-ae55-000000000003'
const event={id:eventId,name:'Fictief evenement',start_at:new Date(Date.now()-3600000).toISOString(),end_at:new Date(Date.now()+3600000).toISOString()}
const work={id:postId,name:'Inkom',event_id:eventId,sort_order:1,is_active:true,minimum_staff:0,target_staff:1,maximum_staff:3,
 default_shift_start:event.start_at,default_shift_end:event.end_at}
const shift={id:shiftId,event_id:eventId,workplace_id:postId,user_id:actorId,role_name:'Fixture shift',shift_kind:'event',status:'scheduled',
 response_status:'accepted',scheduled_start:event.start_at,scheduled_end:event.end_at}
const copy={
 nl:['Camera starten','Camera stoppen','TICKET GOEDGEKEURD · TOEGANG','TICKET GEWEIGERD · Niet opnieuw toelaten zonder controle.','Barcode handmatig invoeren','Controleer ticket'],
 fr:['Démarrer la caméra','Arrêter la caméra','BILLET ACCEPTÉ · ENTRÉE','BILLET REFUSÉ · Vérification nécessaire.','Saisir le code manuellement','Vérifier le billet'],
 en:['Start camera','Stop camera','TICKET ACCEPTED · ADMIT','TICKET REJECTED · Do not admit without review.','Enter ticket barcode','Verify ticket'],
 de:['Kamera starten','Kamera stoppen','TICKET GÜLTIG · EINLASS','TICKET ABGELEHNT · Nicht ohne Prüfung einlassen.','Ticketcode eingeben','Ticket prüfen'],
}
const frameErrors={
 nl:'De camera geeft geen beeld meer. Start de camera opnieuw of voer de ticketcode handmatig in.',
 fr:'La caméra ne fournit plus d’image. Redémarrez-la ou saisissez le code manuellement.',
 en:'The camera is no longer providing images. Restart it or enter the ticket code manually.',
 de:'Die Kamera liefert kein Bild mehr. Starte sie neu oder gib den Ticketcode manuell ein.',
}
const tracked=['components/crew/weeztix-scanner-panel.tsx']
const evidence=builtBrowserChunkEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'entrance-camera-draft-routed',tracked})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[open,close,approved,rejected,manual,verify]] of Object.entries(copy)){
  await Promise.all([false,true].map(async mobile=>{
   for(const role of ['staff','responsible_lead']){
    const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
    try{
     await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
     await ctx.routeWebSocket('**/*',ws=>ws.close())
     const first='WEEZTIX_123456',draft='MANUAL_PENDING',posted=[],unexpected=[]
     await ctx.route('**/*',async r=>{
      const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
      if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/weeztix/scan'){
       posted.push(r.request().postDataJSON())
       return r.fulfill(posted.at(-1).barcode===first?{status:200,json:{ok:true,code:'admitted'}}:{status:409,json:{ok:false,code:'provider_rejected'}})
      }
      if(loc.origin===origin&&method==='GET'&&!loc.pathname.startsWith('/api'))return r.continue()
      if(loc.origin!==database||!['GET','HEAD','OPTIONS'].includes(method)&&!loc.pathname.includes('/rpc/')){
       unexpected.push([loc.origin,loc.pathname,method]);return r.fulfill({status:404,json:{}})
      }
      const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
      if(method==='OPTIONS')return r.fulfill({status:204,headers})
      const context={...profile,role,effective_role:role}
      let json=key==='upt_current_session_context'?[context]:loc.pathname==='/auth/v1/user'?actor:
       key==='upt_is_admin'?false:key==='upt_my_portal_assignments'?[{portal:'events',role:'event_staff',approved:true,revoked_at:null}]:
       key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
       key==='events'?[event]:key==='workplaces'?[work]:key==='shifts'?[shift]:
       key==='responsible_assignments'&&role==='responsible_lead'?[{event_id:eventId,workplace_id:postId,user_id:actorId}]:
       key==='upt_responsible_event_members'?[{id:actorId,full_name:profile.full_name}]:[]
      if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
      return r.fulfill({status:200,json,headers})
     })
     await ctx.addInitScript(matrix=>{
      const descriptor=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'readyState')
      Object.defineProperty(HTMLMediaElement.prototype,'readyState',{configurable:true,get(){
       return window.qaNoFrames&&this instanceof HTMLVideoElement?1:descriptor.get.call(this)
      }})
      const time=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime')
      const quality=HTMLVideoElement.prototype.getVideoPlaybackQuality
      Object.defineProperty(HTMLMediaElement.prototype,'currentTime',{...time,get(){
       return window.qaFrozenPicture&&this instanceof HTMLVideoElement?window.qaFrozenPicture.time:time.get.call(this)
      }})
      HTMLVideoElement.prototype.getVideoPlaybackQuality=function(){
       return window.qaFrozenPicture?{totalVideoFrames:window.qaFrozenPicture.frames}:quality.call(this)
      }
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
       const canvas=document.createElement('canvas')
       canvas.width=canvas.height=290
       const context=canvas.getContext('2d'),stream=canvas.captureStream(25)
       window.qaTrack=stream.getVideoTracks()[0]
       function paint(){
        if(window.qaTrack.readyState==='ended')return
        context.fillStyle='#fff';context.fillRect(0,0,290,290)
        if(window.qaTicketVisible){
         context.fillStyle='#000'
         matrix.forEach((row,y)=>[...row].forEach((value,x)=>{if(value==='1')context.fillRect(x*10,y*10,10,10)}))
        }
        requestAnimationFrame(paint)
       }
       paint();return stream
      }})
     },matrices[first])
     const page=await ctx.newPage();page.setDefaultTimeout(7500)
     await page.clock.install()
     await evidence?.start(page)
     const url=origin+'/workplaces?event='+eventId+'&workplace='+postId
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const panel=page.locator('#workplace-'+postId+' [data-weeztix-scanner]')
     const field=panel.getByRole('textbox',{name:manual,exact:true})
     const green=panel.getByText(approved,{exact:true})
     const tap=target=>mobile?target.tap():target.click()
     await field.fill(draft)
     await page.evaluate(()=>{window.qaTicketVisible=true})
     await tap(panel.getByRole('button',{name:open,exact:true}))
     await green.waitFor()
     assert.deepEqual(posted,[{eventId,workplaceId:postId,barcode:first}])
     assert.equal(await field.inputValue(),draft)
     const activeButton=panel.getByRole('button',{name:close,exact:true})
     const startButton=panel.getByRole('button',{name:open,exact:true})
     const frameError=panel.getByRole('alert').getByText(frameErrors[locale],{exact:true})

     // A short media interruption must clear obsolete approval but not kill a
     // stream that resumes, lose the draft or repeat the same ticket request.
     await page.evaluate(()=>{window.qaNoFrames=true})
     await page.clock.fastForward(2500)
     await green.waitFor({state:'detached'})
     assert.equal(await activeButton.isVisible(),true)
     assert.equal(await frameError.count(),0)
     await page.evaluate(()=>{window.qaNoFrames=false})
     await page.clock.runFor(450)
     assert.equal(await activeButton.isVisible(),true)
     assert.equal(posted.length,1)
     assert.equal(await field.inputValue(),draft)

     await page.evaluate(role=>{
      if(role==='staff')window.qaNoFrames=true
      else{
       const video=document.querySelector('[data-weeztix-scanner] video')
       window.qaFrozenPicture={time:video.currentTime,frames:video.getVideoPlaybackQuality().totalVideoFrames}
      }
     },role)
     await page.clock.runFor(350)
     await page.clock.fastForward(9000)
     await frameError.waitFor()
     assert.equal(await page.evaluate(()=>window.qaTrack.readyState),'ended')
     assert.equal(await startButton.isEnabled(),true)
     assert.equal(await field.inputValue(),draft)
     assert.equal(posted.length,1)

     // Reopening never silently replays the ticket that was just checked.
     await page.evaluate(()=>{window.qaNoFrames=false;window.qaFrozenPicture=null})
     await tap(startButton)
     await activeButton.waitFor()
     await page.clock.runFor(500)
     assert.equal(posted.length,1)
     assert.equal(await green.count(),0)
     assert.equal(await frameError.count(),0)
     await tap(activeButton)
     assert.equal(await page.evaluate(()=>window.qaTrack.readyState),'ended')
     assert.equal(await field.inputValue(),draft)
     await tap(panel.getByRole('button',{name:verify,exact:true}))
     await panel.getByText(rejected,{exact:true}).waitFor()
     assert.equal(await field.inputValue(),'')
     assert.deepEqual(posted.map(row=>row.barcode),[first,draft])
     assert.equal(page.url(),url)
     assert.equal(unexpected.filter(x=>x[2]!=='GET').length,0)
     await evidence?.finish(page)
     console.log('PASS routed entrance camera frame recovery preserves the separate manual ticket draft',locale,mobile?'mobile':'desktop',role)
    }finally{await ctx.close()}
   }
  }))
 }
 evidence?.write()
}finally{await browser.close();await new Promise(r=>server.close(r))}
