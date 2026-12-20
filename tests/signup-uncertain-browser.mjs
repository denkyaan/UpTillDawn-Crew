import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const stubs={
 'next/link':'export default function Link(props){return <a {...props}/>}',
 'next/image':'export default function Image(props){return <img {...props}/>}',
 'next/navigation':'export function useRouter(){return {push:(path)=>{globalThis.fixtureDestination=path}}}',
 '@/lib/actions/auth':`export async function signUp(form){
  globalThis.fixtureSubmissions=(globalThis.fixtureSubmissions??0)+1
  if(globalThis.fixtureSubmissions===1)throw Error('Fixture reply lost')
  if(form.get('email')!=='fixture@example.test')throw Error('Fixture draft lost')
  return {success:true,redirectTo:'/verify-email'}
 }`,
}
const {outputFiles}=await build({
 stdin:{sourcefile:'signup-uncertain.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import Signup from './app/(auth)/signup/page'
  import {LocaleSync} from './components/locale-sync'
  createRoot(document.querySelector('main')).render(<><Signup/><LocaleSync clientRendered/></>)
 `},
 jsx:'automatic',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'fixture-signup-no-service',setup(builder){
  builder.onResolve({filter:/^(?:next\/(?:link|image|navigation)|@\/lib\/actions\/auth)$/},args=>({path:args.path,namespace:'synthetic'}))
  builder.onLoad({filter:/.*/,namespace:'synthetic'},args=>({loader:'tsx',contents:stubs[args.path],resolveDir:process.cwd()}))
 }}],
})
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(outputFiles[0].contents)}
 if(req.url!=='/signup'){res.statusCode=404;return res.end()}
 res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
const messages={
 nl:'Registratie kon niet worden bevestigd. Controleer eerst je inbox en spammap op de verificatiemail voordat je opnieuw probeert.',
 fr:'L’inscription n’a pas pu être confirmée. Avant de réessayer, vérifie si le message de confirmation se trouve dans ta boîte de réception ou tes courriers indésirables.',
 en:'Registration could not be confirmed. Before trying again, check your inbox and spam folder for the verification email.',
 de:'Die Registrierung konnte nicht bestätigt werden. Prüfe vor einem erneuten Versuch deinen Posteingang und Spamordner auf die Bestätigungs-E-Mail.',
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 await Promise.all(Object.entries(messages).flatMap(([locale,message])=>[false,true].map(async mobile=>{
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin&&r.request().method()==='GET'?r.continue():r.abort())
   const page=await ctx.newPage();page.setDefaultTimeout(7500)
   await page.goto(origin+'/signup')
   const email=page.locator('#email'), submit=page.locator('button[type=submit]')
   const pw='Only-A-Fixture-Password-96!'
   await page.locator('#full_name').fill('Fixture member')
   await email.fill('fixture@example.test')
   await page.locator('#password').fill(pw)
   await page.locator('#confirm_password').fill(pw)
   await submit.click()
   await page.getByRole('alert').getByText(message,{exact:true}).waitFor()
   await page.getByRole('alert').getByText('signup_not_confirmed',{exact:true}).waitFor()
   assert.equal(await email.inputValue(),'fixture@example.test')
   assert.equal(await page.locator('#password').inputValue(),pw)
   assert.deepEqual(await page.evaluate(()=>[globalThis.fixtureSubmissions,globalThis.fixtureDestination,localStorage.getItem('upt-pwa-install-prompt-pending')]),[1,undefined,null])
   await submit.click()
   await page.waitForFunction(()=>globalThis.fixtureDestination==='/verify-email')
   assert.equal(await page.evaluate(()=>globalThis.fixtureSubmissions),2)
   assert.equal(await page.getByRole('alert').count(),0)
   console.log('PASS signup uncertain reply',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 })))
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
