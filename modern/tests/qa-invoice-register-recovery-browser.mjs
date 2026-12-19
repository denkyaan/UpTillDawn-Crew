import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
let origin
const db='http://127.0.0.1:54321'
const stallOnly=process.env.UPT_INVOICE_REGISTER_STALL_ONLY==='1'
assert.equal(process.env.BOT_SUPABASE_URL,db,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const mime={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.includes('.')?pathname:'/index.html'
 try{
  res.setHeader('content-type',mime[asset.split('.').at(-1)]||'application/octet-stream')
  res.end(await readFile(join(dist,asset)))
 }catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const id='41c1d478-d738-4648-8824-f9ccf21ca701'
const signed={id,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:signed.email,verified_email:signed.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:signed}
const locales={
 nl:['Getoonde facturen','Volgende','Facturen konden niet worden geladen.','Opnieuw proberen'],
 fr:['Factures affichées','Suivant','Impossible de charger les factures.','Réessayer'],
 en:['Displayed invoices','Next','Unable to load invoices.','Try again'],
 de:['Angezeigte Rechnungen','Weiter','Rechnungen konnten nicht geladen werden.','Erneut versuchen'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const cases=Object.keys(locales).flatMap(locale=>[false,true].map(mobile=>[locale,mobile]))
 await Promise.all(cases.map(async([locale,mobile])=>{
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let stage='missing-count',writes=0,readCount=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST'){assert.equal(r.request().postDataJSON().id,'external-services');return r.fulfill({status:200,json:{value:[]}})}
    if(loc.origin!==db)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Content-Range'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(method==='HEAD'){
     if(stage==='ready')headers['content-range']='*/0'
     return r.fulfill({status:200,body:'',headers})
    }
    if(!['GET','POST'].includes(method)||(method==='POST'&&!loc.pathname.includes('/rpc/')))writes++
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?signed:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:[]
    if(key==='admin_financial_documents'&&loc.searchParams.get('select')?.includes('document_number,currency,issue_date')){
     readCount++
     if(stage==='stall')return
     const rows=Array.from({length:50},(_,i)=>({id:'635fed14-00f9-4add-ae55-'+String(i+1).padStart(12,'0'),
      kind:'sales_invoice',status:'issued',gross_amount:10,currency:'EUR',due_date:'2025-01-01',issue_date:'2024-12-01',document_number:'INVOICE-FIXTURE-'+(i+1)}))
     const offset=Number(loc.searchParams.get('offset'))||0
     if(stage==='null-payload')json=null
     else if(stage==='malformed-row'){json=[null];headers['content-range']='0-0/1'}
     else if(stage==='duplicate'){json=[rows[0],rows[0]];headers['content-range']='0-1/2'}
     else if(stage==='incomplete'){json=rows.slice(0,49);headers['content-range']='0-48/51'}
     else if(stage==='empty'){json=[];headers['content-range']='*/0'}
     else if(offset){json=[{...rows[0],id:'635fed14-00f9-4add-ae55-000000000051',document_number:'INVOICE-FIXTURE-51'}];headers['content-range']='50-50/51'}
     else{json=rows;if(stage==='complete')headers['content-range']='0-49/51'}

    }
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(15000)
   await page.addInitScript(()=>{const timer=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...a)=>timer(fn,ms===3600?600:ms,...a)})
   const [label,nextLabel,warning,retryLabel]=locales[locale]
   const panel=page.locator('[data-invoice-register-unavailable]')
   const tally=page.getByText(new RegExp('^'+label+':'))
   const next=page.getByRole('link',{name:nextLabel,exact:true})
   for(const base of ['/portals/administration/modules/invoices','/admin/management/invoices']){
    const path=base+'?invoiceSort=issued_desc&invoiceStatus=issued'
    for(const view of stallOnly?['stall']:['stall','missing-count','null-payload','malformed-row','duplicate','incomplete']){
     stage=view
     const before=readCount
     await page.goto(origin+path,{waitUntil:'domcontentloaded'})
     await panel.getByText(warning,{exact:true}).waitFor({timeout:8000})
     if(view==='stall')assert.equal(readCount-before,1)
     assert.equal(await tally.count(),0)
     assert.equal(await next.count(),0)
     assert.equal(new URL(page.url()).pathname,base)
     stage='complete'
     const retry=panel.getByRole('link',{name:retryLabel,exact:true})
     const readsBefore=readCount
     await (mobile?retry.tap():retry.click())
     await page.getByText(label+': 50',{exact:true}).waitFor()
     assert.ok(readCount>readsBefore)
     const u=new URL(page.url())
     assert.equal(u.pathname,base)
     assert.equal(u.searchParams.get('invoiceSort'),'issued_desc')
     assert.equal(u.searchParams.get('invoiceStatus'),'issued')
    }
    if(stallOnly)continue
    await (mobile?next.tap():next.click())
    await page.getByText(label+': 1',{exact:true}).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('invoicePage'),'2')
    assert.equal(await next.count(),0)
    stage='empty'
    await page.goto(origin+path)
    await page.getByText(label+': 0',{exact:true}).waitFor()
    assert.equal(await panel.count(),0)
   }
   assert.equal(writes,0)
   console.log(locale,mobile?'mobile':'desktop','Admin + Administratie invoice register OK')
  }finally{await ctx.close()}
 }))
}finally{await browser?.close();await new Promise(r=>server.close(r))}
