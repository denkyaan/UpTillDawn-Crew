import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {adminAdministrationHref} from '../../lib/admin-administration-navigation.ts'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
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
const item=(index)=>({id:'c9b9e8c1-398d-41c6-81c4-3c33d9305'+String(index).padStart(3,'0'),assignment_id:eventId,submitted_by:actorId,submitted_at:'2034-01-02T18:35:00Z',verification_status:'pending',verification_details:{reference_check:'Fictional evidence '+index},storage_path:null})
const items=Array.from({length:51},(_,i)=>item(i+1))
const labels={
 nl:['Volgende pagina','Vorige pagina','Opnieuw proberen'],
 fr:['Page suivante','Page précédente','Réessayer'],
 en:['Next page','Previous page','Try again'],
 de:['Nächste Seite','Vorherige Seite','Erneut versuchen'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[next,previous,retry]] of Object.entries(labels))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let mode='ready',writes=0
   const observed=[]
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&(!loc.pathname.startsWith('/rest/v1/rpc/')||key==='upt_admin_review_promotion_evidence'))))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'content-range,retry-after'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='promotion_evidence'){
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||50)
     observed.push({offset,limit,order:loc.searchParams.get('order')})
     if(mode==='blocked'&&offset>0)return r.fulfill({status:503,json:{message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0'}})
     const rows=(mode==='drained'?items.slice(0,50):items).slice(offset,offset+limit)
     return r.fulfill({status:200,json:rows,headers:{...headers,'content-range':(rows.length?offset+'-'+(offset+rows.length-1):'*')+'/'+(mode==='drained'?50:51)}})
    }
    const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    return r.fulfill({status:200,json,headers:{...headers,'content-range':'*/0'}})
   })
   const page=await ctx.newPage(),tap=target=>mobile?target.tap({timeout:8000}):target.click({timeout:8000})
   page.setDefaultTimeout(8000)
   for(const path of [adminAdministrationHref('admin-promotion-discipline'),'/portals/administration/promotion-discipline']){
    mode='ready'
    await page.goto(origin+path)
    const evidence=page.getByText('Fictional evidence 1',{exact:true})
    await evidence.waitFor()
    const firstSection=evidence.locator('xpath=ancestor::section[1]')
    assert.equal(await firstSection.getByText('Fictional evidence 50',{exact:true}).count(),1)
    assert.equal(await firstSection.getByText('Fictional evidence 51',{exact:true}).count(),0)
    const nextLink=firstSection.getByRole('link',{name:next,exact:true})
    await nextLink.waitFor()
    const nextHref=await nextLink.getAttribute('href')
    const pageTwo=new URL(nextHref,page.url()).pathname+new URL(nextHref,page.url()).search
    assert.ok(pageTwo.startsWith(path+'?'),'same portal and nonempty pagination query')
    mode='blocked'
    await tap(nextLink)
    await page.waitForURL(origin+pageTwo)
    const queue=page.locator('main section').first()
    await queue.getByRole('alert').waitFor()
    assert.equal(await queue.getByText('PRIVATE diagnostic').count(),0)
    mode='ready'
    await tap(queue.getByRole('link',{name:retry,exact:true}))
    await queue.getByText('Fictional evidence 51',{exact:true}).waitFor()
    assert.equal(page.url(),origin+pageTwo)
    assert.equal(await queue.getByText('Fictional evidence 1',{exact:true}).count(),0)
    assert.equal(await queue.getByRole('link',{name:next,exact:true}).count(),0)
    mode='drained'
    await page.reload()
    await queue.getByText('Fictional evidence 51',{exact:true}).waitFor({state:'hidden'})
    await tap(queue.getByRole('link',{name:previous,exact:true}))
    await queue.getByText('Fictional evidence 1',{exact:true}).waitFor()
    assert.equal(new URL(page.url()).pathname,path)
    assert.equal(await queue.getByRole('link',{name:next,exact:true}).count(),0)
    assert.ok(observed.some(row=>row.offset===50&&row.order==='submitted_at.desc,id.desc'))
    assert.equal(writes,0)
    console.log('PASS older promotion evidence, same-portal retry and drained page recovery',path,locale,mobile?'mobile':'desktop')
   }
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
