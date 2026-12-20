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
   '@/lib/crew-queue':'export const enqueueChatText=async(user,body)=>{window.fixtureQueue.push({user,kind:"message",body});return true}; export const enqueueChatPhoto=async()=>{throw Error("unexpected attachment submission")}',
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
const wording={
 nl:['Nieuwe privéchat','Sluiten','Zoek persoon…','Bestand toevoegen','Bestand verwijderen','Typ een bericht…','Versturen'],
 fr:['Nouveau chat privé','Fermer','Rechercher une personne…','Ajouter un fichier','Supprimer le fichier','Écrivez un message…','Envoyer'],
 en:['New private chat','Close','Search person…','Add file','Delete file','Type a message…','Send'],
 de:['Neuer privater Chat','Schließen','Person suchen…','Datei hinzufügen','Datei löschen','Nachricht eingeben…','Senden'],
}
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
 for(const [locale,[open,close,person,attach,remove,composer,send]] of Object.entries(wording))for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,locale})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
  await page.addInitScript(()=>{
   window.fixtureQueue=[]
   Object.defineProperty(globalThis,'LanguageDetector',{configurable:true,value:undefined})
   Object.defineProperty(globalThis,'Translator',{configurable:true,value:undefined})
   const original=globalThis.fetch
   globalThis.fetch=(path,options)=>path==='/api/translate-chat'
    ?Promise.resolve(new Response(JSON.stringify({translated:JSON.parse(options.body).text})))
    :original(path,options)
  })
  await page.goto(origin+'/chat?locale='+locale)
  await page.getByText('Fictief bericht A',{exact:true}).waitFor()
  const tap=target=>mobile?target.tap():target.click()
  const find=name=>page.getByRole('button',{name,exact:true})
  await tap(find(open))
  const sendButton=find(send)
  const input=page.getByRole('textbox',{name:person,exact:true})
  await input.waitFor()
  const browserClose=find(close)
  if(mobile)await browserClose.tap()
  else{await browserClose.focus();await browserClose.press('Enter')}
  await input.waitFor({state:'hidden'})
  assert.equal(await sendButton.isDisabled(),true)
  const field=page.getByRole('textbox',{name:composer,exact:true})
  await field.fill('Fictief concept van de chat')
  const attachment=page.getByLabel(attach,{exact:true})
  await attachment.setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from([1,2,3])})
  await page.getByText('fixture.png',{exact:true}).waitFor()
  await tap(find(remove))
  await page.getByText('fixture.png',{exact:true}).waitFor({state:'hidden'})
  assert.equal(await field.inputValue(),'Fictief concept van de chat')
  assert.deepEqual(await page.evaluate(()=>window.fixtureQueue),[])
  if(mobile)await sendButton.tap()
  else{await sendButton.focus();await sendButton.press('Enter')}
  await page.waitForFunction(()=>window.fixtureQueue.length===1)
  await page.waitForFunction(()=>document.querySelector('section textarea').value==='')
  assert.deepEqual(await page.evaluate(()=>window.fixtureQueue),[
   {user:uid,kind:"message",body:{channel_id:first,body:'Fictief concept van de chat',reply_to_message_id:null,mention_ids:[]}},
  ])
  assert.deepEqual(errors,[])
  await page.close()
  console.log('PASS labelled private picker, draft attachment and one synthetic send',locale,mobile?'mobile':'desktop')
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
