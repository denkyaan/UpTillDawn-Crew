import assert from 'node:assert/strict'
import test from 'node:test'

const load=mode=>import('../lib/pwa-install-prompt.ts?mode='+mode)
function fixture(t,blocked=false){
 const state=new Map(), events=[]
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window')
 Object.defineProperty(globalThis,'window',{configurable:true,value:{
  get localStorage(){
   if(blocked==='getter')throw new DOMException('Storage denied','SecurityError')
   return {
    setItem(key,value){if(blocked)throw new DOMException('Quota','QuotaExceededError');state.set(key,value)},
    getItem(key){if(blocked===true)throw new DOMException('Storage denied','SecurityError');return state.get(key)??null},
    removeItem(key){if(blocked)throw new DOMException('Storage denied','SecurityError');state.delete(key)},
   }
  },
  dispatchEvent(event){events.push(event.type);return true},
 }})
 t.after(()=>previous?Object.defineProperty(globalThis,'window',previous):delete globalThis.window)
 return {state,events}
}
test('a storage failure cannot break confirmed signup or prevent the device install event',async t=>{
 const {events}=fixture(t,'getter')
 const {queuePwaInstallPrompt,PWA_INSTALL_PROMPT_EVENT}=await load('throw')
 assert.doesNotThrow(queuePwaInstallPrompt)
 assert.deepEqual(events,[PWA_INSTALL_PROMPT_EVENT])
})
for(const mode of [true,'write-only'])test('installation remains optional with restricted storage: '+mode,async t=>{
 fixture(t,mode)
 const {queuePwaInstallPrompt,readPwaInstallPrompt,dismissPwaInstallPrompt,clearQueuedPwaInstallPrompt}=await load('memory-'+mode)
 assert.deepEqual(readPwaInstallPrompt(),{pending:false,dismissedAt:0})
 queuePwaInstallPrompt()
 assert.deepEqual(readPwaInstallPrompt(),{pending:true,dismissedAt:0})
 dismissPwaInstallPrompt(37)
 assert.deepEqual(readPwaInstallPrompt(),{pending:false,dismissedAt:37})
 queuePwaInstallPrompt()
 assert.deepEqual(readPwaInstallPrompt(),{pending:true,dismissedAt:0})
 clearQueuedPwaInstallPrompt(true)
 assert.deepEqual(readPwaInstallPrompt(),{pending:false,dismissedAt:0})
})
test('working browser storage remains the source across page mounts',async t=>{
 const {state}=fixture(t)
 const key='upt-pwa-install-dismissed'
 const {PWA_INSTALL_PROMPT_PENDING_KEY,queuePwaInstallPrompt,dismissPwaInstallPrompt,readPwaInstallPrompt}=await load('working')
 state.set(key,'not a timestamp')
 assert.deepEqual(readPwaInstallPrompt(),{pending:false,dismissedAt:0})
 queuePwaInstallPrompt()
 assert.equal(state.get(PWA_INSTALL_PROMPT_PENDING_KEY),'1')
 assert.equal(state.has(key),false)
 dismissPwaInstallPrompt(41)
 assert.equal(state.get(key),'41')
 assert.equal(state.has(PWA_INSTALL_PROMPT_PENDING_KEY),false)
})
test('server rendering has no installation state or side effect',async()=>{
 const {queuePwaInstallPrompt,clearQueuedPwaInstallPrompt,readPwaInstallPrompt}=await load('server')
 assert.doesNotThrow(queuePwaInstallPrompt)
 assert.doesNotThrow(clearQueuedPwaInstallPrompt)
 assert.deepEqual(readPwaInstallPrompt(),{pending:false,dismissedAt:0})
})

test('installed-app detection distinguishes browser tabs, display mode, and iOS',async t=>{
 const {isInstalledPwa}=await load('display-mode')
 assert.equal(isInstalledPwa(),false,'server rendering')
 fixture(t)
 window.navigator={}
 assert.equal(isInstalledPwa(),false,'browser without matchMedia')
 window.matchMedia=query=>{assert.equal(query,'(display-mode: standalone)');return {matches:false}}
 assert.equal(isInstalledPwa(),false,'ordinary browser tab')
 window.navigator.standalone=true
 assert.equal(isInstalledPwa(),true,'iOS home-screen app')
 window.navigator.standalone=false
 window.matchMedia=()=>({matches:true})
 assert.equal(isInstalledPwa(),true,'standalone display mode')
})
