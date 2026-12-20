import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright'

const dist=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const copy={
 nl:'De wijziging kon niet worden bevestigd.',
 fr:'La modification n’a pas pu être confirmée.',
 en:'The change could not be confirmed.',
 de:'Die Änderung konnte nicht bestätigt werden.',
}
const mime={js:'application/javascript',css:'text/css',html:'text/html',webp:'image/webp'}
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname
 const file=path.startsWith('/assets/')||path==='/up-till-dawn-mark.webp'?'.'+path:'index.html'
 try{
  res.setHeader('content-type',mime[file.split('.').at(-1)]||'application/octet-stream')
  res.setHeader('cache-control','no-store')
  res.end(await readFile(resolve(dist,file)))
 }catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const password='Only-Local-Browser-Fixture!39'
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 await Promise.all(Object.entries(copy).map(async([locale,expected])=>{
  for(const mobile of [false,true]){
   const context=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
   try{
    await context.routeWebSocket('**/*',ws=>ws.close())
    let calls=0
    await context.route('**/*',async r=>{
     const url=new URL(r.request().url())
     if(url.origin!==origin)return r.abort('blockedbyclient')
     if(url.pathname==='/api/auth/account-action'){
      assert.equal(r.request().method(),'POST')
      ++calls
      if(mobile)return r.abort('failed')
      return r.fulfill({status:200,json:{error:'Fixture unconfirmed',code:'password_update_unconfirmed'}})
     }
     if(url.pathname.startsWith('/api/'))return r.abort('blockedbyclient')
     return r.continue()
    })
    const page=await context.newPage()
    page.setDefaultTimeout(7500)
    await page.goto(origin+'/auth/reset-password')
    await page.locator('#password').fill(password)
    await page.locator('#confirm_password').fill(password)
    const submit=page.locator('button[type="submit"]')
    await submit.click()
    const alert=page.getByRole('alert').filter({hasText:expected})
    await alert.waitFor()
    assert.equal(new URL(page.url()).pathname,'/auth/reset-password')
    assert.ok(await submit.isDisabled())
    assert.equal(await page.locator('#password').inputValue(),password)
    await page.locator('#confirm_password').press('Enter')
    assert.equal(calls,1)
    assert.equal(await page.locator('a[href="/login"]').count(),1)
    assert.equal(await page.getByRole('status').count(),0)
    console.log('PASS password update uncertainty',locale,mobile?'transport loss/mobile':'unconfirmed response/desktop')
   }finally{await context.close()}
  }
 }))
}finally{await browser?.close();await new Promise(r=>server.close(r))}
