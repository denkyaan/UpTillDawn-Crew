import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
let origin
const database="https://npbjrtiolqperdgljnhi.supabase.co"
const id='41c1d478-d738-4648-8824-f9ccf21ca701', expires_at=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
// Run against a local Main-shaped Vite build. The browser intercepts the
// configured database and all API requests; never use a real account.
const root=process.env.QA_MAKER_STATIC_ROOT
assert.ok(root?.startsWith('/'),'LOCAL_MAIN_BUILD_REQUIRED')
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})

const base='a'.repeat(40),nextBase='b'.repeat(40),proposalSha='c'.repeat(40)
const repo='https://github.com/denkyaan/UpTillDawn-Crew'
const copy={
 nl:['Versies & CI','Geteste versie publiceren','Status vernieuwen','Publicatie niet bevestigd. Vernieuw de status voordat je opnieuw publiceert.','Samengevoegd naar Main. Productie is ongewijzigd.'],
 fr:['Versions & CI','Publier la version testée','Actualiser le statut','Publication non confirmée. Actualisez le statut avant de republier.','Fusionné dans Main. La production reste inchangée.'],
 en:['Versions & CI','Publish tested version','Refresh status','Publication not confirmed. Refresh the status before publishing again.','Merged into Main. Production is unchanged.'],
 de:['Versionen & CI','Getestete Version veröffentlichen','Status aktualisieren','Veröffentlichung nicht bestätigt. Aktualisiere den Status vor einem erneuten Versuch.','In Main zusammengeführt. Produktion bleibt unverändert.'],
}
try{for(const [locale,[versions,publish,refresh,warning,success]] of Object.entries(copy)) await Promise.all([false,true].map(async mobile=>{
 const context=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
 await context.addCookies([{name:'sb-npbjrtiolqperdgljnhi-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
 await context.routeWebSocket('**/*',ws=>ws.close())
 const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
 let writes=0,historyReads=0,published=false
 const history=()=>({commits:[{sha:published?nextBase:base,html_url:repo+'/commit/'+(published?nextBase:base),commit:{message:'Fixture Main',author:{date:'2026-12-19T12:00:00Z'}}}],pulls:published?[]:[{number:42,html_url:repo+'/pull/42',title:'Fixture proposal',head:{sha:proposalSha,ref:'god-mode/fake'}}]})
 await context.route('**/*',async r=>{
  const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
  if(url.origin===origin&&!url.pathname.startsWith('/api'))return r.continue()
  if(method==='OPTIONS')return r.fulfill({status:204,headers})
  if(url.origin===origin&&url.pathname==='/api/migration/view-data'&&method==='POST'){
   const body=r.request().postDataJSON()
   if(body.id==='god-session-rpc')return r.fulfill({json:{value:{data:body.args[0]==='upt_god_session_valid'?true:[],error:null}}})
  }
  if(url.origin===database&&key==='upt_current_session_context')return r.fulfill({headers,json:[{...profile,is_owner:true}]})
  if(url.origin===database&&url.pathname==='/auth/v1/user')return r.fulfill({headers,json:actor})
  if(url.origin===origin&&url.pathname==='/api/god/source'){
   if(method==='POST'){
    assert.deepEqual(r.request().postDataJSON(),{action:'publish',number:42,sha:proposalSha})
    if(++writes===1)return r.fulfill({json:{notice:'Fictitious success without confirmation'}})
    published=true
    return r.fulfill({json:{ok:true,sha:nextBase,notice:'Legacy Dutch notice'}})
   }
   if(url.searchParams.get('action')==='history'){
    historyReads++
    return r.fulfill({json:history()})
   }
   return r.fulfill({json:{head:published?nextBase:base,files:[],connected:true,credentialStored:true,managedReadConnected:true}})
  }
  if(url.origin===origin&&url.pathname==='/api/god/error-reports')return r.fulfill({json:{reports:[]}})
  if(url.origin!==origin&&url.origin!==database)return r.abort('blockedbyclient')
  return r.fulfill({status:404,json:{},headers})
 })
 const page=await context.newPage()
 page.setDefaultTimeout(7500)
 await page.goto(origin+'/god-mode',{waitUntil:'domcontentloaded'})
 const tap=t=>mobile?t.tap():t.click()
 await tap(page.getByRole('button',{name:versions,exact:true}))
 const button=page.getByRole('button',{name:publish,exact:true})
 if(!(await button.count()))await tap(page.getByRole('button',{name:refresh,exact:true}))
 await tap(button)
 if(process.env.EXPECT_REPRO==='1'){
  await page.getByText('Fictitious success without confirmation',{exact:true}).waitFor()
  console.log('REPRO release shows unconfirmed success',locale,mobile?'mobile':'desktop')
  return
 }
 await page.getByText(warning,{exact:true}).waitFor()
 assert.equal(await button.isDisabled(),true)
 assert.equal(writes,1)
 await tap(page.getByRole('button',{name:refresh,exact:true}))
 await tap(button)
 await page.getByText(success,{exact:true}).waitFor()
 await button.waitFor({state:'detached'})
 assert.ok(historyReads>=3)
 assert.equal(writes,2)
 console.log('PASS version release rejects unconfirmed result and reconciles before retry',locale,mobile?'mobile':'desktop')
 }finally{await context.close()}
 }))
}finally{await browser.close();await new Promise(r=>server.close(r))}
