import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {execFileSync} from 'node:child_process'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {administrationModules} from '../lib/administration/modules.ts'

const script=new URL('../scripts/qa-administration-leadership-access.mjs',import.meta.url)
const result=execFileSync(process.execPath,[new URL(script).pathname,process.argv[2]??'', '--emit-matrix'],{encoding:'utf8'})
const matrix=JSON.parse(result.split('\n').find(line=>line.startsWith('SIGNED_ADMIN_MATRIX ')).slice(20))
const plugin={name:'fixture-navigation',setup(b){
 b.onResolve({filter:/^next\/(link|image|navigation)$/},({path})=>({path,namespace:'next-fixture'}))
 b.onLoad({filter:/.*/,namespace:'next-fixture'},({path})=>({loader:'jsx',resolveDir:process.cwd(),contents:path==='next/link'?
  'export default function Link({prefetch,children,...rest}){return <a {...rest}>{children}</a>}' : path==='next/image'?
  'export default function Image({priority,...rest}){return <img {...rest}/>}' :
  'export const usePathname=()=>location.pathname; export const useRouter=()=>({push:path=>location.assign(path)});'}))
}}
const {outputFiles}=await build({stdin:{sourcefile:'leadership-locales-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {LoginForm} from './components/auth/login-form'
 import {LocaleSync} from './components/locale-sync'
 import {AdministrationNavigation} from './components/administration/administration-navigation'
 import {initialUiLocale} from './lib/locale-preferences'
 createRoot(document.querySelector('#root')).render(<>{location.pathname==='/login/administration'?
  <LoginForm portal="administration"/>:<AdministrationNavigation initialLocale={initialUiLocale()} canManagePromotion={false}/>}
  <LocaleSync clientRendered/></>)
`},jsx:'automatic',bundle:true,format:'esm',write:false,outfile:'fixture.js',plugins:[plugin]})
const posted=[]
const server=createServer(async(req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(outputFiles[0].contents)}
 if(req.url==='/api/auth/portal-login'){
  const chunks=[]
  for await(const chunk of req)chunks.push(chunk)
  const body=await new Request('http://fixture.local',{method:'POST',headers:{'content-type':req.headers['content-type']},body:Buffer.concat(chunks)}).formData()
  const actor=String(body.get('email')).split('@')[0]
  posted.push({actor,portal:body.get('portal')})
  const allowed=matrix[actor]?.allowed.includes('administration')&&body.get('portal')==='administration'
  res.setHeader('content-type','application/json')
  return res.end(JSON.stringify(allowed?{success:true,redirectTo:'/portals/administration'}:{error:'Dit account heeft geen toegang tot het gekozen portaal.'}))
 }
 res.setHeader('content-type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url=`http://127.0.0.1:${server.address().port}`
const copy={
 nl:['Administratie','Inloggen bij Administratie','Inloggen'],
 fr:['Administration','Connexion administration','Se connecter'],
 en:['Administration','Administration login','Log in'],
 de:['Verwaltung','Verwaltung anmelden','Anmelden'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const tests=[]
 for(const [locale,[heading,title,button]] of Object.entries(copy))for(const actor of ['head','left','right']){
  tests.push((async()=>{
   const mobile=actor!=='head'
   const page=await browser.newPage({locale,viewport:mobile?{width:390,height:844}:{width:1280,height:850},isMobile:mobile,hasTouch:mobile})
   try{
    await page.addInitScript(locale=>{localStorage.setItem('uptilldawn-language',locale);localStorage.setItem('uptilldawn-language-source','manual')},locale)
    await page.goto(url+'/login/administration')
    await page.getByRole('heading',{name:heading,exact:true}).waitFor()
    await page.waitForFunction(title=>document.title===title+' | UP TILL DAWN Crew',title)
    const submit=page.getByRole('button',{name:button,exact:true})
    await submit.waitFor()
    await page.locator('#email').fill(actor+'@example.invalid')
    await page.locator('#password').fill('qa-local-fixture')
    await Promise.all([page.waitForURL('**/portals/administration'),mobile?submit.tap():submit.click()])
    await page.locator('[data-administration-category=planning]').click()
    const payroll=page.locator('[data-administration-subtab=staff]')
    assert.equal(await payroll.textContent(),administrationModules.find(m=>m.slug==='staff').title[locale])
    assert.equal(await payroll.getAttribute('href'),'/portals/administration/modules/staff')
    await page.locator('[data-administration-category=management]').click()
    const automation=page.locator('[data-administration-subtab=automations]')
    assert.equal(await automation.textContent(),administrationModules.find(m=>m.slug==='automations').title[locale])
    assert.equal(await automation.getAttribute('href'),'/portals/administration/modules/automations')
   }finally{await page.close()}
  })())
 }
 await Promise.all(tests)
 assert.equal(posted.length,12)
 assert.ok(posted.every(r=>r.portal==='administration'))
 console.log('12/12: three leadership roles × NL/FR/EN/DE; exact visible login titles, portal submission and linked payroll/automation navigation in Chromium, isolated entitlement fixtures.')
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
