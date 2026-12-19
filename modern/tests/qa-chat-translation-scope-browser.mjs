import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'

const root=resolve(import.meta.dirname,'../..')
const uid='10000000-0000-4000-8000-000000000001',sender='10000000-0000-4000-8000-000000000002'
const first='20000000-0000-4000-8000-000000000001',second='20000000-0000-4000-8000-000000000002'
const {outputFiles:[bundle]}=await build({bundle:true,minify:true,absWorkingDir:root,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {ChatClient} from './components/crew/chat-client'
  const channels=[{id:"${first}",name:"Fixture A",kind:"organization"},{id:"${second}",name:"Fixture B",kind:"event"}]
  createRoot(document.querySelector('main')).render(<ChatClient channels={channels} defaultChannelId="${first}" userId="${uid}" crewDirectory={[]} isAdmin={false} profilePhotoUrls={{}} channelImages={{}} privatePeerNames={{}} privatePeerIds={{}} initialChannelStates={{}} focusMessageId={null} />)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'read-only-chat-fixture',setup(plugin){
  const mocks={
   'next/navigation':'export const useRouter=()=>({push(){},refresh(){}})',
   '@/lib/crew-queue':'export const enqueueChatText=()=>{throw Error("unexpected write")}; export const enqueueChatPhoto=enqueueChatText',
   '@/lib/supabase/crew-client':`
    const labels={"${first}":"Fictief bericht A","${second}":"Fictief bericht B"}
    function q(table){
     let room
     const b={select:()=>b,order:()=>b,limit:()=>b,abortSignal:()=>b,in:()=>b,
      eq:(key,v)=>{if(key==="channel_id")room=v;return b},
      then:done=>Promise.resolve({data:table==="messages"&&labels[room]?[{
       id:room,body:labels[room],created_at:"2026-12-11T08:00:00Z",reply_to_message_id:null,
       channel_id:room,sender_id:"${sender}",mentioned_user_ids:[]
      }]:[],error:null}).then(done)
     };return b
    }
    const ok=data=>{const p=Promise.resolve({data,error:null});p.abortSignal=()=>p;return p}
    export const createClient=()=>({
     from:q,removeChannel:async()=>{},rpc:()=>ok([]),
     channel:()=>{const c={on:()=>c,subscribe:()=>c,track:async()=>{},untrack:async()=>{},presenceState:()=>({})};return c},
    })
   `,
  }
  plugin.onResolve({filter:/^(next\/navigation|@\/lib\/(?:supabase\/crew-client|crew-queue))$/},args=>({path:args.path,namespace:'fixture'}))
  plugin.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:mocks[args.path],resolveDir:root}))
 }}]})
const browserLocales=['nl','fr','en','de']
const pickerHints=['Tik om van chat te wisselen','Touchez pour changer de conversation','Tap to switch chat','Tippen, um den Chat zu wechseln']
const server=createServer((req,res)=>{
 if(req.url==='/bundle.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8'});res.end(bundle.contents);return}
 const selected=new URL(req.url,'http://127.0.0.1').searchParams.get('locale')
 const locale=browserLocales.includes(selected)?selected:'nl'
 res.writeHead(200,{'content-type':'text/html; charset=utf-8'})
 res.end('<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>')
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 for(const [index,locale] of browserLocales.entries())for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,locale})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
  await page.addInitScript(()=>{
   Object.defineProperty(globalThis,'LanguageDetector',{configurable:true,value:undefined})
   Object.defineProperty(globalThis,'Translator',{configurable:true,value:undefined})
   const original=globalThis.fetch
   window.fixtureTranslations=[]
   globalThis.fetch=(path,options)=>{
    if(path!=='/api/translate-chat')return original(path,options)
    const {text,targetLanguage}=JSON.parse(options.body),record={text,targetLanguage,aborted:false}
    window.fixtureTranslations.push(record)
    if(text==='Fictief bericht A')return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>{
     record.aborted=true;reject(options.signal.reason)
    },{once:true}))
    return Promise.resolve(new Response(JSON.stringify({translated:'Vertaalde fixture '+targetLanguage})))
   }
  })
  await page.goto(origin+'/chat?locale='+locale)
  await page.getByText('Fictief bericht A',{exact:true}).waitFor()
  await page.waitForFunction(()=>window.fixtureTranslations.some(r=>r.text==='Fictief bericht A'&&!r.aborted))
  await page.getByText(pickerHints[index],{exact:true}).waitFor()
  await page.getByRole('button',{name:/Fixture A/}).click()
  await page.getByRole('button',{name:'Fixture B',exact:true}).click()
  await page.getByText('Vertaalde fixture '+locale,{exact:true}).waitFor({timeout:3500})
  const requests=await page.evaluate(()=>window.fixtureTranslations)
  assert.ok(requests.some(r=>r.text==='Fictief bericht A'&&r.aborted))
  assert.deepEqual(requests.filter(r=>r.text==='Fictief bericht B'),[{text:'Fictief bericht B',targetLanguage:locale,aborted:false}])
  assert.deepEqual(errors,[])
  await page.close()
  console.log('PASS isolated chat scope',locale,mobile?'mobile':'desktop')
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
