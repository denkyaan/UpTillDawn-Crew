import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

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
const copy={
 nl:['SEPA-betaalbestand voorbereiden','CSV wordt gelezen. Wacht met exporteren.','Het nieuwe CSV-bestand is niet geladen.','Bestaande invoer gebruiken','Bestand niet gebruiken'],
 fr:['Préparer un fichier SEPA','Lecture du CSV. Attendez avant d’exporter.','Le nouveau CSV n’a pas été chargé.','Conserver la saisie existante','Ne pas utiliser ce fichier'],
 en:['Prepare SEPA payment file','Reading CSV. Wait before exporting.','The new CSV could not be loaded.','Use existing input','Do not use this file'],
 de:['SEPA-Zahlungsdatei vorbereiten','CSV wird gelesen. Warte vor dem Export.','Die neue CSV konnte nicht geladen werden.','Vorhandene Eingaben verwenden','Diese Datei nicht verwenden'],
}
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'sepa-csv-draft-routed',
 tracked:['components/administration/sepa-export.jsx','lib/administration/sepa-csv.mjs','lib/request-deadline.ts'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[name,reading,failed,keep,cancel]] of Object.entries(copy)){
  await Promise.all([false,true].map(async mobile=>{
   const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
   const page=await ctx.newPage()
   try{
    await page.clock.install()
    await page.addInitScript(()=>{
     const read=File.prototype.text
     window.fixtureReads=[]
     File.prototype.text=function(){
      if(this.name.startsWith('pending-fixture'))return new Promise(resolve=>window.fixtureReads.push(()=>read.call(this).then(resolve)))
      return read.call(this)
     }
     const originalAnchor=HTMLAnchorElement.prototype.click,create=URL.createObjectURL
     window.fixtureXml=[]
     URL.createObjectURL=function(value){
      if(value.type.startsWith('application/xml')){value.text().then(text=>window.fixtureXml.push(text));return 'blob:fixture-no-download'}
      return create.call(this,value)
     }
     HTMLAnchorElement.prototype.click=function(){if(this.href==='blob:fixture-no-download')return;return originalAnchor.call(this)}
    })
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let writes=0
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/view-data'){
      const id=r.request().postDataJSON().id
      return r.fulfill({json:{value:id==='external-services-view'?{access:{ok:false},lookup:{available:false,rows:[]},events:null,oauthStorageReady:false,weeztixReady:false,oauthReady:{sumup:false,peppol:false}}:[]}})
     }
     if(loc.origin===origin&&method==='GET'&&key==='provider-settlements')return r.fulfill({json:{bankStatements:[],transactions:[],settlements:[],canApprove:true}})
     if(loc.origin===origin&&method==='GET'&&key==='provider-mappings')return r.fulfill({json:{mappings:[]}})
     if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/'))))writes++
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:key==='events'?[event]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const section=page.getByRole('region',{name,exact:true})
    const write=section.locator('button[type=submit]'),textarea=section.locator('textarea')
    const touch=l=>mobile?l.tap():l.click()
    const source=(id,amount)=>'id,name,iban,amount,remittance\n'+id+',Fixture CSV,BE68539007547034,'+amount+',Synthetic only'
    const select=async(id,contents)=>section.locator('input[type=file]').setInputFiles({name:'pending-fixture-'+id+'.csv',mimeType:'text/csv',buffer:Buffer.from(contents)})
    await evidence?.start(page)
    await page.goto(origin+'/portals/administration/modules/banking',{waitUntil:'domcontentloaded'})
    const inputs=section.locator('input:not([type=file])')
    await inputs.nth(0).fill('Fixture Debtor')
    await inputs.nth(1).fill('BE68539007547034')
    await inputs.nth(2).fill('2035-01-05')
    await inputs.nth(3).fill('FIXTURE-DRAFT')
    const previous=JSON.stringify([{id:'OLD-TEST-ROW',name:'Fixture old draft',iban:'BE68539007547034',amount:'1.00',remittance:'Synthetic only'}])
    await textarea.fill(previous)
    const next=source('NEW-TEST-ROW','2.50')
    await select(1,next)
    await section.getByText(reading,{exact:true}).waitFor()
    await page.waitForFunction(()=>window.fixtureReads.length===1)
    assert.equal(await write.isDisabled(),true)
    assert.equal(await textarea.inputValue(),previous)
    await section.locator('form').evaluate(form=>form.requestSubmit())
    assert.deepEqual(await page.evaluate(()=>window.fixtureXml),[])
    await page.evaluate(()=>window.fixtureReads[0]())
    await section.getByText('pending-fixture-1.csv',{exact:true}).waitFor()
    await touch(write)
    await page.waitForFunction(()=>window.fixtureXml.length===1)
    const [xml]=await page.evaluate(()=>window.fixtureXml)
    assert.match(xml,/NEW-TEST-ROW/)
    assert.doesNotMatch(xml,/OLD-TEST-ROW/)
    await select(2,source('CANCELLED-ROW','3.20'))
    await page.waitForFunction(()=>window.fixtureReads.length===2)
    await touch(section.getByRole('button',{name:cancel,exact:true}))
    await page.evaluate(()=>window.fixtureReads[1]())
    assert.equal(await textarea.inputValue(),next)
    assert.equal(await write.isEnabled(),true)
    await select(3,source('LATE-ROW','4.00'))
    await page.waitForFunction(()=>window.fixtureReads.length===3)
    await page.clock.fastForward(8050)
    await section.getByRole('alert').getByText(failed,{exact:false}).waitFor()
    assert.equal(await write.isDisabled(),true)
    assert.equal(await textarea.inputValue(),next)
    await page.evaluate(()=>window.fixtureReads[2]())
    assert.equal(await write.isDisabled(),true)
    await touch(section.getByRole('button',{name:keep,exact:true}))
    assert.equal(await textarea.inputValue(),next)
    await touch(write)
    await page.waitForFunction(()=>window.fixtureXml.length===2)
    const [,second]=await page.evaluate(()=>window.fixtureXml)
    assert.match(second,/NEW-TEST-ROW/)
    assert.doesNotMatch(second,/CANCELLED-ROW|LATE-ROW|OLD-TEST-ROW/)
    assert.equal(writes,0)
    await evidence?.finish(page)
    console.log('PASS SEPA CSV pending, cancel, expiry, exact draft, no payment or download',locale,mobile?'mobile':'desktop')
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
