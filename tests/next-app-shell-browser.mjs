import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'..')
const port=39611,origin='http://127.0.0.1:'+port
const plan=browserEvidencePlan({root,fixture:'original-next-app-shell',bundleUrl:origin+'/fixture.js',
 tracked:['app/layout.tsx','app/manifest.ts','components/theme-provider.tsx']})
const quietChildren=new Set([
 '@/components/auth/workspace-continuity','@/components/lazy-client-bootstraps','@/components/push-permission-prompt',
 '@/components/first-use-install-prompt','@/lib/providers','@/lib/admin-selection-context',
 '@/components/ui/sonner','@/components/save-success-toaster','./globals.css',
])
const {outputFiles}=await build({
 outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 stdin:{sourcefile:'next-app-shell-fixture.tsx',resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {useTheme} from 'next-themes'
 import Layout,{generateMetadata,viewport} from './app/layout'
 import pwaManifest from './app/manifest'
 function Content(){
  const {resolvedTheme,setTheme}=useTheme()
  return <main><output id="theme">{resolvedTheme}</output>
   <button onClick={()=>setTheme('light')}>Fixture light</button>
   <button onClick={()=>setTheme('dark')}>Fixture dark</button></main>
 }
 async function start(){
  const [documentRoot,metadata,manifest]=await Promise.all([Layout({children:<Content/>}),generateMetadata(),pwaManifest()])
  globalThis.fixtureShell={metadata,manifest,viewport}
  createRoot(document).render(documentRoot)
 }
 void start().catch(error=>{globalThis.fixtureShellError=String(error)})
 `},
 plugins:[{name:'original-shell-external-boundaries',setup(builder){
  builder.onResolve({filter:/.*/},args=>{
   if(args.path==='@/lib/server-locale')return {path:args.path,namespace:'shell-locale'}
   if(quietChildren.has(args.path))return {path:args.path,namespace:'shell-children'}
  })
  builder.onLoad({filter:/.*/,namespace:'shell-locale'},()=>({resolveDir:root,contents:
   "export {PRODUCT_COPY} from './lib/product-copy.ts'; export const requestUiLocale=async()=>new URLSearchParams(location.search).get('locale');"}))
  builder.onLoad({filter:/.*/,namespace:'shell-children'},()=>({contents:
   `export const AuthProvider=({children})=>children,AdminSelectionProvider=AuthProvider;
    export const WorkspaceContinuity=()=>null,LazyPwaRegister=WorkspaceContinuity,LazyLocaleSync=WorkspaceContinuity,
    PushPermissionPrompt=WorkspaceContinuity,FirstUseInstallPrompt=WorkspaceContinuity,Toaster=WorkspaceContinuity,SaveSuccessToaster=WorkspaceContinuity;`}))
 }}],
})
const evidence=plan.track(outputFiles)
const bundle=outputFiles.find(file=>file.path.endsWith('.js')).contents
const server=createServer((req,res)=>{
 if(req.method!=='GET'){res.statusCode=405;return res.end()}
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(bundle)}
 if(new URL(req.url,origin).pathname!=='/'){res.statusCode=404;return res.end()}
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><script defer src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
const copy={
 nl:['Crew- en personeelsbeheer voor Up Till Dawn-evenementen.','UP TILL DAWN PERSONEELSBEHEER','UP TILL DAWN Personeel'],
 fr:['Gestion des équipes et du personnel pour les événements Up Till Dawn.','UP TILL DAWN GESTION DU PERSONNEL','UP TILL DAWN Personnel'],
 en:['Crew and staff management for Up Till Dawn events.','UP TILL DAWN CREW MANAGEMENT','UP TILL DAWN Staff'],
 de:['Crew- und Personalverwaltung für Up Till Dawn Veranstaltungen.','UP TILL DAWN PERSONALVERWALTUNG','UP TILL DAWN Personal'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[description,manifestName,staffTitle]] of Object.entries(copy))await Promise.all([false,true].map(async mobile=>{
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   let unexpected=0
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   await ctx.route('**/*',r=>{
    if(new URL(r.request().url()).origin===origin&&r.request().method()==='GET')return r.continue()
    unexpected++;return r.abort()
   })
   const p=await ctx.newPage();p.setDefaultTimeout(7500)
   const errors=[]
   p.on('pageerror',e=>errors.push(String(e)))
   const checkTheme=async theme=>{
    await p.waitForFunction(t=>document.querySelector('#theme')?.textContent===t&&document.documentElement.classList.contains(t),theme)
    assert.equal(await p.locator('html').getAttribute('lang'),locale)
   }
   await evidence?.start(p)
   await p.goto(origin+'/?locale='+locale)
   await checkTheme('dark')
   const info=await p.evaluate(()=>window.fixtureShell)
   assert.equal(info.metadata.description,description)
   assert.equal(info.metadata.openGraph.description,description)
   assert.equal(info.metadata.appleWebApp.title,staffTitle)
   assert.equal(info.metadata.manifest,'/manifest.webmanifest')
   assert.equal(info.manifest.lang,locale)
   assert.equal(info.manifest.name,manifestName)
   assert.equal(info.manifest.start_url,'/')
   assert.equal(info.manifest.scope,'/')
   assert.equal(info.manifest.display,'standalone')
   assert.equal(info.viewport.userScalable,true)
   await p.getByRole('button',{name:'Fixture light',exact:true}).click()
   await checkTheme('light')
   await p.reload()
   await checkTheme('light')
   await p.getByRole('button',{name:'Fixture dark',exact:true}).click()
   await checkTheme('dark')
   assert.deepEqual(errors,[])
   assert.equal(unexpected,0)
   await evidence?.finish(p)
   console.log('PASS original Next app shell',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
