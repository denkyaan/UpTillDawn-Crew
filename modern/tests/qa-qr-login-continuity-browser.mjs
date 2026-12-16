import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39591',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'qr-login-continuity',tracked:['components/auth/return-after-login.tsx','lib/qr-login-continuity.ts'],bundleUrl})
const mocks={
 'next/link':'export default function Link({prefetch,...props}){return <a {...props}/>}',
 'next/image':'export default function Image({priority,...props}){return <img {...props}/>}',
 'next/navigation':'export const usePathname=()=>location.pathname; export const useRouter=()=>({replace:path=>location.replace(path)})',
 '@/components/language-switcher':'export function LanguageSwitcher(){return null}',
 '@/lib/ui-translation-runtime':'export const translateRuntimeUi=value=>value',
}
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import LoginPage from './app/(auth)/login/page'
 import {LoginForm} from './components/auth/login-form'
 import {ReturnAfterLogin} from './components/auth/return-after-login'
 import {QR_LOGIN_RETURN,qrLoginPreference} from './lib/qr-login-continuity'
 const path=location.pathname
 const root=createRoot(document.querySelector('main'))
 if(path==='/login')root.render(<LoginPage/>)
 else if(path.startsWith('/login/'))root.render(<LoginForm portal={path.split('/').at(-1)}/>)
 else if(path==='/workplaces'||path==='/portals/administration'){root.render(<ReturnAfterLogin/>)}
 else if(path.startsWith('/q/')){
  const entry=new URLSearchParams(location.search).get('entry')
  if(entry){
   const value=qrLoginPreference(path)
   if(entry==='middleware')document.cookie=QR_LOGIN_RETURN+'='+encodeURIComponent(value)+';Path=/;Max-Age=300;SameSite=Lax'
   else sessionStorage.setItem(QR_LOGIN_RETURN,value)
   location.replace('/login')
  }else root.render(<h1>Fixture resource</h1>)
 }
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'mock-login-edges',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'fixture'}:undefined)
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:mocks[path],loader:'jsx',resolveDir:root}))
 }}],
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=plan.track(outputFiles)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const locale of ['nl','en','fr','de'])for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(5000)
   const target='/q/crew-fixture',log=[],errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    if(url.pathname==='/bundle.js')return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(url.pathname.endsWith('.jpeg'))return route.fulfill({status:204})
    if(url.pathname==='/api/auth/portal-login'){
     log.push(route.request().postData())
     return route.fulfill({contentType:'application/json',body:JSON.stringify({success:true,redirectTo:'/workplaces'})})
    }
    return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
   })
   await evidence?.start(page)
   await page.goto(origin+target+'?entry='+(mobile?'middleware':'main'))
   await page.waitForURL(origin+'/login')
   const option=page.locator('a[href="/login/staff"]')
   const click=button=>mobile?button.tap():button.click()
   await click(option)
   await page.waitForURL(origin+'/login/staff')
   await click(page.getByRole('button',{name:'Open inlogmenu'}))
   const responsible=page.locator('a[href="/login/responsible"]')
   await click(responsible)
   await page.waitForURL(origin+'/login/responsible')
   await page.locator('input[name="email"]').fill('fixture@example.invalid')
   await page.locator('input[name="password"]').fill('fixture-only-password')
   await click(page.locator('button[type="submit"]'))
   await page.waitForURL(origin+target)
   await page.getByRole('heading',{name:'Fixture resource'}).waitFor()
   assert.equal(log.length,1)
   assert.doesNotMatch(log[0],/name="next"/)
   assert.equal(await page.evaluate(()=>sessionStorage.getItem('uptilldawn-qr-return')),null)
   assert.ok(!(await page.evaluate(()=>document.cookie)).includes('uptilldawn-qr-return='))
   assert.deepEqual(errors,[])
   await evidence?.finish(page)
   await page.evaluate(target=>sessionStorage.setItem('uptilldawn-qr-return',Date.now()+':'+target),target)
   await page.goto(origin+'/portals/administration')
   await page.waitForFunction(()=>sessionStorage.getItem('uptilldawn-qr-return')===null)
   assert.equal(page.url(),origin+'/portals/administration')
   console.log('PASS',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
