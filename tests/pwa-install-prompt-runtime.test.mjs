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

test('the actual install prompt keeps the last choice while browser storage changes mid-session',async t=>{
 const pwa=await import('../lib/pwa-install-prompt.ts')
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window')
 const storage=new Map(),events=[]
 let available=true
 const browser={
  navigator:{standalone:false},
  get localStorage(){
   if(!available)throw new DOMException('Storage was suspended','SecurityError')
   return {
    setItem:(key,value)=>storage.set(key,value),
    getItem:key=>storage.get(key)??null,
    removeItem:key=>storage.delete(key)
   }
  },
  dispatchEvent(event){events.push(event.type);return true},
 }
 t.after(()=>{
  Object.defineProperty(globalThis,'window',{configurable:true,value:browser})
  available=true
  pwa.clearQueuedPwaInstallPrompt(true)
  if(previous)Object.defineProperty(globalThis,'window',previous);else delete globalThis.window
 })
 delete globalThis.window
 assert.equal(pwa.isInstalledPwa(),false)
 pwa.queuePwaInstallPrompt()
 pwa.clearQueuedPwaInstallPrompt(true)
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:false,dismissedAt:0})
 Object.defineProperty(globalThis,'window',{configurable:true,value:browser})
 pwa.dismissPwaInstallPrompt(41)
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:false,dismissedAt:41})
 available=false
 pwa.queuePwaInstallPrompt()
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:true,dismissedAt:0})
 available=true
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:true,dismissedAt:0})
 pwa.dismissPwaInstallPrompt(42)
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:false,dismissedAt:42})
 assert.deepEqual(events,[pwa.PWA_INSTALL_PROMPT_EVENT])
 pwa.clearQueuedPwaInstallPrompt(true)
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:false,dismissedAt:0})
 assert.equal(pwa.isInstalledPwa(),false)
 browser.navigator.standalone=true
 assert.equal(pwa.isInstalledPwa(),true)
 browser.navigator.standalone=false
 browser.matchMedia=query=>{assert.equal(query,'(display-mode: standalone)');return {matches:true}}
 assert.equal(pwa.isInstalledPwa(),true)
})

test('a temporary storage outage does not undo a user’s install choice after reload',async t=>{
 const pending='upt-pwa-install-prompt-pending',dismissed='upt-pwa-install-dismissed'
 const state=new Map([[pending,'1']]);const previous=Object.getOwnPropertyDescriptor(globalThis,'window')
 let available=false
 Object.defineProperty(globalThis,'window',{configurable:true,value:{
  localStorage:{getItem:key=>state.get(key)??null,setItem(key,value){if(!available)throw new DOMException('Storage suspended','SecurityError');state.set(key,value)},removeItem(key){if(!available)throw new DOMException('Storage suspended','SecurityError');state.delete(key)}},
  dispatchEvent(){return true},
 }})
 t.after(()=>previous?Object.defineProperty(globalThis,'window',previous):delete globalThis.window)
 const pwa=await load('buffered-persistence')
 pwa.dismissPwaInstallPrompt(57)
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:false,dismissedAt:57})
 assert.equal(state.get(pending),'1','the blocked write has not changed persistent storage')
 available=true
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:false,dismissedAt:57})
 assert.equal(state.get(pending),undefined)
 assert.equal(state.get(dismissed),'57')
 assert.deepEqual((await load('new-page-after-dismissal')).readPwaInstallPrompt(),{pending:false,dismissedAt:57})
 available=false
 pwa.queuePwaInstallPrompt()
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:true,dismissedAt:0})
 available=true
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:true,dismissedAt:0})
 assert.deepEqual((await load('new-page-after-request')).readPwaInstallPrompt(),{pending:true,dismissedAt:0})
})

test('install reminder recovers from malformed persisted dismissals and a restored device clock without changing pending choice',async t=>{
 const {state,events}=fixture(t)
 const pwa=await import('../lib/pwa-install-prompt.ts')
 const dismissed='upt-pwa-install-dismissed'
 const now=Date.now()
 state.set(pwa.PWA_INSTALL_PROMPT_PENDING_KEY,'1')
 for(const raw of ['Infinity','1e400','-1','1.5','9007199254740992',String(now+24*60*60*1000),'41.0','+41','0041','4.1e1','0x29',' 41 ','	 ']){
  state.set(dismissed,raw)
  assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:true,dismissedAt:0},raw)
 }
 for(const time of [1,now-1,now]){
  state.set(dismissed,String(time))
  assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:true,dismissedAt:time})
 }
 assert.deepEqual(events,[],'reading recovered state does not request installation')
 pwa.dismissPwaInstallPrompt(now)
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:false,dismissedAt:now})
 pwa.queuePwaInstallPrompt()
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:true,dismissedAt:0})
 assert.deepEqual(events,[pwa.PWA_INSTALL_PROMPT_EVENT])
 pwa.clearQueuedPwaInstallPrompt(true)
})

test('install detection uses the remaining browser signal when the other is unavailable',async t=>{
 const {isInstalledPwa,queuePwaInstallPrompt,readPwaInstallPrompt}=await load('signal-fallback')
 fixture(t)
 const restricted=()=>{throw new DOMException('Signal unavailable','NotSupportedError')}
 window.matchMedia=restricted
 window.navigator={standalone:true}
 assert.equal(isInstalledPwa(),true,'an installed iOS app stays installed if media queries cannot run')
 Object.defineProperty(window,'navigator',{configurable:true,get:restricted})
 window.matchMedia=()=>({matches:true})
 assert.equal(isInstalledPwa(),true,'an installed display mode does not need navigator')
 window.matchMedia=()=>({matches:false})
 assert.equal(isInstalledPwa(),false,'an ordinary tab does not become an installed app')
 window.matchMedia=restricted
 assert.equal(isInstalledPwa(),false,'with no available signal, the optional install action remains usable')
 queuePwaInstallPrompt()
 assert.deepEqual(readPwaInstallPrompt(),{pending:true,dismissedAt:0})
})

test('the real install prompt keeps push eligibility when iOS or display-mode detection degrades',async t=>{
 const pwa=await import('../lib/pwa-install-prompt.ts')
 const {events}=fixture(t)
 const unavailable=()=>{throw new DOMException('Signal unavailable','NotSupportedError')}
 window.matchMedia=unavailable
 window.navigator={standalone:true}
 assert.equal(pwa.isInstalledPwa(),true)
 Object.defineProperty(window,'navigator',{configurable:true,get:unavailable})
 assert.equal(pwa.isInstalledPwa(),false)
 window.matchMedia=()=>undefined
 assert.equal(pwa.isInstalledPwa(),false)
 window.matchMedia=()=>({matches:true})
 assert.equal(pwa.isInstalledPwa(),true)
 assert.deepEqual(events,[],'detection must not request installation')
})

test('A later blocked storage read preserves the previously confirmed install and dismissal choices',async t=>{
 const pwa=await import('../lib/pwa-install-prompt.ts')
 const preceding=Object.getOwnPropertyDescriptor(globalThis,'window'), values=new Map(), events=[]
 let readsAvailable=true, writesAvailable=true
 const storage={
  getItem(key){if(!readsAvailable)throw new DOMException('Storage suspended','SecurityError');return values.get(key)??null},
  setItem(key,value){if(!writesAvailable)throw new DOMException('Storage suspended','SecurityError');values.set(key,value)},
  removeItem(key){if(!writesAvailable)throw new DOMException('Storage suspended','SecurityError');values.delete(key)},
 }
 Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage:storage,dispatchEvent:event=>events.push(event.type)}})
 t.after(()=>{readsAvailable=writesAvailable=true;pwa.clearQueuedPwaInstallPrompt(true)
  if(preceding)Object.defineProperty(globalThis,'window',preceding);else delete globalThis.window
 })
 pwa.queuePwaInstallPrompt()
 readsAvailable=false
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:true,dismissedAt:0})
 pwa.dismissPwaInstallPrompt(219)
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:false,dismissedAt:219})
 readsAvailable=true
 // A confirmed change from another tab remains authoritative once available.
 values.set('upt-pwa-install-dismissed','220')
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:false,dismissedAt:220})
 readsAvailable=false
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:false,dismissedAt:220})
 writesAvailable=false
 pwa.queuePwaInstallPrompt()
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:true,dismissedAt:0})
 readsAvailable=writesAvailable=true
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:true,dismissedAt:0})
 assert.deepEqual(events,[pwa.PWA_INSTALL_PROMPT_EVENT,pwa.PWA_INSTALL_PROMPT_EVENT])
})

test('the canonical PWA install module reconciles optional browser APIs without forgetting the user decision',async t=>{
 const pwa=await import('../lib/pwa-install-prompt.ts')
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window'),values=new Map(),events=[]
 const dismissed='upt-pwa-install-dismissed',pending=pwa.PWA_INSTALL_PROMPT_PENDING_KEY
 let allowed=true
 const unavailable=()=>{throw new DOMException('Optional browser service unavailable','NotSupportedError')}
 const w={
  get localStorage(){
   if(!allowed)return unavailable()
   return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}
  },
  dispatchEvent:event=>events.push(event.type),
 }
 t.after(()=>{
  Object.defineProperty(globalThis,'window',{configurable:true,value:w})
  allowed=true;pwa.clearQueuedPwaInstallPrompt(true)
  if(previous)Object.defineProperty(globalThis,'window',previous);else delete globalThis.window
 })
 delete globalThis.window
 pwa.dismissPwaInstallPrompt()
 assert.equal(pwa.isInstalledPwa(),false)
 Object.defineProperty(globalThis,'window',{configurable:true,value:w})
 w.navigator={standalone:true}
 w.matchMedia=unavailable
 assert.equal(pwa.isInstalledPwa(),true)
 w.matchMedia=()=>undefined
 assert.equal(pwa.isInstalledPwa(),true)
 w.navigator=undefined
 assert.equal(pwa.isInstalledPwa(),false)
 Object.defineProperty(w,'navigator',{configurable:true,get:unavailable})
 assert.equal(pwa.isInstalledPwa(),false)
 pwa.queuePwaInstallPrompt()
 assert.equal(values.get(pending),'1')
 allowed=false
 const stamp=Date.now()
 pwa.dismissPwaInstallPrompt()
 const observed=pwa.readPwaInstallPrompt()
 assert.equal(observed.pending,false)
 assert.ok(observed.dismissedAt>=stamp&&observed.dismissedAt<=Date.now())
 assert.equal(values.get(pending),'1','blocked browser storage did not persist the change yet')
 allowed=true
 assert.deepEqual(pwa.readPwaInstallPrompt(),observed)
 assert.equal(values.get(dismissed),String(observed.dismissedAt))
 assert.equal(values.has(pending),false)
 pwa.clearQueuedPwaInstallPrompt()
 assert.deepEqual(pwa.readPwaInstallPrompt(),observed,'closing optional install UI is not a successful installation')
 pwa.clearQueuedPwaInstallPrompt(true)
 assert.deepEqual(pwa.readPwaInstallPrompt(),{pending:false,dismissedAt:0})
 assert.deepEqual(events,[pwa.PWA_INSTALL_PROMPT_EVENT])
})

test('PWA peers react to installation changes and storage reset, not unrelated preferences',async()=>{
 const {isPwaInstallStorageChange,PWA_INSTALL_PROMPT_PENDING_KEY}=await import('../lib/pwa-install-prompt.ts')
 assert.equal(isPwaInstallStorageChange(PWA_INSTALL_PROMPT_PENDING_KEY),true)
 assert.equal(isPwaInstallStorageChange('upt-pwa-install-dismissed'),true)
 assert.equal(isPwaInstallStorageChange(null),true)
 assert.equal(isPwaInstallStorageChange('upt-locale'),false)
 assert.equal(isPwaInstallStorageChange('upt-pwa-install-dismissed-archive'),false)
})
