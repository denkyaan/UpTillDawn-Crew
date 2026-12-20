import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {encode as encodeActionValue} from '../../lib/migration/wire.ts'

const dbOrigin='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,dbOrigin,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',event='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),ex=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:ex,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:ex,expires_in:3600,user:actor}
const workplace='ae2331f8-a3ff-4072-9805-75289af461f6'
const nameBefore='Fixture original guest',nameAfter='Fixture updated guest'
const entryId='693ee24d-b568-4733-adc1-abdc6488adac'
const initial=()=>({id:entryId,event_id:event,name:nameBefore,entry_type:'guest',spots_total:2,spots_checked_in:1,
 notes:null,source:'manual',source_document_name:null,last_checked_in_at:null,arrival_notified_at:null})
const copy={
 nl:['Wijziging niet bevestigd','Status opnieuw ophalen','De gastenlijst kan verouderd zijn.'],
 en:['The change could not be confirmed','Refresh guest status','The guest list may be out of date.'],
 fr:['La modification','Actualiser le statut','La liste des invités peut être obsolète.'],
 de:['Die Änderung','Gästestatus aktualisieren','Die Gästeliste ist möglicherweise veraltet.'],
}
let site,mutations=[],entry=null,failRead=false
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,site).pathname
  if(path==='/api/migration/actions'&&req.method==='POST'){
   const action=req.headers['x-uptilldawn-action-hint']
   assert.ok(['update','remove'].some(operation=>action==='lib/actions/guestlist.ts#'+operation+'GuestlistEntry'))
   const chunks=[]
   for await(const chunk of req)chunks.push(chunk)
   const form=await new Request(site+path,{method:'POST',headers:req.headers,body:Buffer.concat(chunks)}).formData()
   assert.equal(form.get('_id'),action)
   assert.match(form.get('_args'),/\S/)
   const remove=action.includes('#remove')
   mutations.push(remove?'remove':'update')
   if(remove)entry=null
   else if(mutations.length>1)entry={...entry,name:nameAfter}
   res.statusCode=remove||mutations.length===1?409:200
   res.setHeader('content-type','application/json')
   res.end(JSON.stringify(res.statusCode===409?{code:'guestlist_change_unconfirmed',error:'Unconfirmed fixture'}:
    {value:encodeActionValue(undefined,new FormData()),refresh:true}))
   return
  }
  if(path.startsWith('/api/')){res.statusCode=404;res.end();return}
  const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
  const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
  res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream')
  res.end(await readFile(join(dist,asset)))
 }catch(error){res.statusCode=500;res.end(String(error))}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
site='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[warning,refresh,readFailed]]of Object.entries(copy))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   entry=initial();mutations=[];failRead=false
   const route='/guestlist?event='+event+'&workplace='+workplace
   const target=site+route
   const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,real_is_admin:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:site},{name:'uptilldawn-language',value:locale,url:site},{name:'uptilldawn-language-source',value:'account',url:site}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===site)return r.continue()
    if(loc.origin!==dbOrigin)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':site,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='event_guestlist_entries'&&loc.searchParams.get('is_active')){
     assert.equal(loc.searchParams.get('event_id'),'eq.'+event)
     if(failRead)return r.fulfill({status:503,headers,json:{message:'unavailable'}})
     headers['content-range']=entry?'0-0/1':'*/0'
     headers['access-control-expose-headers']='Content-Range'
    }
    assert.ok(method==='GET'||method==='HEAD'||loc.pathname.includes('/rpc/'),'no hosted write')
    let value=key==='upt_current_session_context'||key==='upt_current_profile'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     ['upt_is_admin','upt_is_approved','upt_can_manage_administration'].includes(key)?true:
     key==='upt_current_effective_role'?'admin':key==='upt_my_portal_assignments'?[{portal:'administration',role:'admin',approved:true,revoked_at:null}]:
     key==='events'?[{id:event,name:'Fixture event',status:'published',start_at:'2034-01-01T10:00:00Z',end_at:'2034-01-01T12:00:00Z'}]:
     key==='workplaces'?[{id:workplace,event_id:event,name:'Fixture event workplace',is_active:true}]:
     key==='event_guestlist_entries'?(entry?[entry]:[]):
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(value))value=value[0]??null
    return r.fulfill({json:value,headers})
   })

   const page=await ctx.newPage()
   page.setDefaultTimeout(11000)
   await page.goto(target,{waitUntil:'domcontentloaded'})
   const detail=page.locator('article details').filter({has:page.locator('input[name=name]')})
   await detail.locator('summary').click()
   const name=detail.locator('input[name=name]')
   const save=detail.locator('form').first().locator('button')
   const remove=detail.locator('form').last().locator('button')
   await name.fill(nameAfter)
   await save.click()
   await detail.getByRole('alert').waitFor()
   assert.equal(await save.isDisabled(),true)
   assert.equal(await remove.isDisabled(),true)
   assert.equal(await name.inputValue(),nameAfter)
   assert.deepEqual(mutations,['update'])
   assert.equal(page.url(),target)
   assert.ok((await detail.getByRole('alert').innerText()).includes(warning))
   failRead=true
   const check=detail.getByRole('button',{name:refresh,exact:true})
   await check.click()
   await detail.getByRole('alert').getByText(readFailed,{exact:false}).waitFor()
   assert.equal(await save.isDisabled(),true)
   assert.equal(await name.inputValue(),nameAfter)
   failRead=false
   await check.click()
   await detail.getByRole('alert').waitFor({state:'detached'})
   assert.deepEqual(mutations,['update'])
   await save.click()
   await page.getByText(nameAfter,{exact:true}).waitFor()
   assert.deepEqual(mutations,['update','update'])
   await remove.click()
   await detail.getByRole('alert').waitFor()
   assert.equal(await remove.isDisabled(),true)
   await check.click()
   await detail.waitFor({state:'detached'})
   assert.equal(page.url(),target)
   assert.deepEqual(mutations,['update','update','remove'])
   console.log('PASS guest management preserves the edit and reconciles removal without replay',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
