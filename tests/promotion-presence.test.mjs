import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {PROMOTION_PRESENCE_INTERVAL_MS as minute,promotionPresenceMinutes,watchPromotionPresence} from "../lib/promotion-presence.ts"

const settle=()=>new Promise(resolve=>setImmediate(resolve))
function fixture(){
 const document=Object.assign(new EventTarget(),{visibilityState:"hidden"})
 const window=Object.assign(new EventTarget(),{
  setInterval(fn,ms){assert.equal(ms,minute);timer=fn;return 42},
  clearInterval(id){assert.equal(id,42);timer=null},
 })
 let timer=null,now=minute,online=true
 return {
  env:{document,window,online:()=>online,now:()=>now},
  show(){document.visibilityState="visible";document.dispatchEvent(new Event("visibilitychange"))},
  hide(){document.visibilityState="hidden";document.dispatchEvent(new Event("visibilitychange"))},
  advance(){now+=minute;timer?.()},
  offline(){online=false},
  reconnect(){online=true;window.dispatchEvent(new Event("online"))},
 }
}

test("Promotion presence runs only when visible and connected, with rapid focus changes deduplicated",async()=>{
 const f=fixture(),clock=[]
 let count=0
 const stop=watchPromotionPresence(f.env,async()=>{count++},value=>clock.push(value))
 await settle()
 assert.equal(count,0)
 f.advance();f.show();await settle()
 assert.equal(count,1)
 f.hide();f.show();await settle()
 assert.equal(count,1)
 f.offline();f.advance();await settle()
 assert.equal(count,1)
 assert.equal(clock.at(-1),minute*3,"the displayed age must advance while the network is down")
 f.reconnect();await settle()
 assert.equal(count,2)
 stop()
 f.advance();f.reconnect();await settle()
 assert.equal(count,2)
})

test("slow queries do not overlap and failures do not stop the next tick",async()=>{
 const f=fixture()
 let reject,requests=[]
 const stop=watchPromotionPresence(f.env,signal=>{
  requests.push(signal)
  return new Promise((resolve,rejection)=>{reject=rejection})
 })
 f.show();await settle()
 f.advance();f.reconnect();await settle()
 assert.equal(requests.length,1)
 reject(new Error("network"))
 await settle();f.advance();await settle()
 assert.equal(requests.length,2)
 stop()
 assert.equal(requests[1].aborted,true)
 reject(new Error("aborted"))
 await settle()
})

test("missing and invalid timestamps remain unknown; valid presence ages accurately",()=>{
 const now=Date.parse("2026-12-03T22:30:00Z")
 assert.equal(promotionPresenceMinutes(undefined,now),null)
 assert.equal(promotionPresenceMinutes("invalid",now),null)
 assert.equal(promotionPresenceMinutes("2026-12-03T22:27:00Z",now),3)
 assert.equal(promotionPresenceMinutes("2026-12-03T22:15:00Z",now),15)
 assert.equal(promotionPresenceMinutes("2026-12-03T22:31:00Z",now),0)
})

test("authorized shared layout writes presence and one signed directory read feeds all groups",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8")
 const layout=read("app/(app)/portals/promotion/layout.tsx")
 const page=read("app/(app)/portals/promotion/staff/page.tsx")
 const heartbeat=read("components/promotion/promotion-presence.tsx")
 const staff=read("components/promotion/promotion-staff-list.tsx")
 assert.ok(layout.indexOf('canOpenPortal("promotion"')<layout.indexOf("<PromotionPresence userId={current.id}"))
 assert.equal((layout.match(/<PromotionPresence /g)??[]).length,1)
 assert.match(heartbeat,/rpc\("upt_promotion_presence_ping"\)\.abortSignal\(signal\)/)
 assert.equal((page.match(/<PromotionStaffDirectory /g)??[]).length,1)
 assert.match(page,/<PromotionStaffDirectory key=\{current.id\}/)
 assert.equal((staff.match(/rpc\("upt_promotion_presence",undefined,\{get:true\}\)/g)??[]).length,1)
 assert.doesNotMatch(staff,/presence_ping/)
 assert.match(staff,/if\(!signal.aborted&&!error&&Array.isArray\(data\)\)/)
 assert.match(staff,/groups.map\(group=>/)
})
