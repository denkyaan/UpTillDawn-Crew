import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname, asset=path.startsWith('/assets/')?'.'+path:'index.html'
 try{
  res.setHeader('content-type',asset.endsWith('.html')?'text/html':asset.endsWith('.css')?'text/css':'application/javascript')
  res.end(await readFile(resolve(dist,asset)))
 }catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})

const languages={nl:'Personeel inloggen',fr:'Connexion personnel',en:'Staff login',de:'Personal-Anmeldung'}
try{
 for(const [index,language] of Object.keys(languages).entries())for(const mobile of [false,true]){
  const target=Object.keys(languages)[(index+1)%4]
  const ctx=await browser.newContext({locale:language,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   let writes=0
   await ctx.route('**/*',r=>{
    if(r.request().method()!=='GET')writes++
    return new URL(r.request().url()).origin===origin?r.continue():r.abort()
   })
   await ctx.routeWebSocket('**/*',socket=>socket.close())
   await ctx.addInitScript(blockCookie=>{
    for(const name of ['getItem','setItem']){
     const original=Storage.prototype[name]
     Storage.prototype[name]=function(key,...args){
      if(/^uptilldawn-language(?:-source)?$/.test(String(key)))throw new DOMException('Fixture preference storage refused','SecurityError')
      return Reflect.apply(original,this,[key,...args])
     }
    }
    if(blockCookie){
     const descriptor=Object.getOwnPropertyDescriptor(Document.prototype,'cookie')
     Object.defineProperty(document,'cookie',{
      configurable:true,
      get(){return descriptor.get.call(document)},
      set(value){if(/^uptilldawn-language(?:-source)?=/.test(value))throw new DOMException('Fixture preference cookie refused','SecurityError');descriptor.set.call(document,value)},
     })
    }
   },mobile)
   const p=await ctx.newPage(),errors=[]
   p.on('pageerror',err=>errors.push(err.message))
   await p.goto(origin+'/login?fixture=preferences',{waitUntil:'domcontentloaded'})
   const menu=p.locator('select').filter({has:p.locator('option[value="fr"]')}).first()
   await menu.waitFor({timeout:15000})
   await p.waitForFunction(value=>document.documentElement.lang===value,language)
   await menu.selectOption(target)
   await p.waitForFunction(expected=>document.documentElement.lang===expected[0]&&document.title.includes(expected[1]),[target,languages[target]])
   assert.equal(await menu.inputValue(),target)
   assert.equal(p.url(),origin+'/login?fixture=preferences')
   assert.equal(writes,0)
   assert.deepEqual(errors,[])
   const cookies=await ctx.cookies()
   assert.equal(cookies.find(cookie=>cookie.name==='uptilldawn-language')?.value,mobile?undefined:target)
   console.log('PASS language controls remain usable with blocked preference storage',language,target,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
}finally{await browser.close(); await new Promise(r=>server.close(r))}
