import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

let origin
const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d', shiftId='22712aba-2273-4ad0-9c0f-d0e828eb86e2', workplaceId='20894b90-415e-4e06-9b9c-38405d9e2764'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const copies={nl:['Vervallen openstaande facturen op deze pagina','Volgende'],fr:['Factures impayées échues sur cette page','Suivant'],en:['Overdue unpaid invoices on this page','Next'],de:['Überfällige unbezahlte Rechnungen auf dieser Seite','Weiter']}
 const g=(i)=>'635fed14-00f9-4add-ae55-'+String(i).padStart(12,'0')
 const records=Array.from({length:51},(_,i)=>({id:g(i+1),kind:'sales_invoice',status:i<50?'paid':'issued',gross_amount:10,currency:'EUR',due_date:'2025-01-01',issue_date:'2024-12-01',document_number:'INVOICE-FIXTURE-'+(i+1)}))
 for(const [locale,[invoice,next]] of Object.entries(copies))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let writes=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST'){
     const body=r.request().postDataJSON(); assert.equal(body.id,'external-services');return r.fulfill({status:200,json:{value:[]}})
    }
    if(method==='POST'&&loc.pathname.startsWith('/api/'))writes++
    if(loc.origin!==database){console.error('UNMAPPED',loc.pathname,loc.search,r.request().postData());return r.fulfill({status:404,json:{}})}
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='admin_financial_documents'&&loc.searchParams.get('select')?.includes('document_number,currency,issue_date')?records.slice(Number(loc.searchParams.get('offset'))||0,(Number(loc.searchParams.get('offset'))||0)+50):[]
    if(key==='admin_financial_documents'&&json.length){headers['content-range']=json.length>1?'0-49/51':'50-50/51';headers['access-control-expose-headers']='content-range'}
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage(), invoices='/portals/administration/modules/invoices'
   page.setDefaultTimeout(7500)
   await page.goto(origin+invoices+'?invoiceSort=issued_desc',{waitUntil:'domcontentloaded'})
   await page.getByText(invoice+': 0',{exact:true}).waitFor()
   const nextLink=page.getByRole('link',{name:next,exact:true})
   await nextLink.waitFor()
   await (mobile?nextLink.tap():nextLink.click())
   await page.getByText(invoice+': 1',{exact:true}).waitFor()
   assert.match(page.url(),/invoicePage=2/)
   assert.equal(writes,0)
   console.log('PASS Office invoice counts explicitly describe current page',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
