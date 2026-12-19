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

const sourceFile='app/layout.tsx',base='a'.repeat(40)
const original='export const original = true',proposal='export const proposed = true',manual='export const manuallyEdited = true'
const copy={
 nl:['Programmering','Het codeconcept is gewijzigd. Vraag een nieuw AI-voorstel.'],
 fr:['Programmation','Le brouillon de code a changé. Demandez une nouvelle proposition à l’IA.'],
 en:['Programming','The code draft changed. Ask the AI for a new proposal.'],
 de:['Programmierung','Der Codeentwurf wurde geändert. Bitte die KI um einen neuen Vorschlag.'],
}
try{for(const [locale,[programming,warning]] of Object.entries(copy)) await Promise.all([false,true].map(async mobile=>{
 const context=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
 await context.addCookies([{name:'sb-npbjrtiolqperdgljnhi-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
 await context.routeWebSocket('**/*',ws=>ws.close())
 const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
 let writes=0,proposals=0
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
   if(method!=='GET'){writes++;return r.fulfill({status:405,json:{}})}
   if(url.searchParams.get('action')==='file'){
    assert.equal(url.searchParams.get('path'),sourceFile)
    return r.fulfill({json:{content:original}})
   }
   return r.fulfill({json:{head:base,files:[{path:sourceFile,size:original.length}],connected:false,credentialStored:false,managedReadConnected:true}})
  }
  if(url.origin===origin&&url.pathname==='/api/god/code-assistant'&&method==='POST'){
   proposals++
   const body=r.request().postDataJSON()
   assert.deepEqual(body.files,[{path:sourceFile,content:proposals===1?original:manual}])
   return r.fulfill({json:{answer:'Een voorstel voor je concept',changes:[{path:sourceFile,content:proposal}]}})
  }
  if(url.origin===origin&&url.pathname==='/api/god/error-reports')return r.fulfill({json:{reports:[]}})
  return r.fulfill({status:404,json:{},headers})
 })
 const page=await context.newPage()
 page.setDefaultTimeout(10000)
 await page.goto(origin+'/god-mode',{waitUntil:'domcontentloaded'})
 const tap=t=>mobile?t.tap():t.click(),studio=locale==='fr'?'Studio App':'App Studio'
 await tap(page.getByRole('button',{name:studio,exact:true}))
 if(mobile)await page.getByRole('combobox',{name:studio,exact:true}).selectOption('source')
 else await tap(page.getByRole('button',{name:programming,exact:true}))
 await tap(page.getByRole('button',{name:sourceFile,exact:true}))
 const editor=page.locator('.cm-content'), prompt=page.locator('textarea').first(), generate=prompt.locator('..').getByRole('button').first(),apply=page.getByText('Een voorstel voor je concept',{exact:true}).locator('..').getByRole('button')
 await editor.waitFor()
 await prompt.fill('Maak een fictief voorstel')
 await tap(generate)
 await apply.waitFor()
 await editor.fill(manual)
 assert.equal(await editor.innerText(),manual)
 if(process.env.EXPECT_REPRO==='1'){
  await tap(apply); await page.waitForFunction(expected=>document.querySelector('.cm-content')?.innerText===expected,proposal)
  console.log('REPRO stale source proposal overwrites a newer edit in the real code editor')
 }else{
  await page.getByRole('alert').getByText(warning,{exact:true}).waitFor()
  assert.equal(await apply.count(),0)
  assert.equal(await editor.innerText(),manual)
  await tap(generate); await tap(apply)
  await page.waitForFunction(expected=>document.querySelector('.cm-content')?.innerText===expected,proposal)
  assert.equal(proposals,2)
  console.log('PASS stale source proposal preserves the latest draft',locale,mobile?'mobile':'desktop')
 }
 assert.equal(writes,0)
 }finally{await context.close()}
 }))
}finally{await browser.close();await new Promise(r=>server.close(r))}
