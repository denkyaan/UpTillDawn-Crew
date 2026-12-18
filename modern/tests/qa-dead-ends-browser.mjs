import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39552'
const plan=browserEvidencePlan({root,fixture:'queue-and-chat-dead-ends',bundleUrl:origin+'/bundle.js',
 tracked:['components/crew/chat-reply-preview.tsx','components/crew/queue-status.tsx']})
const {outputFiles}=await build({...plan.buildOptions,
 absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {QueueStatus} from './components/crew/queue-status'
  import {ChatReplyPreview} from './components/crew/chat-reply-preview'
  createRoot(document.querySelector('main')).render(<>
   <QueueStatus/>
   <ChatReplyPreview title="Ouder citaat" text="Volledig ouder bericht" mine={false}/>
   <ChatReplyPreview title="Zichtbaar citaat" text="Huidig bericht" mine={false} onJump={()=>window.fixtureQuoteJumps++}/>
  </>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'fixture-queue',setup(plugin){
  const mocks={
   'next/link':'export default function Link({href,children}){return <a href={href}>{children}</a>}',
   'next/navigation':'export const usePathname=()=>"/portals/administration/modules/events"',
   '@/lib/providers':'export const useAuth=()=>({user:{id:"fixture-user"}})',
   '@/lib/crew-queue':`
    export const queued=async()=>[]
    export const queuedUploads=async()=>[]
    export async function synchronize(id){
     if(id!=="fixture-user")throw Error("wrong actor")
     if(++window.fixtureSyncCalls===1)throw Error("fixture queue transport interrupted")
    }
   `,
  }
  plugin.onResolve({filter:/^(next\/(?:link|navigation)|@\/lib\/(?:providers|crew-queue))$/},args=>({path:args.path,namespace:'fixture'}))
  plugin.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:mocks[args.path],loader:'tsx',resolveDir:root}))
 }}],
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=plan.track(outputFiles)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'nl-BE'})
 await evidence?.start(page)
 const errors=[]
 page.on('pageerror',error=>errors.push(error.name))
 await page.addInitScript(()=>{
  window.fixtureSyncCalls=0
  window.fixtureQuoteJumps=0
  window.fixtureOnline=false
  Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.fixtureOnline})
 })
 await page.route(origin+'/**',route=>route.fulfill(
  route.request().url().endsWith('/bundle.js')
   ?{contentType:'text/javascript',body:Buffer.from(bundle.contents)}
   :{contentType:'text/html',body:'<!doctype html><main></main><script src="/bundle.js"></script>'},
 ))
 await page.goto(origin+'/portals/administration/modules/events')
 const offline=page.locator('[data-sync-state="offline"]')
 await offline.waitFor({state:'visible',timeout:5000})
 assert.equal(await offline.getByRole('link').getAttribute('href'),'/portals/administration/sync')
 assert.equal(await page.evaluate(()=>window.fixtureSyncCalls),0)
 await page.evaluate(()=>{window.fixtureOnline=true;window.dispatchEvent(new Event('online'))})
 const failed=page.locator('[data-sync-state="error"]')
 await failed.waitFor({state:'visible',timeout:5000})
 await failed.getByRole('button').click()
 await failed.waitFor({state:'hidden',timeout:5000})
 assert.equal(await page.evaluate(()=>window.fixtureSyncCalls),2)
 const disclosure=page.locator('[data-original-reply-preview]')
 assert.equal(await disclosure.getByText('Volledig ouder bericht').isVisible(),false)
 await disclosure.locator('summary').click()
 assert.equal(await disclosure.getByText('Volledig ouder bericht').isVisible(),true)
 await page.getByRole('button',{name:/Zichtbaar citaat/}).click()
 assert.equal(await page.evaluate(()=>window.fixtureQuoteJumps),1)
 assert.deepEqual(errors,[])
 await evidence?.finish(page)
 evidence?.write()
 console.log('PASS: offline on first render, same-portal details, visible failure and one successful retry; old quote opens and visible quote jumps')
}finally{await browser.close()}
