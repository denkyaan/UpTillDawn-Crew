import {build} from 'esbuild'
import {resolve} from 'node:path'

const root=resolve(import.meta.dirname,'../..')
const uid='10000000-0000-4000-8000-000000000001'
const channel='20000000-0000-4000-8000-000000000001'
const tail='30000000-0000-4000-8000-000000000001'
const old='40000000-0000-4000-8000-000000000001'
const missing='50000000-0000-4000-8000-000000000001'
const body='Oorspronkelijk bericht buiten de geladen pagina'
const pageTime='2026-12-11T08:00:00.000800+00:00'
export async function chatFixtureBundle(){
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
  plugin.onResolve({filter:/^(next\/navigation|@\/lib\/(?:supabase\/crew-client|crew-queue))$/},args=>({path:args.path,namespace:'fixture'}))
  plugin.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:mocks[args.path],resolveDir:root}))
 }}]})
 return bundle.contents
}
export {old,tail,body,pageTime}
