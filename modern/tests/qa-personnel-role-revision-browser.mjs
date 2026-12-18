/** Mounted role editor with a signed, disposable role snapshot and actual native handler. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {megaPeopleResponse} from '../src/api/native-mega-people-actions.ts'
import {personnelRoleRecoveryCopy} from '../../lib/personnel-role-revision.ts'

const dbOrigin='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,dbOrigin,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='41c1d478-d738-4648-8824-f9ccf21ca701'
const personId='41c1d478-d738-4648-8824-f9ccf21ca702'
const actor={id:actorId,email:'admin@fixture.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,email:actor.email,verified_email:actor.email}
const person={id:personId,role:'staff',approved:true,account_blocked:false,full_name:'Synthetic colleague',email:'colleague@fixture.invalid'}
const rev1='2026-12-13T08:18:00.111111+00:00',rev2='2026-12-13T08:18:00.111112+00:00',rev3='2026-12-13T08:18:00.111113+00:00'
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const action='lib/actions/personnel-dual-roles.ts#savePersonnelRoleSlot'
const mime={html:'text/html',js:'application/javascript',css:'text/css',json:'application/json'}
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname
 const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
 try{res.setHeader('content-type',mime[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(dist,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const routes={admin:'/personnel?user='+personId,administration:'/portals/administration/personnel?view=approvals&user='+personId}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const matrix=Object.entries(personnelRoleRecoveryCopy).flatMap(([locale,copy])=>[false,true].flatMap(mobile=>Object.entries(routes).map(([workspace,path])=>({locale,copy,mobile,workspace,path}))))
 async function check({locale,copy,mobile,workspace,path}){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
    {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let readMode='incomplete',row={user_id:personId,role_one:'staff',role_two:null,updated_at:rev1}
   const saves=[],pageErrors=[]
   let returnConfirmedReceipt=true
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS',
    'access-control-expose-headers':'Content-Range,Retry-After'}
   await ctx.route('**/*',async r=>{
    const incoming=r.request(),url=new URL(incoming.url()),key=url.pathname.split('/').at(-1)
    if(url.origin===origin){
     if(url.pathname==='/api/migration/actions'&&incoming.method()==='POST'){
      assert.equal(incoming.headers()['x-uptilldawn-action-hint'],action)
      const request=new Request(incoming.url(),{method:'POST',headers:{...incoming.headers(),origin},body:incoming.postDataBuffer()})
      const response=await megaPeopleResponse(request,{
       auth:{getUser:async()=>({data:{user:actor},error:null})},
       rpc:async(name,args)=>{
        if(name==='upt_current_session_context')return {data:[profile],error:null}
        assert.equal(name,'upt_admin_set_personnel_roles_if_current')
        assert.equal(args.p_user,personId)
        saves.push(args)
        if(args.p_expected_updated_at!==row.updated_at)return {data:null,error:{code:'40001'}}
        row={...row,role_one:args.p_role_one,role_two:args.p_role_two,updated_at:rev3}
        return {data:returnConfirmedReceipt?{roleOne:row.role_one,roleTwo:row.role_two}:null,error:null}
       },
      },action)
      return r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})
     }
     if(!url.pathname.startsWith('/api'))return r.continue()
     return r.fulfill({status:404,json:{}})
    }
    if(url.origin!==dbOrigin)return r.abort()
    if(incoming.method()==='OPTIONS')return r.fulfill({status:204,headers})
    const data=url.pathname==='/auth/v1/user'?actor:
     key==='upt_current_session_context'?[profile]:
     key==='upt_admin_personnel_details_v2'?[person]:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_current_profile_completion'?[{completed:true,required:false}]:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_personnel_role_slots'?[row]:[]
    const range=Array.isArray(data)?data.length?'0-'+(data.length-1)+'/'+data.length:'*/0':'*/0'
    return r.fulfill({status:200,json:data,headers:{...headers,'content-range':key==='upt_personnel_role_slots'&&readMode==='incomplete'?'0-0/2':range}})
   })
   const page=await ctx.newPage()
   page.on('pageerror',error=>pageErrors.push(error.message))
   page.setDefaultTimeout(16000)
   await page.goto(origin+path)
   const card=page.locator('article').filter({hasText:'Synthetic colleague'})
   await page.getByText(copy.unavailable,{exact:true}).waitFor()
   assert.equal(await card.locator('form').count(),0,'incomplete role reads must not expose stale forms')
   readMode='complete'
   await page.getByRole('link',{name:copy.reload,exact:true}).click()
   const first=card.locator('form').filter({has:page.locator('input[name=save_slot][value="1"]')})
   const second=card.locator('form').filter({has:page.locator('input[name=save_slot][value="2"]')})
   await first.locator('select').waitFor()
   assert.equal(await first.locator('input[name=roles_revision]').getAttribute('value'),rev1)
   row={...row,role_two:'promotion',updated_at:rev2}
   await first.locator('select').selectOption('responsible_lead')
   await first.getByRole('button').click()
   await first.getByText(copy.stale,{exact:true}).waitFor()
   assert.ok(await first.getByRole('button').isDisabled())
   assert.ok(await second.getByRole('button').isDisabled())
   assert.deepEqual(saves,[{p_user:personId,p_role_one:'responsible_lead',p_role_two:null,p_confirm_head:false,p_save_slot:1,p_expected_updated_at:rev1}])
   assert.equal(row.role_two,'promotion')
   assert.equal(page.url(),origin+path)
   await first.getByRole('link',{name:copy.reload,exact:true}).click()
   await first.locator('select').waitFor()
   assert.equal(await first.locator('input[name=roles_revision]').getAttribute('value'),rev2)
   assert.equal(await second.locator('select').inputValue(),'promotion')
   returnConfirmedReceipt=false
   await first.locator('select').selectOption('responsible_lead')
   await first.getByRole('button').click()
   await first.getByText(copy.unconfirmed,{exact:true}).waitFor()
   assert.ok(await first.getByRole('button').isDisabled())
   assert.ok(await second.getByRole('button').isDisabled())
   assert.equal(page.url(),origin+path)
   assert.equal(saves.length,2)
   assert.equal(saves[1].p_expected_updated_at,rev2)
   returnConfirmedReceipt=true
   await first.getByRole('link',{name:copy.reload,exact:true}).click()
   await first.locator('select').waitFor()
   assert.equal(await first.locator('select').inputValue(),'responsible_lead','review sees the already-saved role without a replay')
   assert.equal(saves.length,2)
   await first.locator('select').selectOption('staff')
   await first.getByRole('button').click()
   await page.waitForURL(u=>u.searchParams.get('feedback')==='roles_saved')
   assert.equal(new URL(page.url()).pathname,path.split('?')[0])
   assert.equal(row.role_two,'promotion')
   assert.equal(saves.length,3)
   assert.equal(saves[2].p_expected_updated_at,rev3)
   assert.deepEqual(pageErrors,[])
   console.log('PASS role revision: incomplete read, stale or uncertain save, same-portal reload, confirmed save',workspace,locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 // Each case owns its context and simulated database rows. Bound the lanes
 // so slower runners are not saturated and drain both before teardown.
 for(let i=0;i<matrix.length;i+=2){
  const results=await Promise.allSettled(matrix.slice(i,i+2).map(check))
  const failure=results.find(result=>result.status==='rejected')
  if(failure)throw failure.reason
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
