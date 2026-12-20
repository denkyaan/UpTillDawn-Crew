import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {promotionModerationCopy} from '../../lib/promotion-moderation-feedback.ts'
import {adminAdministrationHref} from '../../lib/admin-administration-navigation.ts'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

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
 const types={js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(resolve(root,'.'+asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const moderationOnly=process.env.UPT_PROMOTION_MODERATION_ONLY==='1'
const malformedOnly=process.env.UPT_PROMOTION_BAD_LIST_ONLY==='1'
const signingOnly=process.env.UPT_PROMOTION_SIGNING_ONLY==='1'
const visualBefore=process.env.UPT_PROMOTION_VISUAL_BEFORE==='1',visualOnly=signingOnly||visualBefore||process.env.UPT_PROMOTION_VISUAL_ONLY==='1'
const proof='fixture-proof.png',slow='fixture-slow.png',fast='fixture-good.png'
const picture=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAVElEQVR4AcXBQRHAMAzAMM83CMVR/jhCaAORh6XnnPOxMDNsSExiEpOYxCQmMYlJTGISk5jEJCaxd2bYuPeyITGJSUxiEpOYxCQmMYlJTGISk5jEfg/7BvPKoy+9AAAAAElFTkSuQmCC','base64')
const partialVisualCopy={
 nl:'Niet alle referentiebeelden waren beschikbaar.',
 fr:'Certaines images de référence étaient indisponibles.',
 en:'Some reference images were unavailable.',
 de:'Einige Referenzbilder waren nicht verfügbar.',
}
const visualCopy={
 nl:['Beelden vergelijken','Vergelijking bezig…','Visuele overeenkomst','Vergelijking niet mogelijk.'],
 fr:['Comparer les images','Comparaison en cours…','Similarité visuelle','Comparaison impossible.'],
 en:['Compare images','Comparing…','Visual similarity','Comparison unavailable.'],
 de:['Bilder vergleichen','Vergleich läuft…','Visuelle Ähnlichkeit','Vergleich nicht möglich.'],
}
const signingCopy={
 nl:'Niet alle privélinks naar afbeeldingen zijn beschikbaar.',
 fr:'Certains liens privés vers les images sont indisponibles.',
 en:'Some private image links are unavailable.',
 de:'Einige private Bildlinks sind nicht verfügbar.',
}
const visualEvidence=visualOnly&&!visualBefore&&process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:signingOnly?'promotion-signing-recovery-routed':'promotion-visual-timeout-routed',
 tracked:signingOnly?['app/(app)/portals/administration/promotion-discipline/page.tsx','lib/crew/signed-work-media.ts']:['components/promotion-visual-review.tsx'],
}):null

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
   let mode='ready',writes=0,modularAction=null
   const observed=[]
   let visualPage=null
   let imageMode='held-reference',signingMode='ready';const imageReads=[],signedBatches=[]
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(moderationOnly&&loc.origin===origin&&loc.pathname==='/api/migration/actions'){
     writes++
     modularAction=r.request().headers()['x-uptilldawn-action-hint']
     assert.ok(modularAction?.endsWith('#reviewEvidence'))
     return r.fulfill({status:409,json:{code:'promotion_moderation_unconfirmed',error:promotionModerationCopy[locale].unknown}})
    }
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(visualOnly&&loc.origin===database&&loc.pathname==='/storage/v1/object/sign/work-media'){
     if(r.request().frame().page()!==visualPage)return r.abort()
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'}
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     assert.equal(method,'POST')
     const {paths,expiresIn}=r.request().postDataJSON()
     assert.equal(expiresIn,300)
     assert.ok(paths.every(path=>[proof,slow,fast].includes(path)))
     const isProof=paths.includes(proof)
     assert.deepEqual(paths,isProof?[proof]:[slow,fast])
     signedBatches.push(isProof?'proof':'reference')
     if(signingMode==='held-proof'&&isProof||signingMode==='held-references'&&!isProof)return
     return r.fulfill({headers,json:paths.map(path=>({path,signedURL:'/object/sign/work-media/'+path+'?token=fixture-only'}))})
    }
    if(visualOnly&&loc.origin===database&&loc.pathname.includes('/storage/v1/object/sign/work-media/')){
     if(r.request().frame().page()!==visualPage)return r.abort()
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'}
     assert.ok([proof,slow,fast].includes(key))
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(method==='GET'){
      if(r.request().resourceType()==='fetch')imageReads.push(key)
      if(r.request().resourceType()==='fetch'&&(imageMode==='held-reference'&&key===slow||imageMode==='held-proof'&&key===proof))return
      if(imageMode==='missing-references'&&key!==proof)return r.fulfill({status:404,headers})
      return r.fulfill({contentType:'image/png',body:picture,headers})
     }
     assert.equal(method,'GET')
     return r.abort()
    }
    if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&(!loc.pathname.startsWith('/rest/v1/rpc/')||key==='upt_admin_review_promotion_evidence'))))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'content-range,retry-after'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(visualOnly&&key==='promotion_evidence')return r.fulfill({json:[{...item(1),storage_path:proof}],headers:{...headers,'content-range':'0-0/1'}})
    if(visualOnly&&key==='task_assignments')return r.fulfill({json:[{id:eventId,task_id:eventId}],headers})
    if(visualOnly&&key==='promotion_reference_media')return r.fulfill({json:[{id:'ref1',task_id:eventId,storage_path:slow},{id:'ref2',task_id:eventId,storage_path:fast}],headers})
    if(visualOnly&&key==='tasks')return r.fulfill({json:[{id:eventId,title:'Fixture campaign'}],headers:{...headers,'content-range':'0-0/1'}})
    if(malformedOnly&&key==='promotion_evidence')
     return r.fulfill({status:200,json:mode==='proof'?[null]:[item(1)],headers:{...headers,'content-range':'0-0/1'}})
    if(malformedOnly&&key==='task_assignments')
     return r.fulfill({status:200,json:mode==='assignment'?null:[{id:eventId,task_id:eventId}],headers})
    if(malformedOnly&&key==='tasks'&&loc.searchParams.get('id')?.startsWith('in.'))
     return r.fulfill({status:200,json:mode==='title'?{}:[{id:eventId,title:'Verified fixture campaign'}],headers})
    if(malformedOnly&&key==='promotion_reference_media')
     return r.fulfill({status:200,json:mode==='reference'?[null]:[],headers})
    if(malformedOnly&&key==='upt_admin_promotion_discipline_list')
     return r.fulfill({status:200,json:mode==='restriction'?null:[
      {user_id:actorId,strikes:1,suspension_count:0,permanently_blocked:false,blocked_until:null}
     ],headers})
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
   let page=await ctx.newPage();const tap=target=>mobile?target.tap({timeout:8000}):target.click({timeout:8000})
   page.setDefaultTimeout(8000)
   if(visualOnly)await page.addInitScript(()=>{const real=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...a)=>real(fn,ms===3500?500:ms===12000?1800:ms,...a)})

   for(const path of [adminAdministrationHref('admin-promotion-discipline'),'/portals/administration/promotion-discipline']){
    mode='ready'
    if(malformedOnly){
     const current=origin+path+'?reviewPage=2'
     const warning=({
      nl:'Gegevens konden niet worden geladen.',fr:'Impossible de charger les données.',
      en:'Unable to load records.',de:'Datensätze konnten nicht geladen werden.',
     })[locale]
     const missingTitle=({nl:'Niet alle taaknamen konden worden geladen.',fr:'Certains noms de tâches n’ont pas pu être chargés.',en:'Some task names could not be loaded.',de:'Einige Aufgabennamen konnten nicht geladen werden.'})[locale]
     for(const invalid of ['proof','assignment','reference','restriction','title']){
      mode=invalid
      await page.goto(current)
      const alert=page.getByRole('alert').filter({hasText:invalid==='title'?missingTitle:warning}).first()
      await alert.waitFor()
      if(invalid!=='proof')await page.getByText('Fictional evidence 1',{exact:true}).waitFor()
      if(invalid!=='restriction')await page.getByText(/^(Strikes|Avertissements|Verwarnungen): 1\b/).waitFor()
      const retryList=page.locator('main').getByRole('link',{name:retry,exact:true})
      assert.equal(await retryList.count(),1)
      assert.equal(await retryList.getAttribute('href'),path+'?reviewPage=2')
      mode='ready'
      await tap(retryList)
      await alert.waitFor({state:'hidden'})
      if(invalid==='title')await page.getByText('Verified fixture campaign',{exact:true}).waitFor()
      await page.getByText('Fictional evidence 1',{exact:true}).waitFor()
      assert.equal(page.url(),current)
     }
     console.log('PASS malformed evidence, assignment, reference, restriction and title recovery',path,locale,mobile?'mobile':'desktop')
     continue
    }
    if(visualOnly){
     await page.close()
     page=await ctx.newPage()
     page.setDefaultTimeout(8000)
     visualPage=page
     imageMode='held-reference'
     imageReads.length=0
     signingMode=signingOnly?'held-proof':'ready'
     signedBatches.length=0
     const url=origin+path+(signingOnly?'?reviewPage=2':'?fixture=visual')
     await visualEvidence?.start(page)
     await page.goto(url)
     const [compare,busy,score,error]=visualCopy[locale]
     const retryComparison=page.getByRole('button',{name:compare,exact:true})
     const compareBusy=page.getByRole('button',{name:busy,exact:true})
     const result=page.getByText(score+': 100%',{exact:true})
     const unavailable=page.getByRole('alert').filter({hasText:error})
     if(signingOnly){
      const row=page.getByText('Fictional evidence 1',{exact:true})
      const note=page.getByRole('alert').filter({hasText:signingCopy[locale]})
      const retryMedia=page.locator('main').getByRole('link',{name:retry,exact:true})
      const proofLink=page.locator('a[href*="'+proof+'"]')
      const healthyReference=row.locator('xpath=ancestor::li[1]').locator('a[href*="'+fast+'"]')
      await row.waitFor()
      await note.waitFor()
      await healthyReference.waitFor()
      assert.equal(await proofLink.count(),0)
      assert.equal(await retryComparison.count(),0)
      assert.ok(signedBatches.includes('proof')&&signedBatches.includes('reference'))
      assert.equal(await retryMedia.getAttribute('href'),path+'?reviewPage=2')
      signingMode='held-references'
      await tap(retryMedia)
      await note.waitFor()
      await proofLink.waitFor()
      assert.equal(await healthyReference.count(),0)
      assert.equal(await result.count(),0)
      signingMode='ready'
      imageMode='ready'
      await tap(retryMedia)
      await note.waitFor({state:'hidden'})
      await proofLink.waitFor()
      await healthyReference.waitFor()
      await result.waitFor()
      assert.equal(page.url(),url)
      assert.equal(writes,0)
      await visualEvidence?.finish(page)
      console.log('PASS page-two review survives independent private-link stalls and recovers',path,locale,mobile)
      continue
     }
     await compareBusy.waitFor()
     if(visualBefore){
      await assert.rejects(result.waitFor({timeout:1100}),{name:'TimeoutError'})
      assert.deepEqual(imageReads,[proof,slow])
      assert.equal(await compareBusy.isDisabled(),true)
      console.log('Reproduced held reference blocking a healthy comparison',path,locale,mobile)
      continue
     }
     await result.waitFor()
     await page.getByRole('status').getByText(partialVisualCopy[locale],{exact:true}).waitFor()
     assert.deepEqual(imageReads,[proof,slow,fast])
     imageMode='held-proof'
     await tap(retryComparison)
     await unavailable.waitFor()
     assert.equal(await result.count(),0)
     imageMode='missing-references'
     await tap(retryComparison)
     await unavailable.waitFor()
     assert.equal(await result.count(),0)
     imageMode='ready'
     await tap(retryComparison)
     await result.waitFor()
     assert.equal(await page.getByText(partialVisualCopy[locale],{exact:true}).count(),0)
     assert.equal(page.url(),url)
     assert.equal(writes,0)
     await visualEvidence?.finish(page)
     console.log('PASS image review recovers safely without automatic verification',path,locale,mobile)
     continue
    }
    await page.goto(origin+path)
    const evidence=page.getByText('Fictional evidence 1',{exact:true})
    await evidence.waitFor()
    if(moderationOnly){
     const form=evidence.locator('xpath=ancestor::li[1]').locator('form').first()
     const submit=form.locator('button[type="submit"]')
     const draft='Fixture decision after checking evidence.'
     await form.locator('select[name="status"]').selectOption('verified')
     await form.locator('textarea[name="reason"]').fill(draft)
     const previousWrites=writes
     await tap(submit)
     await form.getByRole('alert').getByText(promotionModerationCopy[locale].unknown,{exact:true}).waitFor()
     assert.equal(writes,previousWrites+1)
     assert.equal(await submit.isDisabled(),true)
     assert.equal(await form.locator('textarea').inputValue(),draft)
     assert.equal(await form.locator('select').inputValue(),'verified')
     assert.ok(modularAction?.endsWith('promotion-discipline/page.tsx#reviewEvidence'))
     await tap(form.getByRole('button',{name:promotionModerationCopy[locale].refresh,exact:true}))
     await evidence.waitFor()
     assert.equal(new URL(page.url()).pathname,path)
     assert.equal(writes,previousWrites+1)
     console.log('PASS uncertain review retains draft and requires same-portal read',path,locale,mobile?'mobile':'desktop')
     continue
    }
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
    const retryQueue=page.locator('main').getByRole('link',{name:retry,exact:true})
    assert.equal(await retryQueue.count(),1)
    await tap(retryQueue)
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
 visualEvidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
