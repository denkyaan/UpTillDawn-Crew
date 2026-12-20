import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
let origin
// Use Main's recognized build origin, but fulfill its synthetic requests
// inside Playwright. No configured database or provider is ever contacted.
const database="https://npbjrtiolqperdgljnhi.supabase.co"
const runDataConflict=process.env.UPT_GOD_DATA_CONFLICT_ROUTED==='1'
const authCookie='sb-'+new URL(database).hostname.split('.')[0]+'-auth-token'
const id='41c1d478-d738-4648-8824-f9ccf21ca701', expires_at=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
// Run against a local Main-shaped Vite build. The browser intercepts the
// configured database and all API requests; never use a real account.
const root=process.env.QA_MAKER_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-background-networking']})

const words={
 nl:['Opnieuw verbinden','Voorbeeldpagina','De gekozen voorbeeldpagina is niet beschikbaar.','Voorbeeldpagina opnieuw laden'],
 fr:['Réessayer','Page de prévisualisation','La page d’aperçu choisie est indisponible.','Recharger la page d’aperçu'],
 en:['Retry connection','Preview page','The selected preview page is unavailable.','Reload preview page'],
 de:['Erneut verbinden','Vorschauseite','Die gewählte Vorschauseite ist nicht verfügbar.','Vorschauseite neu laden'],
}
try{
 for(const [locale,[retryRole,pageLabel,unavailable,reload]] of Object.entries(words))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  let releaseFrame
  try{
   await ctx.addCookies([{name:authCookie,value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
   let unexpectedWrites=0,askedRole=0,roleAvailable=false,eventsAvailable=false
   const dataTable={name:'fixture_events',primaryKey:['id'],columns:[{name:'id',type:'text',required:true,generated:true},{name:'label',type:'text',required:true,generated:false}]}
   const dataWrites=[]
   let dataReads=0,dataLabel='Before'
   const frameReady=new Promise(r=>{releaseFrame=r})
   await ctx.route('**/*',async r=>{
    const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
    if(url.origin===origin&&['/admin','/events','/login'].includes(url.pathname)){
     if(url.pathname==='/admin')await frameReady
     if(url.pathname==='/events'&&!eventsAvailable)return r.fulfill({status:302,headers:{location:origin+'/login'}})
     return r.fulfill({contentType:'text/html',body:'<!doctype html><main><p id="fixture-target">Fixture preview '+url.pathname+'</p></main>'})
    }
    if(url.origin===origin&&!url.pathname.startsWith('/api'))return r.continue()
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(url.origin===origin&&url.pathname==='/api/migration/view-data'&&method==='POST'){
     const body=r.request().postDataJSON()
     if(body.id==='god-session-rpc')return r.fulfill({json:{value:{data:body.args[0]==='upt_god_session_valid'?true:[],error:null}}})
    }
    if(runDataConflict&&url.origin===origin&&url.pathname==='/api/god/data'){
     if(method==='GET'&&!url.searchParams.has('table'))return r.fulfill({json:{data:[dataTable]}})
     if(method==='GET'&&url.searchParams.get('table')===dataTable.name){
      dataReads++
      return r.fulfill({json:{data:[{id:'synthetic-1',label:dataLabel}]}})
     }
     if(method==='POST'){
      const asked=r.request().postDataJSON()
      dataWrites.push(asked)
      if(dataWrites.length===1){
       dataLabel='Changed by the fixture'
       return r.fulfill({status:409,json:{error:'Concurrent edit'}})
      }
      dataLabel=asked.values.label
      return r.fulfill({json:{ok:true,row:{id:'synthetic-1',label:asked.values.label}}})
     }
    }
    if(url.origin===origin&&url.pathname==='/api/god/preview-role'&&method==='GET'){
     askedRole++
     return r.fulfill({status:roleAvailable?200:503,json:roleAvailable?{role:'admin'}:{}})
    }
    if(url.origin===database&&key==='upt_current_session_context')return r.fulfill({headers,json:[{...profile,is_owner:true}]})
    if(url.origin===database&&url.pathname==='/auth/v1/user')return r.fulfill({headers,json:actor})
    if(method==='POST'&&!url.pathname.includes('/rpc/'))unexpectedWrites++
    return url.origin===origin||url.origin===database?r.fulfill({status:404,json:{},headers}):r.abort('blockedbyclient')
   })
   const page=await ctx.newPage()
   const studio=locale==='fr'?'Studio App':'App Studio'
   page.setDefaultTimeout(15000)
   await page.goto(origin+'/god-mode',{waitUntil:'domcontentloaded'})
   await page.getByRole('heading',{name:studio,exact:true}).waitFor()
   const tap=target=>mobile?target.tap():target.click()
   if(runDataConflict){
    const [advanced,data,warning]={
     nl:['Geavanceerd','Gegevens','Dit record is ondertussen gewijzigd'],
     fr:['Avancé','Données','Cet enregistrement a été modifié'],
     en:['Advanced','Data','This record changed in the meantime'],
     de:['Erweitert','Daten','Dieser Datensatz wurde inzwischen geändert'],
    }[locale]
    await tap(page.getByRole('button',{name:advanced,exact:true}))
    if(mobile)await page.getByRole('combobox',{name:advanced,exact:true}).selectOption('data')
    else await tap(page.getByRole('button',{name:data,exact:true}))
    const scope=page.locator('[data-god-data-editor]')
    await scope.locator('select').selectOption(dataTable.name)
    const record=scope.locator('tbody button')
    await tap(record)
    const draft=scope.locator('textarea')
    const save=scope.locator('textarea + div').getByRole('button').first()
    const close=scope.locator('textarea + div').getByRole('button').nth(1)
    const typed=JSON.stringify({label:'My local draft'})
    await draft.fill(typed)
    await tap(save)
    await scope.getByText(warning,{exact:false}).waitFor()
    assert.equal(await draft.inputValue(),typed)
    assert.equal(await save.isDisabled(),true)
    await tap(scope.locator('select + button + button'))
    await scope.getByText('Changed by the fixture',{exact:true}).waitFor()
    assert.equal(await draft.inputValue(),typed)
    assert.equal(await save.isDisabled(),true)
    assert.equal(dataReads,2)
    assert.equal(dataWrites.length,1)
    assert.equal(dataWrites[0].before.label,'Before')
    await tap(close)
    await tap(record)
    assert.equal(JSON.parse(await draft.inputValue()).label,'Changed by the fixture')
    await draft.fill(JSON.stringify({label:'Reviewed edit'}))
    await tap(save)
    await scope.getByText('Reviewed edit',{exact:true}).waitFor()
    assert.equal(dataWrites.length,2)
    assert.equal(dataWrites[1].before.label,'Changed by the fixture')
    assert.equal(page.url(),origin+'/god-mode')
    assert.equal(unexpectedWrites,0)
    console.log('PASS routed God data optimistic conflict and explicit review',locale,mobile?'mobile':'desktop')
    continue
   }
   await tap(page.getByRole('button',{name:studio,exact:true}))
   // Identify the local preview actions by their position inside the labeled editor panels,
   // so every locale exercises the same semantics rather than relying on a Dutch label.
   const builder=page.locator('aside').filter({has:page.locator('input[placeholder*="/events"]')})
   const add=builder.locator('section').nth(1).getByRole('button').first()
   const theme=builder.locator('section').nth(2).getByRole('button').first()
   const next=builder.locator('section').nth(1).getByRole('button').nth(1)
   const frame=page.frameLocator('iframe'),target=frame.locator('#fixture-target')
   const actionsBlocked=async()=>{
    for(const action of [add,theme,next])await action.and(page.locator('[disabled]')).waitFor()
   }
   const retry=page.getByRole('button',{name:retryRole,exact:true})
   await retry.waitFor()
   await actionsBlocked()
   assert.equal(await page.locator('iframe').count(),0)
   roleAvailable=true
   await tap(retry)
   await page.locator('iframe').waitFor()
   await actionsBlocked()
   releaseFrame()
   await target.waitFor()
   await add.and(page.locator('button:not([disabled])')).waitFor()
   await tap(add)
   await frame.locator('[data-god-preview-new]').waitFor()
   assert.equal(await frame.locator('[data-god-preview-new]').count(),1)
   await tap(theme)
   assert.equal(await frame.locator('html').evaluate(node=>node.style.getPropertyValue('--radius')),'0.75rem')
   await tap(target)
   await builder.getByRole('textbox').first().waitFor()
   await page.getByRole('combobox',{name:pageLabel,exact:true}).selectOption('/events')
   await page.getByRole('alert').getByText(unavailable,{exact:true}).waitFor()
   await actionsBlocked()
   assert.equal(await frame.locator('[data-god-preview-new]').count(),0)
   assert.equal(await frame.locator('html').evaluate(node=>node.style.getPropertyValue('--radius')),'')
   eventsAvailable=true
   await tap(page.getByRole('button',{name:reload,exact:true}))
   await target.getByText('Fixture preview /events',{exact:true}).waitFor()
   await tap(add)
   assert.equal(await frame.locator('[data-god-preview-new]').count(),1)
   assert.equal(page.url(),origin+'/god-mode')
   assert.equal(askedRole,2)
   assert.equal(unexpectedWrites,0)
   console.log('PASS routed Maker preview failure, load and retry',locale,mobile?'mobile':'desktop')
  }finally{releaseFrame?.();await ctx.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
