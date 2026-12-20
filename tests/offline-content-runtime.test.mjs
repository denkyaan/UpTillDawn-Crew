import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createContext,Script} from 'node:vm'

const rendererPath=fileURLToPath(new URL('../public/offline-content.js',import.meta.url))
const renderer=new Script(readFileSync(rendererPath,'utf8'),{filename:rendererPath})
const actor='sample-crew-member'
const eventDate='2026-03-16T18:00:00Z'

class Element {
 constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this.attributes={};this.textContent='';this.innerHTML=''}
 append(...children){this.children.push(...children)}
 insertBefore(child,before){const i=this.children.indexOf(before);assert.notEqual(i,-1);this.children.splice(i,0,child)}
 setAttribute(name,value){this.attributes[name]=value}
 *walk(){yield this;for(const child of this.children)yield*child.walk()}
}

function offlineFixture({locale='nl-BE',navigatorLanguage,activeUser=actor,content,documents=[],failRead,stallRead,failedBlob,queuePanel=true,mainExists=true}={}){
 const main=new Element('main'),queue=queuePanel?new Element('section'):null
 const status=new Element('p'),opened=[],closed=[],writes=[],events=[],documentBlobs=[],contentKeys=[]
 if(queue)main.append(queue)
 let rejectNextWrite=false,serial=0,heldOpen=null,holdNextOpen=false,heldWrite=null,holdNextWrite=false
 const timers=new Map()
 let timerId=0,stalled
 const resultAsync=result=>{const request={result};queueMicrotask(()=>request.onsuccess());return request}
 const read=(store,value)=>{
  if(store===stallRead){stalled={result:value};return stalled}
  if(store!==failRead)return resultAsync(value)
  const request={error:new Error('offline cache read interrupted')}
  queueMicrotask(()=>request.onerror());return request
 }
 const stores={
  'uptilldawn-offline-shell':{
   meta:{get:key=>resultAsync(key==='activeUserId'&&activeUser?{value:activeUser}:undefined)},
  },
  'uptilldawn-offline-content':{
   content:{get:key=>{contentKeys.push(key);return read('content',content)}},
   documents:{getAll:()=>read('documents',documents)},
  },
  'uptilldawn-operations':{},
 }
 const indexedDB={open(name){
  assert.ok(Object.hasOwn(stores,name),name)
  opened.push(name)
  const db={
   close(){closed.push(name)},
   transaction(store,mode){
    if(mode==='readwrite'){
     assert.equal(name,'uptilldawn-operations');assert.equal(store,'operations')
     const tx={objectStore:key=>{
      assert.equal(key,store)
      return {put:value=>{
       queueMicrotask(()=>{
        if(rejectNextWrite){rejectNextWrite=false;tx.error=new Error('disk unavailable');tx.onabort()}
        else {writes.push(JSON.parse(JSON.stringify(value)));tx.oncomplete()}
       })
      }}
     }}
     if(holdNextWrite){
     holdNextWrite=false
     tx.objectStore=()=>({put(){}})
     tx.abort=()=>queueMicrotask(()=>tx.onabort())
     heldWrite=tx
    }
    return tx
    }
    assert.ok(Object.hasOwn(stores[name],store),store)
    return {objectStore:key=>{assert.equal(key,store);return stores[name][store]}}
   },
  }
  if(name==='uptilldawn-operations'&&holdNextOpen){
   holdNextOpen=false
   heldOpen={result:db}
   return heldOpen
  }
  return resultAsync(db)
 }}
 renderer.runInContext(createContext({
  indexedDB,navigator:{languages:[locale],language:navigatorLanguage},
  document:{querySelector:selector=>selector==='main'&&mainExists?main:null,
   getElementById:name=>name==='queue'?queue:name==='offlineActionStatus'?status:null,
   createElement:tag=>new Element(tag)},
  crypto:{randomUUID:()=>`fixture-op-${++serial}`},
  Blob,URL:{createObjectURL:blob=>{
   if(!(blob instanceof Blob)||blob===failedBlob)throw new TypeError('object URL unavailable')
   documentBlobs.push(blob);return 'blob:http://127.0.0.1/fixture'
  }},
  Event,setTimeout:(fn,delay)=>{timers.set(++timerId,{fn,delay});return timerId},clearTimeout:id=>timers.delete(id),
  window:{dispatchEvent:event=>events.push(event.type)},
 }))
 const flush=()=>new Promise(resolve=>setImmediate(resolve))
 const action=(name,which=0)=>[...main.walk()].filter(el=>el.dataset.offlineAction===name)[which]
 const markup=()=>[...main.walk()].map(el=>el.innerHTML||el.textContent).join('\n')
 return {main,status,opened,closed,writes,events,documentBlobs,contentKeys,flush,action,markup,
  failNextWrite:()=>{rejectNextWrite=true},holdOpen:()=>{holdNextOpen=true},heldOpen:()=>heldOpen,
  holdWrite:()=>{holdNextWrite=true},heldWrite:()=>heldWrite,
  expire:delay=>[...timers.values()].filter(timer=>timer.delay===delay).forEach(timer=>timer.fn()),
  finishRead:()=>stalled?.onsuccess?.()}
}

test('standalone offline page never loads a personal snapshot without an active local user',async()=>{
 const f=offlineFixture({activeUser:null,content:{tasks:[{title:'Cached task'}]},documents:[{userId:actor,title:'Cached doc'}]})
 await f.flush()
 assert.deepEqual(f.opened,['uptilldawn-offline-shell'])
 assert.deepEqual(f.closed,f.opened)
 assert.doesNotMatch(f.markup(),/Cached task|Cached doc/)
 assert.deepEqual(f.writes,[])
})

test('an active user can read a document-only cache without showing another user’s document',async()=>{
 const ownBlob=new Blob(['fixture'])
 const f=offlineFixture({documents:[{userId:actor,blob:ownBlob,title:'Eigen briefing',event_name:'Fixture',file_name:'briefing.txt'},
  {userId:'different-crew-member',title:'Ander bestand',blob:new Blob(['other'])}]})
 await f.flush()
 assert.deepEqual(f.contentKeys,[actor])
 assert.deepEqual(f.documentBlobs,[ownBlob])
 assert.match(f.markup(),/Eigen briefing/)
 assert.match(f.markup(),/download="briefing.txt"/)
 assert.doesNotMatch(f.markup(),/Ander bestand/)
 assert.deepEqual(f.closed,f.opened)
})

test('cached operations render agenda, emergency info, instructions and inventory after an offline restart',async()=>{
 const f=offlineFixture({queuePanel:false,content:{
  savedAt:eventDate,events:[{id:'e',name:'Festival & opbouw',address:'Brussel',start_at:eventDate,end_at:eventDate,status:'open'}],
  workplaces:[{id:'w',name:'Toog',description:'Dicht bij podium'}],
  shifts:[{role_name:'Barploeg',scheduled_start:eventDate,scheduled_end:eventDate,status:'accepted'}],
  emergency:[{event_name:'Crew festival',emergency_number:'112',event_address:'Poort 2',first_aid_contact:'EHBO-team'}],
  briefings:[{kind:'personal',title:'Briefing ingang',version:3,body:'Rails vrijhouden'}],
  tasks:[{title:'Verdeel materiaal',status:'open',description:'Breng naar de toog'}],
  incidents:[{status:'open',message:'Lichten defect',created_at:eventDate,escalated_at:eventDate}],
  inventoryItems:[{id:'m',workplace_id:'w',name:'Walkietalkie'}],inventoryIssues:[{item_id:'m',outstanding_quantity:2}],
 }})
 await f.flush()
 for(const value of ['Festival &amp; opbouw','Brussel','Dicht bij podium','Barploeg','112','Poort 2','EHBO-team','Briefing ingang','Rails vrijhouden','Verdeel materiaal','Lichten defect','Walkietalkie','Laatst online bijgewerkt']){
  assert.ok(f.markup().includes(value),value)
 }
 assert.deepEqual(f.writes,[])
})

const savedTask={tasks:[{title:'Cached operations task'}]}
const ownDoc=(blob,title='Cached own briefing')=>({userId:actor,blob,title,event_name:'Fixture',file_name:'briefing.txt'})
test('one unreadable cached document never hides the offline agenda or other readable files',async()=>{
 const good=new Blob(['briefing']),failedBlob=new Blob(['unavailable'])
 const f=offlineFixture({content:savedTask,failedBlob,documents:[
  null,ownDoc(undefined,'Missing file'),ownDoc(failedBlob,'Unavailable object URL'),ownDoc(good),
  {...ownDoc(new Blob(['private']),'Different account'),userId:'other'},
 ]})
 await f.flush()
 assert.match(f.markup(),/Cached operations task/)
 assert.match(f.markup(),/Cached own briefing/)
 assert.doesNotMatch(f.markup(),/Missing file|Unavailable object URL|Different account/)
 assert.deepEqual(f.documentBlobs,[good])
 assert.deepEqual(f.closed,f.opened)
})

for(const failRead of ['content','documents']){
 test(`one failed offline store read leaves the independent ${failRead==='content'?'documents':'operations'} usable`,async()=>{
  const f=offlineFixture({content:savedTask,documents:[ownDoc(new Blob(['briefing']))],failRead})
  await f.flush()
  assert.match(f.markup(),failRead==='content'?/Cached own briefing/:/Cached operations task/)
  assert.doesNotMatch(f.markup(),failRead==='content'?/Cached operations task/:/Cached own briefing/)
  assert.deepEqual(f.contentKeys,[actor])
  assert.deepEqual(f.closed,f.opened)
  assert.deepEqual(f.writes,[])
 })
}

test('minimal and complete cached entries retain their own fallback labels and optional instructions',async()=>{
 const f=offlineFixture({locale:null,navigatorLanguage:'de-DE',content:{
  savedAt:'unknown time',
  events:[{id:'e',name:'Wiederaufbau',start_at:eventDate,end_at:eventDate,status:'open'}],
  workplaces:[{id:'w',name:'Toog'}],
  shifts:[{role_name:'Crew',scheduled_start:eventDate,scheduled_end:eventDate,status:'open',response_status:'accepted'}],
  emergency:[
   {event_name:'Fixture A',emergency_number:'112'},
   {event_name:'Fixture B',emergency_number:'112',security_contact:'Crew reference',assembly_point:'West gate',procedure:'Use alternate exit'},
  ],
  briefings:[{kind:'shared',title:'Shared notes',version:2,body:'Read before start'}],
  tasks:[{title:'Short task',status:'open'}],
  incidents:[{status:'closed',message:'All clear',escalated_at:eventDate,resolved_at:eventDate,created_at:eventDate}],
  inventoryItems:[{id:'a',workplace_id:'w',name:'Torch'}],inventoryIssues:[{item_id:'other',outstanding_quantity:1},{item_id:'a'}],
  checklists:[{title:'Checklist without items',workplace_id:'w'}],
 },documents:[{...ownDoc(new Blob(['briefing'])),description:'Read the briefing first'}]})
 await f.flush()
 for(const value of ['Veranstaltungen offline','Wiederaufbau','accepted','Sicherheitsdienst: Crew reference','West gate','Use alternate exit','Shared notes','Short task','All clear','Torch','Checklist without items · Toog','Read the briefing first'])
  assert.ok(f.markup().includes(value),value)
 assert.doesNotMatch(f.markup(),/Invalid Date|Zuletzt online aktualisiert|ESKALIERT|Persönlich · Shared notes|ausstehend [01]/)
 assert.deepEqual(f.writes,[])
})

const copy={
 'nl-BE':['Afvinken','Heropenen','Inchecken +1','WACHT OP SYNC','Actie kon niet lokaal worden bewaard. Probeer opnieuw.'],
 'fr-BE':['Cocher','Rouvrir','Enregistrer une entrée +1','EN ATTENTE DE SYNC','Impossible d’enregistrer l’action localement. Réessayez.'],
 'en-GB':['Check off','Reopen','Check in +1','WAITING FOR SYNC','Could not save this action locally. Try again.'],
 'de-BE':['Abhaken','Wieder öffnen','Einchecken +1','WARTET AUF SYNC','Aktion konnte nicht lokal gespeichert werden. Versuche es erneut.'],
}
for(const [locale,[complete,reopen,guest,pending,failed]] of Object.entries(copy)){
 test(`offline controls gate photos and full entry counts, recover from local failure and queue only once (${locale})`,async()=>{
  const f=offlineFixture({locale,content:{
   checklists:[{title:'Fixture opening',description:'Kontrollokal',items:[
    {id:'photo',label:'Photo required',requires_photo:true},
    {id:'ready',label:'Completed',completed_at:eventDate,requires_photo:true},
    {id:'open',label:'Open'},
   ]}],
   guestlist:[{id:'full',name:'Full booking',spots_checked_in:2,spots_total:2},
    {id:'room',name:'Open booking',spots_checked_in:1,spots_total:2}],
  }})
  await f.flush()
  const button=(name,which=0)=>f.action(name,which).children[0]
  assert.equal(button(complete).disabled,true)
  assert.equal(button(guest).disabled,true)
  await Promise.all([button(complete).onclick(),button(guest).onclick()])
  assert.deepEqual(f.writes,[])
  const reopenControl=f.action(reopen),reopenButton=reopenControl.children[0]
  assert.equal(reopenButton.disabled,false)
  f.failNextWrite()
  await reopenButton.onclick()
  assert.equal(reopenButton.disabled,false)
  assert.equal(reopenControl.children[1].attributes.role,'status')
  assert.equal(reopenControl.children[1].textContent,failed)
  assert.deepEqual(f.events,[])
  await Promise.all([reopenButton.onclick(),reopenButton.onclick()])
  assert.equal(reopenButton.disabled,true)
  assert.equal(reopenButton.textContent,pending)
  await button(guest,1).onclick()
  assert.deepEqual(f.writes.map(({userId,type,payload})=>({userId,type,payload})),[
   {userId:actor,type:'checklist_item',payload:{item_id:'ready',complete:false}},
   {userId:actor,type:'guestlist_checkin',payload:{entry_id:'room',delta:1}},
  ])
  assert.deepEqual(f.events,['crew-queue-change','crew-queue-change'])
 })
}

test('without an active private layout the offline script never exposes cached data',async()=>{
 const f=offlineFixture({mainExists:false,content:{tasks:[{title:'Unrendered task'}]}})
 await f.flush()
 assert.doesNotMatch(f.markup(),/Unrendered task/)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.closed,f.opened)
})

test('the legacy offline sale buttons record only a local request, not a confirmed payment',async()=>{
 const f=offlineFixture({locale:'en-GB',content:{
  events:[{id:'e',name:'Fixture event'}],workplaces:[{id:'w',name:'Fixture merchandise'}],
  saleItems:[{id:'sku',event_id:'e',workplace_id:'w',name:'Fixture keyring',sale_price_cents:500,available_quantity:4}],
 }})
 await f.flush()
 assert.match(f.markup(),/Fixture keyring · €5\.00/)
 assert.match(f.markup(),/Fixture event · Fixture merchandise · 4 available/)
 assert.deepEqual(f.writes,[])
 const cash=f.action('Cash +1').children[0]
 const card=f.action('Card +1').children[0]
 await Promise.all([cash.onclick(),cash.onclick()])
 await Promise.all([card.onclick(),card.onclick()])
 for(const button of [cash,card])assert.equal(button.textContent,'WAITING FOR SYNC')
 assert.deepEqual(f.writes.map(({userId,type,payload})=>({userId,type,payload})),[
  {userId:actor,type:'sale',payload:{item_id:'sku',quantity:1,payment_method:'cash'}},
  {userId:actor,type:'sale',payload:{item_id:'sku',quantity:1,payment_method:'card'}},
 ])
 assert.deepEqual(f.events,['crew-queue-change','crew-queue-change'])
})


const oneChecklist={checklists:[{title:'Fixture',items:[{id:'one',label:'One'}]}]}
test('offline operations ignore an abandoned schema upgrade and close an abandoned successful connection',async()=>{
 const f=offlineFixture({content:oneChecklist})
 await f.flush()
 const action=f.action('Afvinken'),button=action.children[0]
 for(const reason of ['blocked','timeout']){
  f.holdOpen()
  const pending=button.onclick(),open=f.heldOpen()
  if(reason==='blocked')open.onblocked();else f.expire(2500)
  await pending
  assert.equal(button.disabled,false)
  assert.match(action.children[1].textContent,/Probeer opnieuw/)
  let aborted=0
  open.transaction={abort(){aborted++}}
  open.onupgradeneeded()
  assert.equal(aborted,1)
  open.onsuccess()
 }
 assert.equal(f.closed.filter(name=>name==='uptilldawn-operations').length,2)
 assert.deepEqual(f.writes,[])
 await button.onclick()
 assert.equal(f.writes.length,1)
 assert.deepEqual(f.events,['crew-queue-change'])
})

test('offline actions stay disabled once a timed-out transaction is committing, until the real result arrives',async()=>{
 const f=offlineFixture({content:oneChecklist})
 await f.flush()
 const action=f.action('Afvinken'),button=action.children[0]
 f.holdWrite()
 const aborted=button.onclick()
 await f.flush()
 f.expire(3500)
 await aborted
 assert.equal(button.disabled,false)
 assert.deepEqual(f.events,[])
 f.holdWrite()
 const committing=button.onclick()
 await f.flush()
 const tx=f.heldWrite()
 tx.abort=()=>{throw new Error('Already committing')}
 f.expire(3500)
 await f.flush()
 assert.equal(button.disabled,true)
 assert.equal(action.children[1].textContent,'')
 assert.deepEqual(f.events,[])
 tx.oncomplete()
 await committing
 assert.equal(button.textContent,'WACHT OP SYNC')
 assert.deepEqual(f.events,['crew-queue-change'])
})

test('first offline save prepares both stores and an upgrade preserves the existing operations store',async()=>{
 for(const startingNames of [[],['operations']]){
  const f=offlineFixture({content:oneChecklist})
  await f.flush()
  const button=f.action('Afvinken').children[0]
  f.holdOpen()
  const pending=button.onclick(),open=f.heldOpen()
  const names=new Set(startingNames),created=[]
  open.result.objectStoreNames={contains:name=>names.has(name)}
  open.result.createObjectStore=(name,options)=>{
   assert.equal(names.has(name),false)
   assert.equal(options.keyPath,'id')
   names.add(name);created.push(name)
  }
  open.onupgradeneeded()
  assert.deepEqual(created,startingNames.length?['uploads']:['operations','uploads'])
  assert.deepEqual(f.writes,[])
  open.onsuccess()
  await pending
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.events,['crew-queue-change'])
 }
})

test('offline restart with only an unreadable document cache retains the shell without advertising a saved briefing',async()=>{
 const f=offlineFixture({failRead:'documents',documents:[{userId:actor,title:'Fixture withheld',blob:new Blob(['demo'])}]})
 await f.flush()
 assert.deepEqual(f.opened,['uptilldawn-offline-shell','uptilldawn-offline-content'])
 assert.deepEqual(f.closed,f.opened)
 assert.doesNotMatch(f.markup(),/Fixture withheld|Offline operationele acties/)
 assert.deepEqual(f.documentBlobs,[])
 assert.deepEqual(f.writes,[])
})

test('offline checklist cache stays usable after the first local database-open error and stores the retry only once',async()=>{
 const f=offlineFixture({content:oneChecklist,locale:null,navigatorLanguage:undefined})
 await f.flush()
 const action=f.action('Afvinken'),button=action.children[0]
 f.holdOpen()
 const pending=button.onclick(),open=f.heldOpen()
 open.error=new Error('Temporary browser database open error')
 open.onerror()
 await pending
 assert.equal(button.disabled,false)
 assert.match(action.children[1].textContent,/Probeer opnieuw/)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.events,[])
 await Promise.all([button.onclick(),button.onclick()])
 assert.deepEqual(f.writes.map(({type,payload})=>({type,payload})),[{type:'checklist_item',payload:{item_id:'one',complete:true}}])
 assert.deepEqual(f.events,['crew-queue-change'])
 assert.match(f.status.textContent,/Actie lokaal bewaard/)
})

test('offline snapshot and document failures do not suppress the other verified briefing material',async()=>{
 const clean={userId:actor,title:'Saved entrance map',blob:new Blob(['fixture contents']),event_name:'Fixture event',file_name:'map.txt'}
 const item={kind:'personal',title:'Saved shift instructions',version:4,body:'Use side gate'}
 const partial=[
  [{failRead:'content',content:{briefings:[item]},documents:[clean]},'Saved entrance map','Saved shift instructions'],
  [{failRead:'documents',content:{briefings:[item]},documents:[clean]},'Saved shift instructions','Saved entrance map'],
 ]
 for(const [options,present,absent] of partial){
  const f=offlineFixture({...options,locale:'fr-BE'})
  await f.flush()
  assert.ok(f.markup().includes(present))
  assert.ok(!f.markup().includes(absent))
  assert.match(f.markup(),/Actions opérationnelles hors ligne/)
  assert.deepEqual(f.writes,[])
 }
})

for(const stallRead of ['content','documents']){
 test(`a stalled offline ${stallRead} read releases the healthy cache without rendering its late result`,async()=>{
  const f=offlineFixture({content:savedTask,documents:[ownDoc(new Blob(['briefing']))],stallRead})
  await f.flush()
  assert.doesNotMatch(f.markup(),/Cached own briefing|Cached operations task/)
  f.expire(3000)
  await f.flush()
  const visible=stallRead==='content'?/Cached own briefing/:/Cached operations task/
  const stale=stallRead==='content'?/Cached operations task/:/Cached own briefing/
  assert.match(f.markup(),visible)
  assert.doesNotMatch(f.markup(),stale)
  f.finishRead()
  await f.flush()
  assert.doesNotMatch(f.markup(),stale)
  assert.deepEqual(f.closed,f.opened)
  assert.deepEqual(f.writes,[])
 })
}

for(const locale of ['nl-BE','fr-BE','en-GB','de-BE']){
 test(`one stale offline list or blank row does not hide other cached work (${locale})`,async()=>{
  const f=offlineFixture({locale,content:{
   events:{legacy:true,length:1},
   workplaces:[null,{id:'workplace',name:'Front door'}],
   shifts:{length:1},
   tasks:[null,{title:'Keep this valid shift task',status:'open'}],
   emergency:[{event_name:'Night shift',emergency_number:'112'}],
   incidents:['legacy string'],
   inventoryItems:[{id:'item',name:'Radio',workplace_id:'workplace'}],
   inventoryIssues:[null],
   checklists:[{title:'Start shift',items:[null,1,{id:'today',label:'Ready'}]}],
   guestlist:[null],
   saleItems:{legacy:true,length:1},
  },documents:[ownDoc(new Blob(['fixture']),'Keep this saved map')]})
  await f.flush()
  assert.match(f.markup(),/Keep this valid shift task/)
  assert.match(f.markup(),/Night shift · 112/)
  assert.match(f.markup(),/Front door/)
  assert.match(f.markup(),/Radio/)
  assert.match(f.markup(),/Keep this saved map/)
  assert.match(f.markup(),/Start shift/)
  assert.match(f.markup(),/Ready/)
  assert.doesNotMatch(f.markup(),/undefined|legacy string/)
  assert.deepEqual(f.writes,[])
 })
}
