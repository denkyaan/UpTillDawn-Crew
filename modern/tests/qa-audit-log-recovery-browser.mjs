import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const before=process.env.UPT_AUDIT_DEADLINE_BEFORE==='1'
const actorId='635fed14-00f9-4add-ae55-000000000001'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Synthetic crew',verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_in:3600,expires_at,user:actor}
const row={id:'635fed14-00f9-4add-ae55-000000000002',actor_id:actorId,action:'fixture_action',entity_type:'fixture_record',entity_id:null,metadata:{state:'synthetic'},created_at:'2034-01-02T15:05:00Z'}
const copy={
 nl:['Het wijzigingslog kon tijdelijk niet worden geladen.','Sommige namen van gebruikers zijn tijdelijk niet beschikbaar.','Nog geen auditregels beschikbaar.','Opnieuw proberen'],
 fr:['Le journal des modifications est temporairement indisponible.','Certains noms d’utilisateurs sont temporairement indisponibles.','Aucune entrée dans le journal.','Réessayer'],
 en:['The change log is temporarily unavailable.','Some user names are temporarily unavailable.','No audit entries yet.','Try again'],
 de:['Das Änderungsprotokoll ist vorübergehend nicht verfügbar.','Einige Benutzernamen sind vorübergehend nicht verfügbar.','Noch keine Protokolleinträge vorhanden.','Erneut versuchen'],
}
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const target=origin+'/audit',evidence=builtBrowserChunkEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,
 fixture:'audit-log-read-recovery',tracked:['app/(app)/audit/page.tsx']})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const locales=before?Object.entries(copy).slice(0,1):Object.entries(copy)
 const verify=async ([locale,[unavailable,namesUnavailable,empty,retry]])=>Promise.all((before?[false]:[false,true]).map(async mobile=>{
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let fault='',calls={logs:0,names:0,writes:0}
   const known={'upt_current_session_context':[profile],'upt_is_admin':true,'upt_can_manage_administration':true,upt_chat_unread_total:0,upt_notification_badge_count:0}
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(!['GET','HEAD'].includes(method)&&!(key in known))calls.writes++
    if(key==='upt_audit_logs'){
     calls.logs++
     assert.equal(loc.searchParams.get('limit'),'250')
     if(fault==='slow-logs')return
     if(fault==='logs-error')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     return r.fulfill({status:200,json:fault==='empty'?[]:[row],headers})
    }
    if(key==='upt_visible_operational_profiles'){
     calls.names++
     if(fault==='slow-names')return
     return r.fulfill({status:200,json:[profile],headers})
    }
    let json=loc.pathname==='/auth/v1/user'?actor:known[key]??[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const p=await ctx.newPage();p.setDefaultTimeout(13_000)
   const tap=target=>mobile?target.tap():target.click()
   const goto=()=>p.goto(target,{waitUntil:'domcontentloaded'})
   const app=p.getByText('fixture_action',{exact:true})
   const error=p.locator('[data-audit-read-recovery]'),nameRecovery=p.locator('[data-audit-names-recovery]')
   if(before){
    fault='logs-error'
    await goto()
    await p.getByText('Auditlog kon tijdelijk niet volledig worden geladen.').waitFor()
    await p.getByText(empty).waitFor()
    assert.equal(await p.getByRole('link',{name:retry,exact:true}).count(),0)
    console.log('Reproduced unavailable audit logs incorrectly displayed as empty')
    return
   }
   await evidence?.start(p)
   for(const failure of ['logs-error','slow-logs']){
    fault=failure;calls={logs:0,names:0,writes:0}
    await goto()
    await error.getByText(unavailable,{exact:true}).waitFor()
    assert.equal(await p.locator('[data-audit-empty]').count(),0)
    assert.equal(await p.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
    assert.deepEqual(calls,{logs:1,names:0,writes:0})
    const link=error.getByRole('link',{name:retry,exact:true})
    assert.equal(await link.getAttribute('href'),'/audit')
    fault=''
    await tap(link)
    await app.waitFor()
    assert.equal(p.url(),target)
    assert.equal(calls.writes,0)
   }
   fault='slow-names';calls={logs:0,names:0,writes:0}
   await goto()
   await app.waitFor()
   await nameRecovery.getByText(namesUnavailable,{exact:true}).waitFor()
   assert.deepEqual(calls,{logs:1,names:1,writes:0})
   fault=''
   await tap(nameRecovery.getByRole('link',{name:retry,exact:true}))
   await p.getByRole('cell',{name:profile.full_name,exact:true}).waitFor()
   assert.equal(await nameRecovery.count(),0)
   assert.equal(p.url(),target)
   fault='empty';calls={logs:0,names:0,writes:0}
   await goto()
   await p.locator('[data-audit-empty]').getByText(empty,{exact:true}).waitFor()
   assert.equal(await error.count(),0)
   assert.deepEqual(calls,{logs:1,names:0,writes:0})
   await evidence?.finish(p)
   console.log('PASS audit error, timeout, optional names and real empty state',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }))
 for(let from=0;from<locales.length;from+=2)await Promise.all(locales.slice(from,from+2).map(verify))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
