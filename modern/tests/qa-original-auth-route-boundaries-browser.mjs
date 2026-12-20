import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39586'
const bundleUrl=origin+'/fixture.js'
const files=[
 'app/(auth)/login/admin/page.tsx','app/(auth)/login/administration/page.tsx',
 'app/(auth)/login/promotion/page.tsx','app/(auth)/login/[portal]/page.tsx',
 'app/(auth)/forgot-password/page.tsx','app/(auth)/verify-email/page.tsx',
 'app/(auth)/disabled/page.tsx','app/(auth)/unauthorized/page.tsx','app/q/[code]/page.tsx',
 'app/(app)/admin/release/page.tsx',
]
const plan=browserEvidencePlan({root,fixture:'original-public-auth-qr-route-boundaries',bundleUrl,tracked:files})
const mocks={
 'next/navigation':`export function redirect(path){window.destination=path;throw new Error('test redirect')}
  export function notFound(){window.destination='not-found';throw new Error('test not found')}`,
 'next/link':`export default function Link({children,prefetch,...props}){return <a {...props}>{children}</a>}`,
 '@/lib/server-locale':`export async function requestUiLocale(){return document.documentElement.lang}`,
 '@/components/auth/login-form':`export function LoginForm({portal}){return <output data-login-portal={portal}>{portal}</output>}`,
 '@/components/auth/forgot-password-form':`export default function ForgotPasswordForm({initialError}){return <div data-reset-message>{initialError}</div>}`,
 './verify-email-client':`export default function VerifyEmailClient(){return <output data-verification-flow>Verification component selected</output>}`,
 '@/lib/supabase/crew-server':`export async function createClient(){
 const mode=new URLSearchParams(location.search).get('mode')
 return {auth:{getUser:async()=>mode==='signed-out'?{data:{user:null},error:null}:{data:{user:{id:'fixture'}},error:null}},
  rpc(name,{p_code}){
   if(name!=='upt_resolve_qr_resource'||p_code!=='fixture-code')throw Error('wrong QR lookup')
   window.qrReads=(window.qrReads||0)+1;
   return {abortSignal:()=>Promise.resolve(mode==='unavailable'?{data:null,error:{status:503}}:{data:mode==='missing'?null:{route:'/inventory'},error:null})}
  }};
 }`,
}
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-route-inputs',setup(p){
  p.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'synthetic'}:null)
  p.onLoad({filter:/.*/,namespace:'synthetic'},({path})=>({contents:mocks[path],loader:'tsx',resolveDir:root}))
 }}],stdin:{resolveDir:root,loader:'tsx',contents:[
  'import {createRoot} from "react-dom/client"',
  ...files.map((file,i)=>'import Route'+i+' from "./'+file+'"'),
  'const routes=['+files.map((_,i)=>'Route'+i).join(',')+']',
  'const query=new URLSearchParams(location.search),path=location.pathname.split("/"),index=Number(query.get("fixture"))',
  'const props={params:Promise.resolve({portal:path.at(-1),code:path.at(-1)}),searchParams:Promise.resolve(Object.fromEntries(query))}',
  'Promise.resolve().then(()=>routes[index](props)).then(node=>createRoot(document.querySelector("#mount")).render(node)).catch(error=>{if(!window.destination)window.routeError=error.message})',
 ].join('\n')},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const configs=[
 ['/login/admin',0,{portal:'admin'}],['/login/administration',1,{portal:'administration'}],
 ['/login/promotion',2,{portal:'promotion'}],['/login/staff',3,{portal:'staff'}],
 ['/login/responsible',3,{portal:'responsible'}],['/login/no-role',3,{destination:'not-found'}],
 ['/forgot-password',4,{error:'invalid_or_expired'}],['/forgot-password',4,{error:'temporarily_unavailable'}],
 ['/forgot-password',4,{error:''}],['/verify-email',5,{verification:true}],
 ['/disabled',6,{link:'/login'}],['/unauthorized',7,{link:'/'}],
 ['/q/fixture-code',8,{mode:'unavailable'}],['/q/fixture-code',8,{mode:'signed-out',destination:'/login?next=/q/fixture-code'}],
 ['/q/fixture-code',8,{mode:'missing',destination:'/qr'}],['/q/fixture-code',8,{mode:'ready',destination:'/inventory'}],
 ['/admin/release',9,{destination:'/admin'}],
]
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(['nl','fr','en','de'].map(async locale=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    const unexpected=[],errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*',r=>{
     const href=r.request().url(),loc=new URL(href)
     if(href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(loc.origin===origin&&loc.pathname==='/favicon.ico')return r.fulfill({status:204})
     if(loc.origin===origin&&r.request().method()==='GET')return r.fulfill({contentType:'text/html; charset=utf-8',
      body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="mount"></div><script src="/fixture.js"></script>`})
     unexpected.push(href);return r.abort()
    })
    for(const [path,index,config] of configs){
     const search=new URLSearchParams({fixture:String(index),...(config.error?{error:config.error}:{}),...(config.mode?{mode:config.mode}:{})})
     await evidence?.start(page)
     await page.goto(origin+path+'?'+search)
     if(config.portal){
      await page.locator('[data-login-portal]').waitFor()
      assert.equal(await page.locator('[data-login-portal]').textContent(),config.portal)
     }else if(config.destination){
      await page.waitForFunction(()=>window.destination)
      assert.equal(await page.evaluate(()=>window.destination),config.destination)
      if(config.mode==='signed-out')assert.equal(await page.evaluate(()=>window.qrReads??0),0)
     }else if(config.verification){
      await page.locator('[data-verification-flow]').waitFor()
     }else if(config.link){
      const link=page.getByRole('link')
      await link.waitFor()
      assert.equal(await link.getAttribute('href'),config.link)
     }else if(config.mode==='unavailable'){
      await page.getByRole('alert').waitFor()
      assert.equal(await page.getByRole('link').getAttribute('href'),'/q/fixture-code')
      assert.equal(await page.evaluate(()=>window.qrReads),1)
     }else{
      const field=page.locator('[data-reset-message]')
      await field.waitFor({state:'attached'})
      const actual=await field.textContent()
      assert.equal(Boolean(actual.trim()),Boolean(config.error))
      if(locale!=='nl'&&actual)assert.doesNotMatch(actual,/^De herstel-link|^Aanmelden/)
     }
     assert.equal(await page.evaluate(()=>window.routeError),undefined)
     assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
     await evidence?.finish(page)
    }
    console.log('PASS original auth, account, QR and release boundaries',locale,mobile?'mobile':'desktop',configs.length)
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
