import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {channelTitle,chatCopy,visibleChatChannels} from "../src/shared/chat-ui.ts"
import {languages} from "../src/shared/i18n.ts"
import {canRememberRoute,resolvePortalPreference} from "../src/shared/portal-preference.ts"

const uid="11111111-1111-4111-8111-111111111111"
const promotion={userId:uid,role:"staff",isOwner:false,portals:["promotion"]}
const eventOnly={...promotion,portals:["events"]}
const both={...promotion,portals:["events","promotion","administration"]}
const channels=[
 {id:"1",kind:"organization",name:"Algemene chat promotie"},
 {id:"2",kind:"organization",name:"Algemene chat evenementen"},
 {id:"3",kind:"organization",name:"Admin · Administratie"},
 {id:"4",kind:"event",name:"Evenement XYZ"},
 {id:"5",kind:"private",name:"Persoonlijk"},
]
test("promotion sees only its canonical group chat; events and admins keep authorized channel list",()=>{
 assert.deepEqual(visibleChatChannels(channels,"promotion").map(x=>x.id),["1"])
 assert.deepEqual(visibleChatChannels(channels,"events"),channels)
 assert.deepEqual(visibleChatChannels([{id:"other",kind:"private",name:"Algemene chat promotie"}],"promotion"),[])
})
test("promotion-only user can resume exactly one own chat route, not events or finance",()=>{
 assert.equal(canRememberRoute("/portals/promotion/chat",promotion),true)
 assert.equal(canRememberRoute("/chat",promotion),false)
 assert.equal(canRememberRoute("/portals/administration",promotion),false)
 assert.equal(resolvePortalPreference("/portals/promotion/chat",eventOnly),"/overview")
 assert.equal(resolvePortalPreference("/portals/promotion/chat",both),"/portals/promotion/chat")
})
test("fixed room labels and live messages remain distinct in four languages",()=>{
 for(const locale of languages){
  const labels=chatCopy(locale)
  for(const key of ["channels","loading","historyError","empty","you","moderated","readers","readersFailed","noReaders","send","queued","partial","accountFailed","retry","discard","parity"])
   assert.ok(labels[key].trim().length>=2,locale+":"+key)
  assert.ok(channelTitle("Algemene chat promotie",locale).length>2)
  assert.ok(channelTitle("Admin · Administratie",locale).length>2)
  assert.equal(channelTitle("User-created room",locale),"User-created room")
 }
})
test("promotion uses the guarded shared chat and signed, bounded read receipts",()=>{
 const read=p=>readFileSync(new URL("../src/"+p,import.meta.url),"utf8")
 const main=read("screens/original-application.tsx")
 const promotionUI=readFileSync(new URL("../../app/(app)/portals/promotion/page.tsx",import.meta.url),"utf8")
 const promotionChat=readFileSync(new URL("../../app/(app)/portals/promotion/chats/page.tsx",import.meta.url),"utf8")
 const original=path=>readFileSync(new URL("../../"+path,import.meta.url),"utf8")
 const shared=original("app/(app)/chat/page.tsx"),chat=original("components/crew/chat-client.tsx")
 assert.ok(main.includes('main-source/app/(app)/portals/promotion/layout.tsx'))
 assert.ok(main.includes('<PromotionLayout>'))
 assert.ok(promotionUI.includes('href="/portals/promotion/chats"'))
 assert.ok(promotionChat.includes('<SharedChatPage promotionOnly'))
 assert.ok(!promotionUI.includes('href="/chat"'))
 assert.ok(shared.includes("promotionOnly?await s.rpc('upt_promotion_directory').abortSignal(chatSignal):null"))
 assert.ok(shared.includes("privatePeerRows.some(peer=>peer.channel_id===channel.id)"))
 assert.ok(shared.includes("chatBasePath={promotionOnly?'/portals/promotion/chats'"))
 assert.ok(chat.includes("rpc('upt_chat_message_readers' as never,{p_message:messageId} as never).abortSignal(signal)"))
 assert.ok(chat.includes("withRequestDeadline(8000,signal=>createClient()"))
 assert.ok(chat.includes("confirmedChatReaders(data,error)"))
 assert.ok(!chat.includes("service_role"))
})
