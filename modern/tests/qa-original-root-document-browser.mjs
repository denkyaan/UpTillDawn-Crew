import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
import {PRODUCT_COPY} from '../../lib/product-copy.ts'
const root=resolve(import.meta.dirname,'../..')
const target='app/layout.tsx',origin='http://127.0.0.1:39595',url=origin+'/fixture',bundleUrl=origin+'/fixture.js'
const plan=browserEvidencePlan({root,fixture:'original-local-root-document',bundleUrl,tracked:[target]})
const swaps={
 '@/lib/server-locale':`export {PRODUCT_COPY} from '@/lib/product-copy';export async function requestUiLocale(){return document.documentElement.lang}`,
 '@/components/auth/workspace-continuity':`export function WorkspaceContinuity(){return <i data-shell-part="workspace"/>}`,
 '@/components/lazy-client-bootstraps':`export function LazyPwaRegister(){return <i data-shell-part="pwa"/>}export function LazyLocaleSync(){return <i data-shell-part="locale"/>}`,
 '@/components/push-permission-prompt':`export function PushPermissionPrompt(){return <i data-shell-part="push"/>}`,
 '@/components/first-use-install-prompt':`export function FirstUseInstallPrompt(){return <i data-shell-part="install"/>}`,
 '@/components/theme-provider':`export function ThemeProvider({children,attribute,defaultTheme,enableSystem}){return <div data-theme={[attribute,defaultTheme,enableSystem].join(':')}>{children}</div>}`,
 '@/lib/providers':`export function AuthProvider({children}){return <div data-shell-part="auth">{children}</div>}`,
 '@/lib/admin-selection-context':`export function AdminSelectionProvider({children}){return <div data-shell-part="admin">{children}</div>}`,
 '@/components/ui/sonner':`export function Toaster(){return <i data-shell-part="toaster"/>}`,
 '@/components/save-success-toaster':`export function SaveSuccessToaster(){return <i data-shell-part="saved"/>}`,
}
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},loader:{'.css':'empty'},
 plugins:[{name:'synthetic-root-layout-providers',setup(p){
  p.onResolve({filter:/.*/},({path})=>Object.hasOwn(swaps,path)?{path,namespace:'synthetic'}:null)
  p.onLoad({filter:/.*/,namespace:'synthetic'},({path})=>({contents:swaps[path],loader:'tsx',resolveDir:root}))
 }}],stdin:{resolveDir:root,loader:'tsx',contents:`
  import {renderToStaticMarkup} from 'react-dom/server'
  import RootLayout,{generateMetadata,viewport} from './${target}'
  Promise.all([RootLayout({children:<article data-fixture-content>Fixture content</article>}),generateMetadata()])
   .then(([node,metadata])=>{window.result={markup:renderToStaticMarkup(node),metadata,viewport}});
 `},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(PRODUCT_COPY).map(async ([locale,copy])=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await evidence?.start(page)
    const unexpected=[],errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>{
     const href=r.request().url(),loc=new URL(href)
     if(href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(loc.origin===origin&&loc.pathname==='/favicon.ico')return r.fulfill({status:204})
     if(href===url&&r.request().method()==='GET')return r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="${locale}"><script src="/fixture.js"></script>`})
     unexpected.push(href);return r.abort()
    })
    await page.goto(url)
    await page.waitForFunction(()=>window.result,undefined,{timeout:5000})
    const results=await page.evaluate(()=>{
     const {markup,metadata,viewport}=window.result
     const dom=new DOMParser().parseFromString(markup,'text/html')
     return {locale:dom.documentElement.lang,theme:dom.querySelector('[data-theme]').getAttribute('data-theme'),
      order:[...dom.querySelectorAll('[data-shell-part]')].map(e=>e.getAttribute('data-shell-part')),
      content:dom.querySelector('[data-shell-part="auth"] [data-shell-part="admin"] [data-fixture-content]').textContent,
      description:metadata.description,openGraph:metadata.openGraph.description,appleTitle:metadata.appleWebApp.title,
      manifest:metadata.manifest,icons:metadata.icons,viewport}
    })
    assert.deepEqual(results,{locale,theme:'class:dark:true',order:['auth','admin','workspace','pwa','install','push','saved','locale','toaster'],
     content:'Fixture content',description:copy.description,openGraph:copy.description,appleTitle:copy.staffTitle,manifest:'/manifest.webmanifest',
     icons:{icon:'/up-till-dawn-mark.webp',apple:'/up-till-dawn-mark.webp'},
     viewport:{width:'device-width',initialScale:1,themeColor:'#050505',userScalable:true}})
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
    await evidence?.finish(page)
    console.log('PASS original root document metadata, accessibility and provider order',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
