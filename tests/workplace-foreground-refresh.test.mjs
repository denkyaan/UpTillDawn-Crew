import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {installWorkplaceRefresh} from "../lib/workplace-refresh.ts"

function fixture(){
 const windowTarget=new EventTarget()
 const documentTarget=Object.assign(new EventTarget(),{visibilityState:"visible"})
 let online=true,now=0,refreshes=0,tick,timerCleared=false
 windowTarget.setInterval=(callback,delay)=>{
  assert.equal(delay,15_000)
  tick=callback
  return 42
 }
 windowTarget.clearInterval=id=>{assert.equal(id,42);timerCleared=true}
 const cleanup=installWorkplaceRefresh(()=>refreshes++,{
  windowTarget,documentTarget,isOnline:()=>online,now:()=>now,
 })
 return {
  event:(type)=>windowTarget.dispatchEvent(new Event(type)),
  pageShow:(persisted)=>windowTarget.dispatchEvent(Object.assign(new Event("pageshow"),{persisted})),
  visible:(value)=>{documentTarget.visibilityState=value?"visible":"hidden";documentTarget.dispatchEvent(new Event("visibilitychange"))},
  setOnline:(value)=>online=value,
  at:(value)=>now=value,
  tick:()=>tick(),
  reads:()=>refreshes,
  cleaned:()=>timerCleared,
  cleanup,
 }
}

test("the personnel dashboard mounts the bounded refresh automation",()=>{
 const component=readFileSync("components/crew/staff-workplace-personnel.tsx","utf8")
 const dashboard=readFileSync("app/(app)/page.tsx","utf8")
 assert.match(dashboard,/<StaffWorkplacePersonnel people=\{staffLivePeople\}/)
 assert.match(component,/useEffect\(\(\)=>installWorkplaceRefresh\(\(\)=>router\.refresh\(\)\),\[router\]\)/)
})

test("workplace roster refreshes on foreground and reconnect, not while hidden or offline",()=>{
 const ui=fixture()
 ui.pageShow(false)
 assert.equal(ui.reads(),0)
 ui.visible(false)
 ui.tick()
 ui.event("focus")
 assert.equal(ui.reads(),0)
 ui.at(20_000)
 ui.visible(true)
 ui.event("focus")
 ui.pageShow(true)
 ui.tick()
 assert.equal(ui.reads(),1)
 ui.setOnline(false)
 ui.at(60_000)
 ui.event("focus")
 ui.tick()
 assert.equal(ui.reads(),1)
 ui.setOnline(true)
 ui.event("online")
 assert.equal(ui.reads(),2)
 ui.at(75_000)
 ui.pageShow(true)
 assert.equal(ui.reads(),3)
 ui.at(90_000)
 ui.tick()
 assert.equal(ui.reads(),4)
 ui.cleanup()
 assert.equal(ui.cleaned(),true)
 ui.at(105_000)
 ui.event("online")
 ui.event("focus")
 ui.pageShow(true)
 ui.visible(true)
 ui.tick()
 assert.equal(ui.reads(),4)
})

test("reconnect in the background refreshes on the next foreground instead",()=>{
 const ui=fixture()
 ui.visible(false)
 ui.setOnline(false)
 ui.at(15_000)
 ui.tick()
 ui.setOnline(true)
 ui.event("online")
 assert.equal(ui.reads(),0)
 ui.at(20_000)
 ui.visible(true)
 ui.event("focus")
 assert.equal(ui.reads(),1)
 ui.cleanup()
})
