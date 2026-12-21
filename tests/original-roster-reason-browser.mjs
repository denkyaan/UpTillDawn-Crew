import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const bundle=(await build({
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:
   "import {createRoot} from 'react-dom/client';import {RosterReasonTextarea} from './components/crew/roster-reason-textarea';"+
   "const query=new URLSearchParams(location.search);window.fixtureReasons=[];"+
   "createRoot(document.querySelector('main')).render(<form onSubmit={event=>{event.preventDefault();window.fixtureReasons.push(new FormData(event.currentTarget).get('reason'))}}>"+
   "<RosterReasonTextarea max={Number(query.get('max'))} locale={query.get('locale')} placeholder='Fixture reason' className=''/>"+
   "<button>Fixture submit</button></form>);"},
 bundle:true,jsx:'automatic',write:false,
})).outputFiles[0].contents
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle)}
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const base='http://127.0.0.1:'+server.address().port
const messages={nl:/tekens/,fr:/caractères/,en:/characters/,de:/Zeichen/}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const outcomes=await Promise.all(Object.entries(messages).flatMap(([locale,message])=>[500,1000].map(async max=>{
  const mobile=max===500
  const page=await browser.newPage({locale,isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?390:1280,height:844}})
  try{
   await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
   await page.goto(base+'/?'+new URLSearchParams({locale,max}))
   const input=page.getByPlaceholder('Fixture reason'),submit=page.getByRole('button',{name:'Fixture submit'})
   const atLimit='É'+'🚲'.repeat(max-1)
   await input.fill(' 🚲🎧 ')
   assert.match(await input.evaluate(el=>el.validationMessage),message)
   await submit.click()
   assert.deepEqual(await page.evaluate(()=>window.fixtureReasons),[])
   await input.fill(atLimit+'🚲')
   assert.match(await input.evaluate(el=>el.validationMessage),message)
   await submit.click()
   assert.deepEqual(await page.evaluate(()=>window.fixtureReasons),[])
   assert.equal(await input.inputValue(),atLimit+'🚲')
   await input.fill(atLimit)
   assert.equal(await input.evaluate(el=>el.validationMessage),'')
   await submit.click()
   await page.waitForFunction(()=>window.fixtureReasons.length===1)
   assert.equal(await page.evaluate(()=>window.fixtureReasons[0]),atLimit)
   return locale+'/'+max
  }finally{await page.close()}
 })))
 console.log('PASS original reason control keeps text and allows corrected submission:',outcomes.join(', '))
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
