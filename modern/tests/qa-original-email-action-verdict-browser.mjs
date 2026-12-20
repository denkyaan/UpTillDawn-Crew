import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
let bundle
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){
  res.setHeader('content-type','text/javascript; charset=utf-8')
  return res.end(bundle)
 }
 if(!['/forgot-password','/verify-email'].includes(req.url)){res.statusCode=404;return res.end()}
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><html lang="nl"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root,fixture:'original-email-action-verdict',bundleUrl:origin+'/fixture.js',
 tracked:['components/auth/forgot-password-form.tsx','app/(auth)/verify-email/verify-email-client.tsx']})
let browser
try{
 const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,
  bundle:true,jsx:'automatic',write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'},
  alias:{'@':root,'next/link':resolve(root,'modern/src/compat/link.tsx'),'next/image':resolve(root,'modern/src/compat/image.tsx'),
   'next/navigation':resolve(root,'modern/src/compat/navigation.ts'),'react-router-dom':resolve(root,'modern/node_modules/react-router-dom'),
   react:resolve(root,'node_modules/react'),'react-dom':resolve(root,'node_modules/react-dom')},
  stdin:{resolveDir:root,loader:'tsx',contents:`
   import {createRoot} from 'react-dom/client'
   import {BrowserRouter} from 'react-router-dom'
   import Forgot from './components/auth/forgot-password-form'
   import Verify from './app/(auth)/verify-email/verify-email-client'
   createRoot(document.querySelector('main')).render(<BrowserRouter>{location.pathname==='/forgot-password'?<Forgot/>:<Verify/>}</BrowserRouter>)
  `},plugins:[{name:'synthetic-email-acknowledgements',setup(b){
   b.onResolve({filter:/^@\/lib\/actions\/auth$/},()=>({path:'auth-fixture',namespace:'fixture'}))
   b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
    export const forgotPassword=body=>window.fixtureReceipt(body.get('email'))
    export const resendVerificationEmail=body=>window.fixtureReceipt(body.get('email'))
   `}))
  }}]})
 bundle=outputFiles.find(f=>f.path.endsWith('.js')).contents
 const evidence=plan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const mobile of [false,true])for(const [path,failure,success] of [
  ['/forgot-password','De herstelmail kon niet worden verstuurd. Probeer het later opnieuw.','Controleer je e-mail'],
  ['/verify-email','De verificatiemail kon niet worden verstuurd. Probeer opnieuw.','Verificatiemail verzonden. Controleer je inbox.'],
 ]){
  const page=await browser.newPage({locale:'nl',viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   let external=0
   await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(external++,r.abort()))
   await page.addInitScript(()=>{
    window.attempts=[]
    window.fixtureReceipt=async email=>{
     window.attempts.push(email)
     if(window.attempts.length===1)return {}
     if(window.attempts.length===2)throw Error('fixture transport disconnected')
     return {success:true}
    }
   })
   await evidence?.start(page)
   await page.goto(origin+path)
   const email=page.locator('input[name=email]'),submit=page.locator('button[type=submit]')
   const address='synthetic@example.invalid'
   await email.fill(address)
   for(let i=1;i<=2;i++){
    await (mobile?submit.tap():submit.click())
    await page.waitForFunction(attempt=>window.attempts.length===attempt,i)
    await page.getByRole('alert').getByText(failure,{exact:true}).waitFor({timeout:2000})
    await page.locator('button[type=submit]:enabled').waitFor({timeout:2000})
    assert.equal(await email.inputValue(),address)
    assert.equal(await submit.isEnabled(),true)
    assert.equal(page.url(),origin+path)
    assert.deepEqual(await page.evaluate(()=>window.attempts),Array(i).fill(address))
   }
   await (mobile?submit.tap():submit.click())
   await page.getByText(success,{exact:typeof success==='string'}).first().waitFor()
   assert.deepEqual(await page.evaluate(()=>window.attempts),Array(3).fill(address))
   assert.equal(external,0)
   await evidence?.finish(page)
   console.log('PASS missing and rejected email responses remain recoverable',path,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
