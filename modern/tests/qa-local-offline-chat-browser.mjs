// Sends only a disposable fixture message through the real Chat form and
// reconnect handler. The SQL connection verifies persisted work; it never
// inserts a message, replays a request, or alters a hosted project.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'

const socket='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const project='http://127.0.0.1:54321'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

function countMessage(body,operation){
 assert.match(body,/^Standalone offline chat QA \d+-\d+$/)
 if(operation)assert.match(operation,uuid)
 const predicate=operation?
  " and exists (select 1 from public.offline_operation_records r where r.id='"+operation+"'::uuid"+
  " and r.operation_type='chat_message_v2' and r.status='synced' and r.user_id=m.sender_id"+
  " and r.result->>'id'=m.id::text and r.payload->>'body'=m.body)":''
 const result=execFileSync('psql',[socket,'-X','-qAt','-v','ON_ERROR_STOP=1','-c',
  "select count(*) from public.messages m where m.body='"+body+"'"+predicate],{
  encoding:'utf8',timeout:4000,stdio:['ignore','pipe','pipe']
 }).trim()
 assert.match(result,/^\d+$/)
 return Number(result)
}
export async function readOperationIds(page,body,channel=null){
 return page.evaluate(async ({marker,channelId})=>{
  const db=await new Promise((resolve,reject)=>{
   const open=indexedDB.open('uptilldawn-operations',2)
   // An app without an actual queue does not pass by letting the test make one.
   open.onupgradeneeded=()=>open.transaction.abort()
   open.onsuccess=()=>resolve(open.result)
   open.onerror=()=>reject(Error('OFFLINE_IDB_UNAVAILABLE'))
  }).catch(()=>null)
  if(!db)return []
  try{
   return await new Promise((resolve,reject)=>{
    const rows=db.transaction('operations').objectStore('operations').getAll()
    rows.onerror=()=>reject(Error('OFFLINE_IDB_READ_FAILED'))
    rows.onsuccess=()=>resolve(rows.result.filter(row=>row.type==='message'&&row?.payload?.body===marker&&(!channelId||row?.payload?.channel_id===channelId)).map(row=>row.id))
   })
  }finally{db.close()}
 },{marker:body,channelId:channel})
}
export async function proveOfflineChat(context,page,appOrigin){
 assert.equal(process.env.BOT_DB_URL,socket)
 assert.equal(process.env.BOT_SUPABASE_URL,project)
 assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,project)
 assert.equal(process.env.VITE_SUPABASE_ANON_KEY,'sb_publishable_loopback_rehearsal_only')
 const marker='Standalone offline chat QA '+process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT
 assert.equal(countMessage(marker),0,'FIXTURE_NEEDS_A_NEW_RUN')
 const response=await page.goto(appOrigin+'/chat',{waitUntil:'domcontentloaded',timeout:16000})
 assert.equal(response?.status(),200,'OFFLINE_CHAT_PAGE_UNAVAILABLE')
 assert.equal(new URL(page.url()).pathname,'/chat')
 const input=page.locator('textarea[maxlength="4000"]')
 await input.waitFor({state:'visible',timeout:15000})
 await context.setOffline(true)
 try{
  assert.equal(await page.evaluate(()=>navigator.onLine),false,'CHROMIUM_EXPECTED_OFFLINE')
  await input.fill(marker)
  await page.locator('[data-action="chat-send"]').click()
  let queued=[]
  for(let i=0;i<30&&!queued.length;i++){
   queued=await readOperationIds(page,marker)
   if(!queued.length)await delay(100)
  }
  assert.equal(queued.length,1,'EXPECTED_ONE_REAL_INDEXEDDB_OPERATION')
  const [operation]=queued
  assert.match(operation,uuid)
  assert.equal(countMessage(marker),0,'MESSAGE_MUST_NOT_ARRIVE_OFFLINE')
  await context.setOffline(false)
  const deadline=Date.now()+15000
  while(Date.now()<deadline&&(countMessage(marker,operation)!==1||(await readOperationIds(page,marker)).length>0))await delay(300)
  assert.equal(countMessage(marker,operation),1,'RECONNECT_MUST_PERSIST_ONE_SIGNED_MESSAGE')
  assert.equal((await readOperationIds(page,marker)).length,0,'REPLAY_MUST_ACKNOWLEDGE_LOCAL_QUEUE')
  await context.setOffline(true)
  await context.setOffline(false)
  await delay(1100)
  assert.equal(countMessage(marker),1,'SECOND_RECONNECT_MUST_NOT_DUPLICATE_MESSAGE')
  return true
 }finally{await context.setOffline(false)}
}
