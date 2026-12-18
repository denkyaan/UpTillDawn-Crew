import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'

const root=resolve(import.meta.dirname,'../..')
const uid='10000000-0000-4000-8000-000000000001'
const channel='20000000-0000-4000-8000-000000000001'
const tail='30000000-0000-4000-8000-000000000001'
const old='40000000-0000-4000-8000-000000000001'
const missing='50000000-0000-4000-8000-000000000001'
const body='Oorspronkelijk bericht buiten de geladen pagina'
const pageTime='2026-12-11T08:00:00.000800+00:00'
const {outputFiles:[bundle]}=await build({bundle:true,minify:true,absWorkingDir:root,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {ChatClient} from './components/crew/chat-client'
  createRoot(document.querySelector('main')).render(<ChatClient channels={[{id:"${channel}",name:"Algemeen",kind:"organization"}]} defaultChannelId="${channel}" userId="${uid}" crewDirectory={[]} isAdmin={false} profilePhotoUrls={{}} channelImages={{}} privatePeerNames={{}} privatePeerIds={{}} initialChannelStates={{}} focusMessageId={null} />)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'read-only-chat-fixture',setup(plugin){
  const mocks={
   'next/navigation':'export const useRouter=()=>({push(){},refresh(){}})',
   '@/lib/crew-queue':'export const enqueueChatText=()=>{throw Error("unexpected write")}; export const enqueueChatPhoto=enqueueChatText',
   '@/lib/browser-live-translation':'export const liveTranslateText=async text=>text',
   '@/lib/supabase/crew-client':`
    const pinned="${old}",missing="${missing}",room="${channel}",tail="${tail}",uid="${uid}",time="${pageTime}"
    const row=(id,body,created_at,reply_to_message_id=null)=>({id,body,content:null,moderated_at:null,created_at,reply_to_message_id,channel_id:room,sender_id:uid,mentioned_user_ids:[]})
    const historic=row(pinned,${JSON.stringify(body)},"2026-12-11T01:00:00.000001+00:00")
    const page=[...Array.from({length:99},(_,i)=>row("m-"+i,"Historie "+i,time,i===1?pinned:null)),row(tail,"Oudste zichtbare bericht",time)]
    const oldSibling=row("older-sibling","Even oud bericht net onder de paginagrens",time)
    function q(table){
     let id,within,inIds,older;
     const b={select:()=>b,retry:()=>b,order:()=>b,limit:()=>b,abortSignal:()=>b,
      eq:(key,v)=>{if(key==="id")id=v;if(key==="channel_id")within=v;return b},
      in:(key,v)=>{if(key==="id")inIds=v;return b},
      or:filter=>{older=filter;window.historyCursor=filter;return b},
      maybeSingle:async()=>({data:table==="messages"&&within===room&&id===pinned?historic:null,error:null}),
      then:done=>Promise.resolve({data:table!=="messages"?[]:inIds?[historic]:older?[oldSibling]:page,error:null}).then(done)
     };return b
    }
    const ok=data=>{const p=Promise.resolve({data,error:null});p.abortSignal=()=>p;p.retry=()=>p;return p}
    export const createClient=()=>({
     from:q,removeChannel:async()=>{},
     rpc:(name,args)=>name==="upt_chat_pins"?ok([{message_id:pinned,body:"Vastgezet oud bericht",pinned_at:time}]):name==="upt_search_chat_messages"?ok([{id:args.p_query==="weg"?missing:pinned,body:args.p_query==="weg"?"Verdwenen resultaat":"Ouder zoekresultaat",created_at:time,sender_id:uid}]):ok([]),
     channel:()=>{const c={on:()=>c,subscribe:()=>c,track:async()=>{},untrack:async()=>{},presenceState:()=>({})};return c},
    })
   `,
  }
  plugin.onResolve({filter:/^(next\/navigation|@\/lib\/(?:supabase\/crew-client|crew-queue|browser-live-translation))$/},args=>({path:args.path,namespace:'fixture'}))
  plugin.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:mocks[args.path],resolveDir:root}))
 }}]})
const server=createServer((req,res)=>{
 if(req.url==='/bundle.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8'});res.end(bundle.contents)}
 else{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end('<!doctype html><html lang="nl"><main></main><script src="/bundle.js"></script></html>')}
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'nl-BE'})
 await page.addInitScript(()=>{
  Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined})
 })
 const errors=[]
 page.on('pageerror',error=>{errors.push(error.message);console.error(error.message,error.stack)})
 await page.goto(origin+'/chat')
 await page.getByText('Oudste zichtbare bericht',{exact:true}).waitFor({timeout:8000})
 const opened=page.locator('[data-chat-focused-message]')
 await page.getByRole('button',{name:'Vastgepind',exact:true}).click()
 await page.getByRole('button',{name:/Vastgezet oud bericht/}).click()
 await opened.getByText(body,{exact:true}).waitFor()
 assert.equal(await page.locator('[data-message-id="'+old+'"]').count(),0)
 await opened.getByRole('button',{name:'Sluiten'}).click()
 await opened.waitFor({state:'detached'})
 await page.getByRole('button',{name:'Oudere berichten laden',exact:true}).click()
 await page.getByText('Even oud bericht net onder de paginagrens',{exact:true}).waitFor()
 assert.equal(await page.evaluate(()=>window.historyCursor),`created_at.lt.${pageTime},and(created_at.eq.${pageTime},id.lt.${tail})`)
 const search=async term=>{
  await page.getByRole('button',{name:'Zoeken in chat',exact:true}).click()
  await page.getByPlaceholder('Zoek in chat…').fill(term)
  await page.getByRole('button',{name:'Zoek',exact:true}).click()
 }
 await search('oud')
 await page.getByRole('button',{name:/Ouder zoekresultaat/}).click()
 await opened.getByText(body,{exact:true}).waitFor()
 await opened.getByRole('button',{name:'Sluiten'}).click()
 await search('weg')
 await page.getByRole('button',{name:/Verdwenen resultaat/}).click()
 await page.getByRole('status').getByText('Dit bericht is niet meer beschikbaar.').waitFor()
 assert.deepEqual(errors,[])
 console.log('PASS: pin and search open old message, tied-timestamp pagination keeps the correct cursor, missing message shows feedback')
}finally{await browser.close();server.close()}
