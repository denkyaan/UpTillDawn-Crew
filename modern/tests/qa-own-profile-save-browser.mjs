import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const db='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,db,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='e14bc031-134c-4a81-a7b1-319cd46fbd37',workplace='41c1d478-d738-4648-8824-f9ccf21ca701'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const translations={
 nl:['De profielgegevens zijn opgeslagen','Het is niet bevestigd','Profiel opnieuw laden'],
 fr:['Les données du profil ont été enregistrées','L’enregistrement de la modification n’a pas pu être confirmé','Recharger le profil'],
 en:['Your profile details were saved','It was not possible to confirm','Reload profile'],
 de:['Deine Profildaten wurden gespeichert','Es konnte nicht bestätigt werden','Profil neu laden'],
}
// Shard long deliberate deadlines across locales without dropping any
// checks from the default run or overwriting another shard's receipts.
const requestedLocale=process.env.UPT_PROFILE_LOCALE
assert.ok(requestedLocale===undefined||Object.hasOwn(translations,requestedLocale),'UNKNOWN_PROFILE_FIXTURE_LOCALE')
const testLocales=Object.entries(translations).filter(([locale])=>requestedLocale===undefined||locale===requestedLocale)
const uploadUnconfirmed={nl:'De foto-upload is niet bevestigd',en:'The photo upload was not confirmed',fr:'L’envoi de la photo n’a pas été confirmé',de:'Das Hochladen des Fotos wurde nicht bestätigt'}
const readRetry={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
const stallBefore=process.env.UPT_PROFILE_STALL_BEFORE==='1'
const stallOnly=stallBefore||process.env.UPT_PROFILE_STALL_ONLY==='1'
const readOnly=process.env.UPT_PROFILE_READ_ONLY==='1'
const completionOnly=process.env.UPT_PROFILE_COMPLETION_ONLY==='1'
const receiptOnly=process.env.UPT_PROFILE_RECEIPT_ONLY==='1'
const receiptBefore=process.env.UPT_PROFILE_RECEIPT_BEFORE==='1'
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mMAAQAABQABDQottAAAAABJRU5ErkJggg==','base64')
const original=actorId+'/old.png', concurrent=actorId+'/from-another-device.png'
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const profilePaths=['/settings','/portals/promotion/profile','/portals/administration/profile']
const profileEvidence=['1','all'].includes(process.env.UPT_LOCAL_ROUTE_SOURCE_MAP)?new Map(profilePaths.map((path,i)=>[path,builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'profile-routed-read-recovery-'+(i+1)+(requestedLocale?'-'+requestedLocale:''),
 tracked:['app/(app)'+path+'/page.tsx'],
})])):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const old=process.env.UPT_PROFILE_SAVE_BEFORE==='1'
 for(const [locale,[partial,uncertain,reload]] of testLocales){
  await Promise.all((old?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let storedPhoto=original,mode='preference',storedName='Fixture Person',deleted=[],updates=[],uploaded=[],failedRead='',adminProfile=false
    const media=new Set([original,concurrent]),signedReads=[],workplaceReads=[],preferenceWrites=[]
    let holdOptions=false
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,DELETE,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==db)return r.fulfill({status:404,json:{}})
     const respond=(status,json)=>r.fulfill({status,json,headers})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(key==='upt_profile_workplace_options'){
      workplaceReads.push(holdOptions)
      if(holdOptions)return
     }
     if(key===failedRead)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if(loc.pathname.startsWith('/storage/v1/object/')){
      const storage=decodeURIComponent(loc.pathname)
      if(storage.startsWith('/storage/v1/object/sign/profile-photos/')){
       const requested=storage.split('/profile-photos/')[1]
       if(method==='POST'){
        signedReads.push(requested)
        return media.has(requested)?respond(200,{signedURL:'/object/sign/profile-photos/'+requested+'?token=fixture'}):respond(404,{message:'missing'})
       }
       if(method==='GET')return r.fulfill({status:media.has(requested)?200:404,contentType:'image/png',body:png,headers})
      }
      if(storage.startsWith('/storage/v1/object/profile-photos/')&&method==='POST'){
       const path=storage.split('/profile-photos/')[1]
       assert.ok(path.startsWith(actorId+'/')&&path.endsWith('.png'))
       uploaded.push(path);media.add(path)
       if(mode==='upload-stall')return
       return respond(200,{Key:'profile-photos/'+path,Id:'loopback'})
      }
      if(storage==='/storage/v1/object/profile-photos'&&method==='DELETE'){
       for(const path of r.request().postDataJSON().prefixes){deleted.push(path);media.delete(path)}
       return respond(200,[])
      }
     }
     if(key==='upt_update_own_profile'){
      const body=r.request().postDataJSON()
      updates.push(body)
      if(mode==='rejected')return respond(400,{code:'P0001',message:'PRIVATE validation rejection'})
      storedName=body.p_full_name
      if(body.p_profile_photo_path){
       assert.ok(media.has(body.p_profile_photo_path),'PROFILE_REF_MUST_EXIST_AT_COMMIT')
       storedPhoto=body.p_profile_photo_path
      }
      if(mode==='stall')return
      if(mode==='uncertain')return respond(503,{code:'PGRST000',message:'PRIVATE diagnostic after profile commit'})
      return respond(200,mode==='update-receipt'?{status:'processing'}:null)
     }
     if(key==='upt_set_own_workplace_preference'){
      preferenceWrites.push(r.request().postDataJSON())
      if(mode==='preference-stall')return
      if(mode==='preference')return respond(400,{code:'P0001',message:'PRIVATE preference rejected'})
      if(mode==='preference-receipt')return respond(200,{status:'processing'})
     }
     const profile={id:actorId,email:actor.email,full_name:storedName,home_address:'Fixture Street 42',phone_number:'0400000000',
      date_of_birth:'1994-01-01',national_register_number:'00000000000',iban:'BE00000000000000',profile_photo_url:storedPhoto}
     let json=key==='upt_current_session_context'?[{...profile,role:adminProfile?'admin':'staff',effective_role:adminProfile?'admin':'staff',approved:true,account_blocked:false,is_owner:false,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      key==='upt_is_admin'?adminProfile:key==='upt_current_is_owner'?false:
      key==='upt_can_manage_administration'?true:
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null},{portal:'promotion',role:'promoter',approved:true,revoked_at:null},{portal:'events',role:'event_staff',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='upt_own_profile_details'?[profile]:
      key==='upt_own_workplace_preference'?workplace:
      key==='upt_profile_workplace_options'?[{id:workplace,name:'Fixture post'}]:
      key==='upt_current_profile_completion'?(mode==='completion-invalid'?[{required:false,completed:false}]:[{required:true,completed:true}]):
      key==='upt_set_own_workplace_preference'?null:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return respond(200,json)
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(16000)
    const goto=url=>page.goto(origin+url,{waitUntil:'domcontentloaded'}),touch=button=>mobile?button.tap():button.click()
    const form=page.locator('form').filter({has:page.locator('input[name=photo]')})
    const save=form.locator('button:not([type=button])').last()
    const photo=form.locator('input[name=photo]')
    const loadPhoto=()=>photo.setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png})
    const notice=form.locator('[data-profile-save-recovery]')
    if(receiptOnly){
     for(const path of profilePaths)for(const [state,expected,message] of [
      ['update-receipt','uncertain',uncertain],['preference-receipt','partial',partial],
     ]){
      mode=state
      await goto(path+'?source=profile')
      const name=form.locator('input[name=name]')
      const submitted='Fixture '+state
      await name.fill(submitted)
      await loadPhoto()
      const before=updates.length,previousPreferences=preferenceWrites.length
      await touch(save)
      if(receiptBefore){
       await form.getByRole('status').last().filter({hasText:/Profiel opgeslagen|Profile saved|Profil enregistré|Profil gespeichert/i}).waitFor()
       assert.equal(await notice.count(),0)
       assert.equal(updates.length,before+1)
       assert.equal(preferenceWrites.length,previousPreferences+1)
       console.log('REPRO submitted result shown as saved without confirmation',state,path,locale,mobile?'mobile':'desktop')
       continue
      }
      await notice.getByRole('alert').filter({hasText:message}).waitFor()
      assert.equal(await notice.getAttribute('data-profile-save-recovery'),expected)
      assert.equal(await save.isDisabled(),true)
      const attempted=updates.at(-1).p_profile_photo_path
      assert.equal(storedPhoto,attempted)
      assert.ok(media.has(attempted))
      assert.deepEqual(deleted,[])
      assert.equal(updates.length,before+1)
      assert.equal(preferenceWrites.length,previousPreferences+(state==='update-receipt'?0:1))
      mode='success'
      await touch(notice.getByRole('button',{name:reload,exact:true}))
      await photo.waitFor()
      assert.equal(await name.inputValue(),submitted)
      assert.equal(updates.length,before+1)
      assert.equal(preferenceWrites.length,previousPreferences+(state==='update-receipt'?0:1))
      assert.equal(page.url(),origin+path+'?source=profile')
      console.log('PASS profile verifies exact receipt without replay, unintended next write or lost photo',state,path,locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(stallOnly){
     await page.clock.install()
     const evidence=profileEvidence?.get('/settings')
     await evidence?.start(page)
     for(const [state,path,expected,message] of [
      ['stall','/settings','uncertain',uncertain],
      ['preference-stall','/portals/administration/profile','partial',partial],
     ]){
      mode=state
      await goto(path+'?source=profile')
      await loadPhoto()
      const before=updates.length
      await touch(save)
      for(let i=0;i<80&&updates.length===before;i++)await page.waitForTimeout(25)
      assert.equal(updates.length,before+1)
      if(state==='preference-stall'){
       await page.waitForTimeout(200)
      }
      await page.clock.fastForward(31000)
      if(stallBefore){
       assert.equal(await save.isDisabled(),true)
       assert.equal(await notice.count(),0)
       assert.equal(updates.length,before+1)
       assert.deepEqual(deleted,[])
       console.log('Reproduced profile save blocked by an unresponsive request',state,locale,mobile?'mobile':'desktop')
       continue
      }
      await notice.getByRole('alert').filter({hasText:message}).waitFor()
      assert.equal(await notice.getAttribute('data-profile-save-recovery'),expected)
      assert.equal(await save.isDisabled(),true)
      assert.equal(storedPhoto,uploaded.at(-1))
      assert.ok(media.has(storedPhoto))
      assert.deepEqual(deleted,[])
      await touch(notice.getByRole('button',{name:reload,exact:true}))
      await photo.waitFor()
      assert.equal(updates.length,before+1)
      assert.equal(page.url(),origin+path+'?source=profile')
      console.log('PASS profile save recovers without repeating a write or losing the photo',state,locale,mobile?'mobile':'desktop')
     }
     mode='upload-stall'
     await goto('/settings?source=profile')
     const priorUploads=uploaded.length,priorUpdates=updates.length,priorPhoto=storedPhoto
     await loadPhoto()
     await touch(save)
     for(let i=0;i<80&&uploaded.length===priorUploads;i++)await page.waitForTimeout(25)
     assert.equal(uploaded.length,priorUploads+1)
     await page.clock.fastForward(31000)
     if(stallBefore){
      assert.equal(await save.isDisabled(),true)
      console.log('Reproduced profile save blocked by an unresponsive photo upload',locale,mobile?'mobile':'desktop')
     }else{
      await form.getByRole('status').filter({hasText:uploadUnconfirmed[locale]}).waitFor()
      assert.equal(await save.isEnabled(),true)
      assert.equal(await photo.evaluate(input=>input.files.length),1)
      console.log('PASS photo upload timeout keeps the selected photo and does not change the profile',locale,mobile?'mobile':'desktop')
     }
     assert.equal(updates.length,priorUpdates)
     assert.equal(storedPhoto,priorPhoto)
     assert.deepEqual(deleted,[])
     if(!stallBefore)await evidence?.finish(page)
     return
    }
    if(completionOnly){
     for(const path of profilePaths){
      mode='completion-invalid'
      const before=updates.length
      await goto(path+'?source=profile')
      await loadPhoto()
      await touch(save)
      await notice.getByRole('alert').filter({hasText:partial}).waitFor()
      assert.equal(await notice.getAttribute('data-profile-save-recovery'),'partial')
      assert.equal(await save.isDisabled(),true)
      assert.equal(updates.length,before+1)
      assert.ok(media.has(storedPhoto))
      assert.deepEqual(deleted,[])
      mode='success'
      await touch(notice.getByRole('button',{name:reload,exact:true}))
      await photo.waitFor()
      assert.equal(updates.length,before+1)
      assert.equal(page.url(),origin+path+'?source=profile')
      console.log('PASS inconsistent profile completion requires recovery',path,locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(!old){
     for(const path of profilePaths){
      const evidence=profileEvidence?.get(path)
      const url=path+'?source=profile'
      await evidence?.start(page)
      for(const [key,reason] of [['upt_own_profile_details','profile'],['upt_own_workplace_preference','workplace'],['upt_profile_workplace_options','workplace']]){
       failedRead=key
       await goto(url)
       const warning=page.locator('[data-profile-read-feedback="'+reason+'"]')
       await warning.getByRole('alert').waitFor()
       assert.equal(await form.count(),0)
       assert.doesNotMatch(await warning.textContent(),/PRIVATE diagnostic/)
       failedRead=''
       await touch(warning.getByRole('link',{name:readRetry[locale],exact:true}))
       await photo.waitFor()
       assert.equal(await form.locator('select[name="preferred_workplace"]').inputValue(),workplace)
       assert.equal(page.url(),origin+url)
       assert.deepEqual(updates,[])
       assert.deepEqual(uploaded,[])
       assert.deepEqual(deleted,[])
      }
      holdOptions=true
      const prior=workplaceReads.length
      await goto(url)
      const delayed=page.locator('[data-profile-read-feedback="workplace"]')
      await delayed.getByRole('alert').waitFor({timeout:9_000})
      const language=page.locator('main select').filter({has:page.locator('option[value="de"]')})
      assert.equal(await language.isEnabled(),true)
      assert.equal(await language.inputValue(),locale)
      assert.equal(await form.count(),0)
      assert.deepEqual(workplaceReads.slice(prior),[true])
      holdOptions=false
      await touch(delayed.getByRole('link',{name:readRetry[locale],exact:true}))
      await photo.waitFor()
      assert.equal(await form.locator('select[name="preferred_workplace"]').inputValue(),workplace)
      assert.equal(page.url(),origin+url)
      assert.deepEqual(workplaceReads.slice(prior),[true,false])
      assert.deepEqual(updates,[])
      assert.deepEqual(uploaded,[])
      assert.deepEqual(deleted,[])
      await evidence?.finish(page)
     }
     adminProfile=true
     holdOptions=true
     const prior=workplaceReads.length
     failedRead=''
     await goto('/settings')
     await photo.waitFor()
     assert.equal(await form.locator('select[name="preferred_workplace"]').count(),0)
     assert.equal(await page.locator('[data-profile-read-feedback]').count(),0)
     assert.deepEqual(updates,[])
     assert.equal(workplaceReads.length,prior)
     adminProfile=false
     holdOptions=false
     failedRead=''
     console.log('PASS profile/workplace read recovery in all three profile routes',locale,mobile?'mobile':'desktop')
     if(readOnly)return
    }
    await goto('/settings')
    await loadPhoto()
    await touch(save)
    if(old){
     await page.waitForFunction(()=>document.querySelector('form:has(input[name=photo]) [role=status]')?.textContent?.includes('Werkplekvoorkeur opslaan mislukt'))
     assert.equal(updates.length,1)
     assert.equal(storedPhoto,uploaded[0])
     assert.equal(deleted.includes(storedPhoto),true)
     assert.equal(media.has(storedPhoto),false)
     console.log('Reproduced prior profile pointing to deleted photo after later preference failure')
     return
    }
    await notice.getByRole('alert').filter({hasText:partial}).waitFor()
    assert.equal(await notice.getAttribute('data-profile-save-recovery'),'partial')
    assert.equal(await save.isDisabled(),true)
    assert.equal(storedPhoto,uploaded[0]);assert.equal(media.has(storedPhoto),true)
    assert.deepEqual(deleted,[])
    const beforeReload=updates.length
    await touch(notice.getByRole('button',{name:reload,exact:true}))
    await photo.waitFor()
    assert.equal(page.url(),origin+'/settings')
    assert.equal(updates.length,beforeReload)
    assert.ok(signedReads.includes(uploaded[0]))

    mode='uncertain'
    await goto('/portals/administration/profile')
    await loadPhoto()
    await touch(save)
    await notice.getByRole('alert').filter({hasText:uncertain}).waitFor()
    assert.equal(await notice.getAttribute('data-profile-save-recovery'),'uncertain')
    assert.equal(await save.isDisabled(),true)
    assert.equal(storedPhoto,uploaded[1]);assert.equal(media.has(storedPhoto),true)
    assert.deepEqual(deleted,[])
    const beforeOfficeReload=updates.length
    await touch(notice.getByRole('button',{name:reload,exact:true}))
    await photo.waitFor()
    assert.equal(page.url(),origin+'/portals/administration/profile')
    assert.equal(updates.length,beforeOfficeReload)
    assert.ok(signedReads.includes(uploaded[1]))

    mode='success'
    storedPhoto=concurrent
    await form.locator('input[name=phone]').fill('0400000001')
    await touch(save)
    await form.locator('[role=status]').waitFor()
    assert.equal(updates.length,beforeOfficeReload+1)
    assert.equal(Object.hasOwn(updates.at(-1),'p_profile_photo_path'),false)
    assert.equal(storedPhoto,concurrent)
    assert.deepEqual(deleted,[])
    mode='rejected'
    await goto('/settings')
    await loadPhoto()
    await touch(save)
    await form.locator('[role=status]').waitFor()
    assert.equal(await notice.count(),0)
    assert.equal(await save.isEnabled(),true)
    assert.equal(storedPhoto,concurrent)
    assert.equal(media.has(concurrent),true)
    assert.deepEqual(deleted,[uploaded[2]])
    assert.ok(!media.has(uploaded[2]))
    console.log(locale,mobile?'mobile':'desktop','profile photo survived partial and uncertain save, same-page reload, newer photo preserved, explicit rejection editable')
   }finally{await ctx.close()}
  }))
  if(old)break
 }
 if(stallOnly){if(!stallBefore)profileEvidence?.get('/settings')?.write()}else if(!completionOnly)for(const evidence of profileEvidence?.values()??[])evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
