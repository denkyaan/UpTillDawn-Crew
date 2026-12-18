import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'..')
const tracked=[
 'app/(auth)/login/admin/page.tsx','app/(auth)/login/administration/page.tsx','app/(auth)/login/promotion/page.tsx',
 'app/(auth)/login/[portal]/page.tsx','app/(auth)/forgot-password/page.tsx','app/(auth)/verify-email/page.tsx',
]
const port=39607,origin='http://127.0.0.1:'+port
const plan=browserEvidencePlan({root,fixture:'original-next-auth-entry-pages',tracked,bundleUrl:origin+'/fixture.js'})
const resetErrors={
 nl:'De herstel-link is ongeldig of verlopen. Vraag een nieuwe herstel-link aan.',
 fr:'Le lien de récupération est invalide ou expiré. Demandez-en un nouveau.',
 en:'The recovery link is invalid or expired. Request a new recovery link.',
 de:'Der Wiederherstellungslink ist ungültig oder abgelaufen. Fordere einen neuen Link an.',
}
const stubs={
 '@/lib/server-locale':`export const requestUiLocale=async()=>document.documentElement.lang`,
 'next/navigation':`export const notFound=()=>{throw Object.assign(Error('Missing route'),{fixtureStatus:404})}`,
 '@/components/auth/login-form':`export const LoginForm=({portal})=><main data-login={portal}/> `,
 '@/components/auth/forgot-password-form':`export default function Form({initialError}){return <main data-reset><output>{initialError}</output></main>}`,
 './verify-email-client':`import {use} from 'react';let resolve;const pending=new Promise(done=>{resolve=done});
 globalThis.fixtureOpenVerification=()=>resolve(true)
 export default function VerifyEmail(){use(pending);return <p data-email-verification/>}`,
 '@/components/ui/card':`export const Card=({children})=><section data-loading>{children}</section>
 export const CardContent=({children})=><div>{children}</div>`,
 'lucide-react':`export const Loader2=()=>null`,
}
const {outputFiles}=await build({
 outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 define:{'process.env.NODE_ENV':'"development"'},
 stdin:{sourcefile:'next-auth-entry-fixture.tsx',resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import Admin,{dynamic as a} from './${tracked[0]}'
 import Office,{dynamic as o} from './${tracked[1]}'
 import Promotion,{dynamic as p} from './${tracked[2]}'
 import Staff,{dynamic as s,dynamicParams,generateStaticParams} from './${tracked[3]}'
 import Forgot from './${tracked[4]}'
 import Verify from './${tracked[5]}'
 const target=location.pathname
 const root=createRoot(document.querySelector('#fixture'))
 async function renderEntry(){
  if([a,o,p,s].some(x=>x!=='force-static')||dynamicParams!==false)throw Error('wrong public route policy')
  const listing=generateStaticParams().map(item=>item.portal).join(',')
  if(listing!=='staff,responsible')throw Error('wrong allowed route list')
  if(target==='/login/admin')return <Admin/>
  if(target==='/login/administration')return <Office/>
  if(target==='/login/promotion')return <Promotion/>
  if(target.startsWith('/login/'))return await Staff({params:Promise.resolve({portal:target.split('/').at(-1)})})
  if(target==='/forgot-password')return await Forgot({searchParams:Promise.resolve(Object.fromEntries(new URLSearchParams(location.search)))})
  if(target==='/verify-email')return <Verify/>
  throw Error('unmapped route')
 }
 renderEntry().then(view=>root.render(view)).catch(error=>{
  if(error.fixtureStatus!==404)throw error
  root.render(<p data-not-found/>)
 })
 `},
 plugins:[{name:'auth-entry-children-boundary',setup(builder){
  builder.onResolve({filter:/^(?:@\/|next\/navigation$|lucide-react$|\.\/verify-email-client$)/},args=>args.path in stubs?
   {path:args.path,namespace:'synthetic'}:null)
  builder.onLoad({filter:/.*/,namespace:'synthetic'},args=>({loader:'tsx',contents:stubs[args.path],resolveDir:root}))
 }}],
})
const bundle=outputFiles.find(file=>file.path.endsWith('.js')).contents
const evidence=plan.track(outputFiles)
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(bundle)}
 const {pathname,searchParams}=new URL(req.url,origin)
 if(!/^\/(?:login\/[a-z]+|forgot-password|verify-email)$/.test(pathname)){
  res.statusCode=404;return res.end()
 }
 const locale=searchParams.get('locale')
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><html lang="'+(['nl','fr','en','de'].includes(locale)?locale:'nl')+'"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="fixture"></div><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ['nl','fr','en','de'])await Promise.all([false,true].map(async mobile=>{
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   let unexpected=0
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   await ctx.route('**/*',request=>{
    if(new URL(request.request().url()).origin===origin&&request.request().method()==='GET')return request.continue()
    unexpected++;return request.abort()
   })
   const p=await ctx.newPage();p.setDefaultTimeout(7500)
   await evidence?.start(p)
   const open=path=>p.goto(origin+path+(path.includes('?')?'&':'?')+'locale='+locale)
   for(const portal of ['admin','administration','promotion','staff','responsible']){
    await open('/login/'+portal)
    await p.locator('[data-login="'+portal+'"]').waitFor({state:'attached'})
    assert.equal(await p.locator('[data-login]').count(),1)
   }
   await open('/login/unavailable')
   await p.locator('[data-not-found]').waitFor({state:'attached'})
   assert.equal(await p.locator('[data-login]').count(),0)
   await open('/forgot-password?error=other')
   await p.locator('[data-reset]').waitFor({state:'attached'})
   assert.equal(await p.locator('output').textContent(),'')
   await open('/forgot-password?error=invalid_or_expired')
   await p.locator('[data-reset]').waitFor({state:'attached'})
   assert.equal(await p.locator('output').textContent(),resetErrors[locale])
   await open('/verify-email')
   await p.locator('[data-loading]').waitFor({state:'attached'})
   assert.equal(await p.locator('[data-email-verification]').count(),0)
   await p.evaluate(()=>window.fixtureOpenVerification())
   await p.locator('[data-email-verification]').waitFor({state:'attached'})
   assert.equal(await p.locator('[data-loading]').count(),0)
   assert.equal(unexpected,0)
   await evidence?.finish(p)
   console.log('PASS original Next entry wrappers',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
