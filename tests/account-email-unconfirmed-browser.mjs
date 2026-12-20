import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const copy={
 nl:'Verzending niet bevestigd. Controleer je inbox en spammap voordat je opnieuw probeert.',
 fr:'Envoi non confirmé. Vérifiez votre boîte de réception et les courriers indésirables avant de réessayer.',
 en:'Sending was not confirmed. Check your inbox and spam folder before trying again.',
 de:'Der Versand wurde nicht bestätigt. Prüfe deinen Posteingang und Spam-Ordner, bevor du es erneut versuchst.',
}
const stubs={
 'next/link':'export default function Link(props){return <a {...props}/>}',
 'next/image':'export default function Image({priority,...props}){return <img {...props}/>}',
 'next/navigation':'export function useSearchParams(){return new URLSearchParams(location.search)}',
 '@/lib/actions/auth':`
 async function submit(form){
  globalThis.deliveries=(globalThis.deliveries??0)+1
  if(form.get('email')!=='fixture@example.test')throw Error('Missing fixture email')
  if(globalThis.deliveries===1){
   await new Promise(resolve=>globalThis.replyToDelivery=resolve)
   return {code:'mail_delivery_unconfirmed',error:${JSON.stringify(copy.nl)}}
  }
  return {success:true}
 }
 export const forgotPassword=submit,resendVerificationEmail=submit
 `,
}
const {outputFiles}=await build({
 stdin:{sourcefile:'account-email-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import Forgot from './components/auth/forgot-password-form'
  import Verify from './app/(auth)/verify-email/verify-email-client'
  import {LocaleSync} from './components/locale-sync'
  createRoot(document.querySelector('main')).render(<>{location.pathname==='/recover'?<Forgot/>:<Verify/>}<LocaleSync clientRendered/></>)
 `},
 jsx:'automatic',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'fixture-account-email',setup(builder){
  builder.onResolve({filter:/^(?:next\/(?:link|image|navigation)|@\/lib\/actions\/auth)$/},args=>({path:args.path,namespace:'synthetic'}))
  builder.onLoad({filter:/.*/,namespace:'synthetic'},args=>({loader:'tsx',contents:stubs[args.path],resolveDir:process.cwd()}))
 }}],
})
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(outputFiles[0].contents)}
 if(!['/recover','/verify'].includes(req.url)){res.statusCode=404;return res.end()}
 res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 await Promise.all(Object.entries(copy).flatMap(([locale,message])=>[false,true].map(async mobile=>{
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin&&r.request().method()==='GET'?r.continue():r.abort())
   const page=await ctx.newPage()
   page.setDefaultTimeout(7500)
   for(const path of ['/recover','/verify']){
    await page.goto(origin+path)
    const email=page.locator('#email'),submit=page.locator('button[type=submit]')
    await email.fill('fixture@example.test')
    await submit.click()
    await page.waitForFunction(()=>typeof globalThis.replyToDelivery==='function')
    assert.ok(await submit.isDisabled())
    await page.evaluate(()=>globalThis.replyToDelivery())
    await page.getByRole('alert').getByText(message,{exact:true}).waitFor()
    assert.equal(await email.inputValue(),'fixture@example.test')
    assert.equal(await page.evaluate(()=>globalThis.deliveries),1)
    assert.equal(await submit.isDisabled(),false)
    await submit.click()
    await page.waitForFunction(()=>globalThis.deliveries===2)
    if(path==='/verify')await page.getByRole('status').waitFor()
    else await email.waitFor({state:'detached'})
    assert.equal(await page.getByRole('alert').count(),0)
    console.log('PASS account email',path,locale,mobile?'mobile':'desktop')
   }
  }finally{await ctx.close()}
 })))
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
