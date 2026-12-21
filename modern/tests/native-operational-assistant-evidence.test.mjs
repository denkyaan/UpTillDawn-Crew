import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeAdministrationAssistant,nativeOperationalAdminAssistant} from '../src/api/native-final-ai-assistants.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const one='10000000-0000-4000-8000-000000000001'
const two='10000000-0000-4000-8000-000000000002'
const person='10000000-0000-4000-8000-000000000003'
const guest=(event,name)=>({id:person,event_id:event,name,entry_type:'artist',spots_total:2,spots_checked_in:0})
const okay=data=>({data,error:null})
const offline=()=>({data:null,error:{message:'fixture unavailable'}})
const make=(url,body,signal)=>new Request(MAIN_ORIGIN+url,{method:'POST',
 headers:{Origin:MAIN_ORIGIN,'Content-Type':'application/json'},body:JSON.stringify(body),signal})
function dbFixture({unavailable=false,partial=false,conflictingBackstage=false,incompleteScope=false}={}){
 const reads=[]
 const source=(table,columns,filters)=>{
  reads.push({table,columns,filters})
  if(unavailable)return offline()
  if(table==='events')return okay([{id:one,name:'Fictional first event'},{id:two,name:'Fictional second event'}])
  if(table==='incidents'&&incompleteScope)return okay([{event_id:null,category:'general incident'}, {category:'unknown event incident'}, {event_id:one,category:'event incident'}])
  if(table==='inventory_items')return okay([
   {event_id:one,name:'Spares OK',available_quantity:12,reorder_threshold:3,missing_quantity:0,damaged_quantity:0},
   {event_id:one,name:'Bottles low',available_quantity:3,reorder_threshold:3,missing_quantity:0,damaged_quantity:0},
   {event_id:two,name:'Broken sign',available_quantity:8,reorder_threshold:3,missing_quantity:0,damaged_quantity:1},
   ...(incompleteScope?[{event_id:'',name:'Unassigned',available_quantity:0,reorder_threshold:1,missing_quantity:0,damaged_quantity:0}]:[]),
  ])
  if(table==='event_guestlist_entries'){
   const artist=filters.some(([k,v])=>k==='entry_type'&&v==='artist')
   return artist&&partial?offline():okay([guest(one,'Fixture A'),guest(two,'Fixture B')])
  }
  if(table==='artist_backstage_checklists')return okay([
   {event_id:one,guestlist_entry_id:person,artist_received:true},
   {event_id:two,guestlist_entry_id:person,artist_received:null},
   ...(conflictingBackstage?[
    {event_id:one,guestlist_entry_id:person,artist_received:'false'},
    {event_id:one,guestlist_entry_id:'10000000-0000-4000-8000-000000000004',artist_received:false},
   ]:[]),
  ])
  if(table==='upt_operational_alerts')return okay([{event_id:two,summary:'Fixture low stock'}])
  if(table==='upt_recovery_readiness')return partial?offline():okay({confirmed:true})
  return okay([])
 }
 const db={
  rpc(name){return read(()=>source(name,null,[]))},
  from(table){
   let columns
   const filters=[]
   const done=()=>source(table,columns,filters)
   const q={select(value){columns=value;return q},order(){return q},limit(){return q}}
   for(const method of ['eq','neq','in','or','is','lt','gte','lte']){
    q[method]=(...change)=>{filters.push(change);return q}
   }
   return Object.assign(q,read(done))
  },
 }
 return {db,reads}
}
function read(produce){
 return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){
  assert.ok(signal instanceof AbortSignal)
  return Promise.resolve(produce())
 }}
}
const localized={
 nl:['Wat vraagt opvolging?','Controleer de voorraad.'],
 fr:['Que faut-il vérifier ?','Vérifie le stock.'],
 en:['What needs attention?','Check the stock.'],
 de:['Was muss geprüft werden?','Prüfe den Bestand.'],
}

test('global operational overview keeps both events and sends only observed inventory and attendance context in each language',async()=>{
 for(const [locale,[question,reply]] of Object.entries(localized)){
  const {db,reads}=dbFixture({partial:locale==='fr'})
  let modelCalls=0
  const result=await nativeOperationalAdminAssistant(db,make('/api/admin-assistant',{message:' '+question+' ',locale}),{
   run:async(_model,input)=>{
    modelCalls++
    const payload=JSON.parse(input.messages.at(-1).content)
    assert.equal(payload.locale,locale)
    assert.equal(payload.request,question)
    const {context}=payload
    assert.equal(context.activeEventId,null)
    assert.equal(context.activeSection,null)
    assert.deepEqual(context.events.map(row=>row.id),[one,two])
    assert.deepEqual(context.inventoryExceptions.map(row=>row.name),['Bottles low','Broken sign'])
    assert.deepEqual(context.guestlist.map(row=>row.event_id),[one,two])
    assert.deepEqual(context.backstageHospitality,[{event_id:one,guestlist_entry_id:person,artist_received:true}])
    assert.ok(context.unavailableSources.includes('backstage'))
    assert.equal(context.unavailableSources.includes('artistPresence'),locale==='fr')
    assert.equal(context.unavailableSources.includes('recovery'),locale==='fr')
    assert.deepEqual(context.recovery,locale==='fr'?null:{confirmed:true})
    if(locale!=='fr')assert.equal(context.artistPresence.find(row=>row.eventId===two)?.backstage,null)
    return {response:reply}
   },
  })
  assert.equal(result.status,200)
  assert.equal(result.headers.get('cache-control'),'no-store')
  assert.deepEqual(await result.json(),{answer:reply})
  assert.equal(modelCalls,1)
  assert.equal(reads.length,10)
  assert.ok(reads.every((read)=>read.filters.every(([k])=>k!=='event_id'&&k!=='id')))
 }
})

test('a malformed duplicate backstage status stays unknown without hiding other confirmed information',async()=>{
 for(const [locale,[message,response]] of Object.entries(localized)){
  const {db}=dbFixture({conflictingBackstage:true})
  const result=await nativeOperationalAdminAssistant(db,make('/api/admin-assistant',{message,locale,eventId:one}),{
   run:async(_model,input)=>{
    const {context}=JSON.parse(input.messages.at(-1).content)
    assert.deepEqual(context.backstageHospitality,[{event_id:one,guestlist_entry_id:'10000000-0000-4000-8000-000000000004',artist_received:false}])
    assert.deepEqual(context.artistPresence,[{eventId:one,name:'Fixture A',present:false,checkedIn:0,totalSpots:2,backstage:null}])
    assert.ok(context.unavailableSources.includes('backstage'))
    assert.ok(!context.unavailableSources.includes('artistPresence'))
    return {response}
   },
  })
  assert.equal(result.status,200)
  assert.deepEqual(await result.json(),{answer:response})
 }
})

test('unknown event identities degrade data without hiding confirmed event and general incidents',async()=>{
 const {db}=dbFixture({incompleteScope:true})
 for(const eventId of [one,undefined]){
  const result=await nativeOperationalAdminAssistant(db,make('/api/admin-assistant',{message:'Que faut-il vérifier ?',locale:'fr',eventId}),{
   run:async(_model,input)=>{
    const {context}=JSON.parse(input.messages.at(-1).content)
    assert.deepEqual(context.openIncidents.map(row=>row.category),eventId?['event incident']:['general incident','event incident'])
    assert.deepEqual(context.inventoryExceptions.map(row=>row.name),eventId?['Bottles low']:['Bottles low','Broken sign'])
    assert.ok(context.unavailableSources.includes('incidents'))
    assert.ok(context.unavailableSources.includes('inventory'))
    return {response:'Vérifie les données manquantes.'}
   },
  })
  assert.equal(result.status,200)
  assert.deepEqual(await result.json(),{answer:'Vérifie les données manquantes.'})
 }
})

test('all unavailable assistant sources and a disabled model do not produce or request an invented answer',async()=>{
 const model={run:async()=>assert.fail('an unavailable snapshot cannot be sent to a provider')}
 const {db,reads}=dbFixture({unavailable:true})
 const operational=()=>make('/api/admin-assistant',{message:'Which tasks are overdue?'})
 const disabled=await nativeOperationalAdminAssistant(db,operational(),undefined)
 assert.equal(disabled.status,503)
 assert.equal(reads.length,0)
 const op=await nativeOperationalAdminAssistant(db,operational(),model)
 assert.equal(op.status,503)
 assert.deepEqual(await op.json(),{error:'AI-assistent is tijdelijk niet beschikbaar.'})
 assert.equal(reads.length,10)
 const admin=await nativeAdministrationAssistant(db,make('/api/administration/assistant',{
  message:'What does the team still need to check?',locale:'en',
 }),model)
 assert.equal(admin.status,503)
 assert.deepEqual(await admin.json(),{error:'AI unavailable'})
 assert.equal(reads.length,22)
})

test('disconnect after an operational prompt has begun does not confirm a late synthetic answer or retry',async()=>{
 const {db}=dbFixture()
 const started=Promise.withResolvers(),release=Promise.withResolvers(),parent=new AbortController()
 let calls=0
 const pending=nativeOperationalAdminAssistant(db,make('/api/admin-assistant',{
  message:'Was braucht unsere Aufmerksamkeit?',locale:'de',
 },parent.signal),{run:async()=>{
  calls++
  started.resolve()
  return release.promise
 }})
 try{
  await started.promise
  parent.abort()
  const response=await pending
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:'AI-assistent is tijdelijk niet beschikbaar.'})
 }finally{release.resolve({response:'Fiktionale späte Antwort'})}
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(calls,1)
})
