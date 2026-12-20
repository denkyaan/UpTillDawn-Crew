// Exercise the real shared topbar with synthetic portal and user context.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
let bundle
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});return res.end(bundle)}
 if(req.url==='/up-till-dawn-mark.webp'){res.writeHead(204);return res.end()}
 res.writeHead(200,{'Content-Type':'text/html'}).end('<meta name="viewport" content="width=device-width"><style>.hidden{display:none}@media(min-width:640px){.sm\\:inline{display:inline}.sm\\:hidden{display:none}}</style><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const substitutes={
 'next/navigation':'export const usePathname=()=>location.pathname',
 'next/link':'import React from "react";export default function Link({prefetch,...props}){return React.createElement("a",props)}',
 'next/image':'import React from "react";export default function Image({priority,...props}){return React.createElement("img",props)}',
 '@/lib/providers':'export const useAuth=()=>({roles:["admin"],isAdmin:true});export const useDisplayName=(fallback)=>fallback??"Personeel"',
 '@/lib/actions/auth':'export const signOut=async()=>window.calls.push("logout")',
 '@/lib/push-client':'if(new URLSearchParams(location.search).has("missing-push-chunk"))throw Error("Fixture: lazy push chunk unavailable");export const disablePushNotifications=async()=>window.calls.push("push-off")',
}
let browser
try{
 const evidence=browserEvidencePlan({root,fixture:'topbar-localization',bundleUrl:origin+'/fixture.js',tracked:['components/layout/topbar.tsx']})
 const {outputFiles}=await build({absWorkingDir:root,bundle:true,write:false,jsx:'automatic',outfile:'fixture.js',...evidence.buildOptions,
  stdin:{resolveDir:root,loader:'tsx',contents:`import {createRoot} from 'react-dom/client';import {Topbar} from './components/layout/topbar';window.calls=[];createRoot(document.querySelector('main')).render(<Topbar locale={new URLSearchParams(location.search).get('locale')} notificationMissed={2}/>)`},
  plugins:[{name:'topbar-fixtures',setup(p){p.onResolve({filter:/.*/},({path})=>Object.hasOwn(substitutes,path)?{path,namespace:'fixture'}:null);p.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:substitutes[path],resolveDir:root}))}}],
 })
 bundle=outputFiles.find(f=>!f.path.endsWith('.map')).contents
 const coverage=evidence.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const words={nl:['Meldingen','Profiel','Uitloggen','Beheerder','Administratie','Promotie'],en:['Notifications','Profile','Sign out','Administrator','Administration','Promotion'],fr:['Notifications','Profil','Se déconnecter','Administrateur','Administration','Promotion'],de:['Benachrichtigungen','Profil','Abmelden','Administrator','Verwaltung','Promotion']}
 const portals=[['/admin','/notifications','/settings'],['/portals/administration','/portals/administration/modules/notifications','/portals/administration/profile'],['/portals/promotion','/portals/promotion/notifications','/portals/promotion/profile']]
 for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
  const page=await context.newPage();page.setDefaultTimeout(8000)
  for(const [locale,[notifications,profile,logout,...roles]] of Object.entries(words))for(const [[route,notices,settings],role] of portals.map((p,i)=>[p,roles[i]])){
   await coverage?.start(page)
   await page.goto(origin+route+'?locale='+locale,{waitUntil:'domcontentloaded',timeout:12000})
   const link=page.getByRole('link',{name:notifications,exact:true})
   await link.waitFor()
   assert.equal(await link.getAttribute('href'),notices)
   assert.equal(await link.textContent().then(s=>s.trim().endsWith('2')),true)
   if(!mobile){
    const profileLink=page.getByRole('link',{name:profile,exact:true})
    assert.equal(await profileLink.getAttribute('href'),settings)
    assert.equal(await page.getByText(' · '+role,{exact:false}).count(),1)
   }
   const button=page.getByRole('button',{name:logout,exact:true})
   await (mobile?button.tap():button.click())
   await page.waitForFunction(()=>window.calls.length===2)
   assert.deepEqual(await page.evaluate(()=>window.calls),['push-off','logout'])
   await coverage?.finish(page)
  }
  await coverage?.start(page)
  await page.goto(origin+'/admin?locale=nl&missing-push-chunk=1',{waitUntil:'domcontentloaded',timeout:12000})
  const logout=page.getByRole('button',{name:'Uitloggen',exact:true})
  await (mobile?logout.tap():logout.click())
  await page.waitForFunction(()=>window.calls.includes('logout'))
  assert.deepEqual(await page.evaluate(()=>window.calls),['logout'])
  await coverage?.finish(page)
  await context.close()
 }
 coverage?.write()
 console.log('PASS 24 localized topbar layouts, same-portal links and logout, plus 2 unavailable push chunk checks')
}finally{await browser?.close();await new Promise(r=>server.close(r))}
