import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const bundle=(await build({
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {ShiftRequestForm} from './components/crew/shift-request-form'
  const url=new URL(location.href)
  async function submit(data){
   const res=await fetch('/fixture-submit',{method:'POST',body:data})
   if(!res.ok)throw Error('synthetic interrupted request')
  }
  createRoot(document.querySelector('main')).render(
   <ShiftRequestForm locale={url.searchParams.get('locale')} action={submit}>
    <label>Fixture reason<textarea name="reason" required minLength={3}/></label>
    <button type="submit">Fixture submit</button>
   </ShiftRequestForm>)
 `},bundle:true,write:false,jsx:'automatic',
})).outputFiles[0].contents

const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');return res.end(bundle)}
 res.setHeader('Content-Type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const base='http://127.0.0.1:'+server.address().port
const refresh={nl:'Status vernieuwen',fr:'Actualiser le statut',en:'Refresh status',de:'Status aktualisieren'}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,label] of Object.entries(refresh))for(const width of [390,1280])for(const missedReply of [false,true]){
  const page=await browser.newPage({viewport:{width,height:860}})
  if(missedReply){await page.clock.install();page.setDefaultTimeout(2500)}
  let submits=0, allowReply, path
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url())
   if(url.origin!==base)return route.abort()
   if(url.pathname!=='/fixture-submit'){if(route.request().isNavigationRequest())path=url.pathname;return route.continue()}
   const body=route.request().postData()
   assert.ok(body.includes('Synthetic cover')||body.includes('Checked again'))
   submits+=1
   if(submits===1){
    await new Promise(ok=>{allowReply=ok})
    return missedReply?route.fulfill({json:{confirmed:true}}):route.fulfill({status:409,json:{code:'shift_request_unconfirmed'}})
   }
   return route.fulfill({json:{confirmed:true}})
  })
  const same=base+'/workplaces?locale='+locale
  await page.goto(same)
  const reason=page.getByLabel('Fixture reason'),save=page.getByRole('button',{name:'Fixture submit'})
  await reason.fill('Synthetic cover')
  await save.click()
  await page.locator('form[aria-busy=true]').waitFor()
  await page.locator('form').evaluate(form=>form.dispatchEvent(new Event('submit',{cancelable:true,bubbles:true})))
  assert.equal(await save.isDisabled(),true)
  assert.equal(submits,1)
  if(missedReply)await page.clock.fastForward(25000)
  else allowReply()
  await page.getByRole('alert').getByRole('button',{name:label}).waitFor()
  assert.equal(await reason.inputValue(),'Synthetic cover')
  assert.equal(await save.isDisabled(),true)
  assert.equal(submits,1)
  if(missedReply){
   const response=page.waitForResponse('**/fixture-submit')
   allowReply()
   await response
   assert.equal(await reason.inputValue(),'Synthetic cover','a late response does not reset the draft')
   assert.equal(await save.isDisabled(),true)
  }
  await Promise.all([page.waitForURL(same),page.getByRole('button',{name:label}).click()])
  await page.getByRole('alert').waitFor({state:'hidden'})
  assert.equal(page.url(),same)
  assert.equal(path,'/workplaces')
  assert.equal(submits,1)
  await reason.fill('Checked again')
  await save.click()
  await page.waitForFunction(()=>document.querySelector('textarea').value==='')
  assert.equal(await save.isEnabled(),true)
  assert.equal(submits,2)
  console.log('PASS shift form '+locale+' '+width+' '+(missedReply?'late success':'rejected')+' one submission, kept reason, same-page refresh')
  await page.close()
 }
}finally{await browser.close();server.close()}
