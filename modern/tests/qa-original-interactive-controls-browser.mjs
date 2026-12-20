import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
import {crewConfirmationCopy} from '../../lib/crew/crew-confirmation-copy.ts'

const root=resolve(import.meta.dirname,'../..')
const tracked=[
 'components/theme-provider.tsx','components/crew/chat-reply-preview.tsx',
 'components/crew/crew-confirmation-form.tsx','components/promotion/promotion-publication-links.tsx',
 'components/sales/reload-register-report.tsx',
]
const origin='http://127.0.0.1:39593',bundleUrl=origin+'/fixture.js'
const plan=browserEvidencePlan({root,fixture:'original-local-interactive-controls',bundleUrl,tracked})
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {ThemeProvider} from '@/components/theme-provider'
  import {useTheme} from 'next-themes'
  import {ChatReplyPreview} from '@/components/crew/chat-reply-preview'
  import {CrewConfirmationForm} from '@/components/crew/crew-confirmation-form'
  import {PromotionPublicationLinks} from '@/components/promotion/promotion-publication-links'
  import {ReloadRegisterReport} from '@/components/sales/reload-register-report'
  const long='Local crew reply '.repeat(15)
  function ToggleTheme(){
   const {setTheme}=useTheme()
   return <button type="button" onClick={()=>setTheme('light')}>Choose light theme</button>
  }
  async function submit(form){
   window.submissions.push(form.get('receipt'))
   if(window.submissions.length===1)await new Promise((_,reject)=>{window.rejectFirst=()=>reject(Error('fixture confirmation lost'))})
  }
  createRoot(document.querySelector('#mount')).render(<ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
   <ToggleTheme/>
   <ChatReplyPreview title="Jump to source" text={long} mine onJump={()=>window.jumps++}/>
   <ChatReplyPreview title="Read previous message" text={long} mine={false}/>
   <CrewConfirmationForm action={submit} locale={document.documentElement.lang}>
    <input type="hidden" name="receipt" value="fixture-receipt"/>
    <button>Confirm fixture receipt</button>
   </CrewConfirmationForm>
   <div data-publication="present"><PromotionPublicationLinks description="https://facebook.com/example https://instagram.com/example https://example.invalid/nope https://facebook.com/example"/></div>
   <div data-publication="absent"><PromotionPublicationLinks description="https://example.invalid/nope"/></div>
   <main data-snapshot={window.snapshot}><ReloadRegisterReport label="Reload report fixture"/></main>
  </ThemeProvider>)
 `},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(crewConfirmationCopy).map(async ([locale,message])=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await evidence?.start(page)
    let visited=0
    const errors=[],unexpected=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>{
     const href=r.request().url(),loc=new URL(href)
     if(href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(loc.origin===origin&&loc.pathname==='/favicon.ico')return r.fulfill({status:204})
     if(loc.origin===origin&&loc.pathname==='/fixture'&&r.request().method()==='GET')return r.fulfill({
      contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="mount"></div><script>
       window.snapshot=${++visited};window.submissions=[];window.jumps=0;
      </script><script src="/fixture.js"></script>`})
     unexpected.push(href);return r.abort()
    })
    await page.goto(origin+'/fixture#report')
    const hit=el=>mobile?el.tap():el.click()
    await page.waitForFunction(()=>document.documentElement.classList.contains('dark'))
    const jump=page.getByRole('button',{name:/Jump to source/})
    await hit(jump)
    assert.equal(await page.evaluate(()=>window.jumps),1)
    assert.equal((await jump.locator('[data-no-translate]').textContent()).length,160)
    const details=page.locator('details[data-original-reply-preview]')
    assert.equal(await details.locator('p').isVisible(),false)
    await hit(details.locator('summary'))
    assert.equal(await details.locator('p').isVisible(),true)
    assert.equal((await details.locator('p').textContent()).length,255)
    await hit(details.locator('summary'))
    assert.equal(await details.locator('p').isVisible(),false)
    const confirm=page.getByRole('button',{name:'Confirm fixture receipt'})
    await hit(confirm)
    await page.locator('fieldset[aria-busy="true"]').waitFor()
    assert.equal(await confirm.isDisabled(),true)
    await page.evaluate(()=>document.querySelector('fieldset button').click())
    assert.deepEqual(await page.evaluate(()=>window.submissions),['fixture-receipt'])
    await page.evaluate(()=>window.rejectFirst())
    assert.equal(await page.getByRole('alert').textContent(),message)
    await hit(confirm)
    await page.waitForFunction(()=>window.submissions.length===2)
    assert.deepEqual(await page.evaluate(()=>window.submissions),['fixture-receipt','fixture-receipt'])
    await page.getByRole('alert').waitFor({state:'detached'})
    const publication=page.locator('[data-publication="present"]')
    assert.deepEqual(await publication.getByRole('link').allTextContents(),['Facebook','Instagram'])
    assert.equal(await publication.getByRole('link',{name:'Facebook'}).getAttribute('href'),'https://facebook.com/example')
    assert.equal(await publication.getByRole('link',{name:'Instagram'}).getAttribute('rel'),'noopener noreferrer')
    assert.equal(await page.locator('[data-publication="absent"]').getByRole('link').count(),0)
    await hit(page.getByRole('button',{name:'Choose light theme'}))
    await page.waitForFunction(()=>document.documentElement.classList.contains('light'))
    await evidence?.finish(page)
    await evidence?.start(page)
    await hit(page.getByRole('button',{name:'Reload report fixture'}))
    await page.locator('[data-snapshot="2"]').waitFor()
    await page.waitForFunction(()=>document.documentElement.classList.contains('light'))
    assert.equal(page.url(),origin+'/fixture#report')
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
    await evidence?.finish(page)
    console.log('PASS original crew, promotion, theme and report controls',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
