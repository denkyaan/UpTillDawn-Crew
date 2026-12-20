import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {decode,encode as encodeWire} from '../../lib/migration/wire.ts'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {megaOperationsResponse} from '../src/api/native-mega-operations-actions.ts'

let origin
const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', one='41c1d478-d738-4648-8824-f9ccf21ca701'
const two='d4e22682-f91f-4d6e-85ea-677123ef9161'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const record=(id,name)=>({id,name,status:'published',start_at:new Date(Date.now()-3600000).toISOString(),end_at:new Date(Date.now()+3600000).toISOString()})
const events=[record(one,'Synthetic Alpha'),record(two,'Synthetic Beta')]
const workplace='6cebaa98-4a05-4d49-a0ac-5dd31f8afbed'
const locales=['nl','en','fr','de']
const thresholdLabel={nl:'Voorraaddrempel',en:'Stock threshold',fr:'Seuil de stock',de:'Bestandsschwelle'}
const rateLabel={nl:'Werkgeversfactor',en:'Employer cost multiplier',fr:'Coefficient de coût employeur',de:'Arbeitgeber-Kostenfaktor'}
const rateInputs=['user_id','hourly_rate','employer_multiplier','effective_from','notes']
const articleInputs=['title','category','event_id','workplace_id','body','offline_critical']
const workplaceEventHelp={
 nl:'Een gekozen werkplek bepaalt het evenement.',
 en:'A selected workplace sets the event.',
 fr:'Le poste choisi détermine l’événement.',
 de:'Der gewählte Arbeitsplatz bestimmt die Veranstaltung.',
}
const articleSubmit={nl:'Artikel publiceren',en:'Publish article',fr:'Publier l’article',de:'Artikel veröffentlichen'}
const assetWrite=process.env.UPT_PLATFORM_ASSET_WRITE_ONLY==='1'
const assetAction='lib/actions/platform.ts#updateAssetMetadata'
const assetInputs=['asset_code','barcode','serial_number','location_label','maintenance_due_at','reorder_threshold','unit_cost','asset_notes']
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'platform-belgian-maintenance-clock',
 tracked:['components/admin/platform-workspace.tsx','components/admin/asset-maintenance-field.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})

 for(const locale of locales){
  await Promise.all([false,true].map(async mobile=>{
   const ctx=await browser.newContext({locale,timezoneId:mobile?'America/New_York':'UTC',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    const unexpectedWrites=[],articleAttempts=[],assetWrites=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin===origin&&loc.pathname==='/api/migration/actions'){
      assert.equal(method,'POST')
      if(assetWrite){
       assert.equal(r.request().headers()['x-uptilldawn-action-hint'],assetAction)
       const actorRow={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}
       const db={auth:{getUser:async()=>({data:{user:actor},error:null})},rpc(name,args){
        const result=name==='upt_current_session_context'?{data:[actorRow],error:null}:
         name==='upt_is_admin'?{data:true,error:null}:{data:null,error:null}
        if(name==='upt_update_inventory_asset_form')assetWrites.push(args)
        else assert.ok(['upt_current_session_context','upt_is_admin'].includes(name),name)
        const q=Promise.resolve(result)
        return Object.assign(q,{retry(){return q},abortSignal(){return q}})
       }}
       const result=await megaOperationsResponse(new Request(loc,{method:'POST',
        headers:{Origin:origin,'Content-Type':r.request().headers()['content-type']},body:r.request().postDataBuffer()}),db,assetAction)
       return r.fulfill({status:result.status,body:await result.text(),contentType:'application/json'})
      }
      assert.equal(r.request().headers()['x-uptilldawn-action-hint'],'lib/actions/platform.ts#createKnowledgeArticle')
      const data=await new Response(r.request().postDataBuffer(),{headers:{'content-type':r.request().headers()['content-type']}}).formData()
      const [input]=decode(JSON.parse(data.get('_args')),data)
      const title=input.get('title'),body=input.get('body')
      articleAttempts.push({title,body})
      if(!String(title||'').trim()||!String(body||'').trim())
       return r.fulfill({status:422,json:{code:'platform_operation_rejected',error:'Synthetic rejected input'}})
      return r.fulfill({json:{value:encodeWire({saved:true},new FormData()),refresh:true}})
     }
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(['PATCH','PUT','DELETE'].includes(method)||(method==='POST'&&(!loc.pathname.includes('/rpc/')||key==='upt_update_inventory_asset_form')))unexpectedWrites.push(key)
     let json=key==='upt_current_session_context'?[{id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='inventory_items'?[{id:'218ee511-fb10-4474-a4fd-bd91c91d31f7',event_id:two,workplace_id:workplace,name:'Synthetic Mixer',maintenance_due_at:'2026-12-19T23:30:00Z',available_quantity:1,total_quantity:1,reorder_threshold:0}]:
      key==='planning_recommendations'?[{id:'98d25261-18b5-48ec-993c-e106bff10564',event_id:two,workplace_id:workplace,role_name:'Fixture Capacity',scheduled_start:'2026-12-19T23:30:00Z',score:75,reasons:[]}]:
      key==='workplaces'?[{id:workplace,event_id:two,name:'Fixture post B'}]:
      key==='events'?events:
      []
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(7500)
    await page.clock.setFixedTime(new Date('2026-12-19T23:30:00Z'))
    await evidence?.start(page)
    for(const path of ['/admin/platform','/portals/administration/modules/settings?platform=1']){
     await page.goto(origin+path,{waitUntil:'domcontentloaded'})
     const panel=page.locator('details').filter({hasText:'Synthetic Mixer'})
     const item=panel.locator('summary')
     await item.click()
     const field=panel.locator('input[name="maintenance_due_at"]')
     assert.equal(await field.inputValue(),'2026-12-20T00:30')
     const rateForm=page.locator('form').filter({has:page.locator('input[name="hourly_rate"]')})
     const articleForm=page.locator('form').filter({has:page.locator('textarea[name="body"]')})
     for(const [section,names] of [[panel,assetInputs],[rateForm,rateInputs],[articleForm,articleInputs]])for(const name of names){
      const input=section.locator('[name="'+name+'"]')
      const id=await input.getAttribute('id'),description=await input.getAttribute('aria-describedby')
      assert.ok(id&&description,name+' must have a persistent label and help')
      assert.ok((await section.locator('label[for="'+id+'"]').innerText()).trim())
      assert.ok((await section.locator('[id="'+description+'"]').innerText()).trim())
     }
     if(assetWrite){
      const assetForm=panel.locator('form')
      const assetCode=assetForm.locator('[name=asset_code]')
      const reorder=assetForm.locator('[name=reorder_threshold]')
      const button=assetForm.locator('button[type=submit]')
      const writesBefore=assetWrites.length
      await assetCode.fill('  Fixture asset  ')
      await reorder.fill('2')
      await field.fill('2026-10-25T02:30')
      await assetForm.locator('[name=maintenance_occurrence]').selectOption('later')
      await assetForm.evaluate(form=>{
       const duplicate=document.createElement('input')
       duplicate.name='reorder_threshold';duplicate.type='hidden';duplicate.value='9';duplicate.dataset.fixtureDuplicate='1'
       form.append(duplicate)
      })
      const rejected=page.waitForResponse(r=>r.url().includes('/api/migration/actions')&&r.status()===422)
      await (mobile?button.tap():button.click())
      await rejected
      const rejectedCopy={
       nl:'De instelling is geweigerd.',en:'The setting was rejected.',
       fr:'Le paramètre a été refusé.',de:'Die Einstellung wurde abgelehnt.',
      }
      await assetForm.getByRole('alert').filter({hasText:rejectedCopy[locale]}).waitFor()
      assert.equal(assetWrites.length,writesBefore)
      assert.equal(await assetCode.inputValue(),'  Fixture asset  ')
      await assetForm.locator('[data-fixture-duplicate]').evaluate(node=>node.remove())
      const accepted=page.waitForResponse(r=>r.url().includes('/api/migration/actions')&&r.status()===200)
      await (mobile?button.tap():button.click())
      await accepted
      await assetForm.getByRole('status').waitFor()
      assert.equal(assetWrites.length,writesBefore+1)
      assert.equal(assetWrites.at(-1).p_asset_code,'Fixture asset')
      assert.equal(assetWrites.at(-1).p_reorder_threshold,2)
      assert.equal(assetWrites.at(-1).p_maintenance_due_at,'2026-10-25T01:30:00.000Z')
      assert.equal(page.url(),origin+path)
      await evidence?.finish(page)
      if(path==='/admin/platform')await evidence?.start(page)
      continue
     }
     assert.equal(await articleForm.getByRole('button',{name:articleSubmit[locale],exact:true}).count(),1)
     assert.equal(await articleForm.locator('[name="event_id"]').inputValue(),'')
     assert.equal(await articleForm.locator('[name="workplace_id"]').inputValue(),'')
     const workplaceSelect=articleForm.locator('[name="workplace_id"]')
     const workplaceHelp=await workplaceSelect.getAttribute('aria-describedby')
     assert.ok((await articleForm.locator('[id="'+workplaceHelp+'"]').innerText()).startsWith(workplaceEventHelp[locale]))
     assert.equal(await workplaceSelect.locator('option[value="'+workplace+'"]').innerText(),'Synthetic Beta — Fixture post B')
     assert.equal(await articleForm.locator('[name="offline_critical"]').isChecked(),false)
     const [rejected,saved]={
      nl:['De instelling is geweigerd.','Wijziging bevestigd.'],
      en:['The setting was rejected.','Change confirmed.'],
      fr:['Le paramètre a été refusé.','Modification confirmée.'],
      de:['Die Einstellung wurde abgelehnt.','Änderung bestätigt.'],
     }[locale]
     const title=articleForm.locator('input[name="title"]')
     const body=articleForm.locator('textarea[name="body"]')
     const publish=articleForm.getByRole('button',{name:articleSubmit[locale],exact:true})
     const attempts=articleAttempts.length
     await title.fill('   ')
     await body.fill('Synthetic instructions remain in the form.')
     await (mobile?publish.tap():publish.click())
     await articleForm.getByRole('alert').filter({hasText:rejected}).waitFor()
     assert.equal(await body.inputValue(),'Synthetic instructions remain in the form.')
     assert.equal(await publish.isEnabled(),true)
     await title.fill('Synthetic knowledge article')
     await (mobile?publish.tap():publish.click())
     await articleForm.getByRole('status').filter({hasText:saved}).waitFor()
     assert.equal(await body.inputValue(),'')
     assert.deepEqual(articleAttempts.slice(attempts),[
      {title:'   ',body:'Synthetic instructions remain in the form.'},
      {title:'Synthetic knowledge article',body:'Synthetic instructions remain in the form.'},
     ])

     assert.equal(await rateForm.getByLabel(rateLabel[locale],{exact:true}).inputValue(),'1')
     assert.equal(await rateForm.locator('[name=effective_from]').inputValue(),'2026-12-20','effective date follows the Belgian business day')
     const threshold=panel.getByLabel(thresholdLabel[locale],{exact:true})
     assert.equal(await threshold.inputValue(),'0','a zero threshold is valid')

     const recommendation=page.locator('time[datetime="2026-12-19T23:30:00Z"]')
     assert.match(await recommendation.innerText(),/00:30/)
     await field.fill('2026-03-29T02:30')
     assert.equal(await field.evaluate(e=>e.validity.valid),false)
     await field.fill('2026-10-25T02:30')
     const choice=panel.locator('select[name="maintenance_occurrence"]')
     await choice.waitFor()
     assert.equal(await choice.evaluate(e=>e.validity.valid),false)
     await choice.selectOption('later')
     assert.deepEqual(await panel.locator('form').evaluate(form=>{const values=new FormData(form);return [form.checkValidity(),values.get('maintenance_due_at'),values.get('maintenance_occurrence')]}),[true,'2026-10-25T02:30','later'])
     await field.fill('2026-07-20T00:30')
     assert.equal(await choice.count(),0)
     assert.equal(await field.evaluate(e=>e.validity.valid),true)
     assert.equal(page.url(),origin+path)
     await evidence?.finish(page)
     if(path==='/admin/platform')await evidence?.start(page)
    }
    assert.deepEqual(unexpectedWrites,[])
    console.log(JSON.stringify(assetWrite?{locale,mobile,portals:2,ambiguousAssetWriteBlocked:true,correctedWrites:assetWrites.length}:{locale,mobile,portals:2,winterRollOver:true,springGapRejected:true,autumnChoice:true,localOnly:true}))
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
