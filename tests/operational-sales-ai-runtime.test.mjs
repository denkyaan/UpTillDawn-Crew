import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeOperationalAdminAssistant as native} from '../modern/src/api/native-final-ai-assistants.ts'
import {operationalBackstageEvidence,withoutAmbiguousOperationalIdentities} from '../lib/administration/assistant-evidence.ts'

const current='a1111111-1111-4111-8111-111111111111'
const newer='22222222-2222-4222-8222-222222222222'
const observationId=(kind,index)=>`a0${kind}0000-0000-4000-8000-${String(index).padStart(12,'0')}`
const sale=(id,event_id,values={})=>({id,event_id,workplace_id:'till',created_at:'2026-12-05T12:00:00Z',
 sale_category:'token',quantity:1,unit_price_cents:200,total_cents:200,payment_method:'cash',transaction_type:'sale',...values})

const nextUrl=new URL('../app/api/admin-assistant/route.ts',import.meta.url)
const lib=new URL('../lib/',import.meta.url)
const bridge=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
const hooks=registerHooks({resolve(id,context,next){
 if(context.parentURL!==nextUrl.href)return next(id,context)
 if(id==='@/lib/actions/auth')return bridge('export const getCurrentUser=async()=>globalThis.__operationsFixture.identity?globalThis.__operationsFixture.identity():({id:"local-admin"})')
 if(id==='@/lib/supabase/crew-server')return bridge('export const createClient=async()=>globalThis.__operationsFixture.setup?globalThis.__operationsFixture.setup():globalThis.__operationsFixture.db')
 if(id==='@opennextjs/cloudflare')return bridge('export const getCloudflareContext=()=>({env:{AI:globalThis.__operationsFixture.ai}})')
 if(id.startsWith('@/lib/'))return next(new URL(id.slice(6)+'.ts',lib).href,context)
 return next(id,context)
}})
const {POST:next}=await import(nextUrl.href).finally(()=>hooks.deregister())

test('Admin AI scopes operations and validates legacy financial samples before model submission',async t=>{
 for(const runtime of ['Next','Main'])await t.test(runtime,async localTest=>{
  const selected=[sale('sale',current,{total_cents:'200'}),sale('refund',current,{transaction_type:'refund'}),
   sale('merch',current,{sale_category:'merch',unit_price_cents:350,total_cents:350,payment_method:'card'}),
   sale('zero',current,{unit_price_cents:0,total_cents:0})]
  const other=Array.from({length:500},(_,i)=>sale('other-'+i,newer))
  const otherRegisters=Array.from({length:100},(_,i)=>({event_id:newer,workplace_id:'other-'+i,opening_cash_cents:500}))
  let posted
  let sales=selected, saleError=false, registerError=false, ignoreSalesScope=false, rows=[{event_id:current,workplace_id:'till',opening_cash_cents:0}]
  const selectedEvent={id:current,name:'Selected event'}
  const selectedIncident={event_id:current,category:'test incident'}
  const selectedInventory={event_id:current,name:'Needs replenishing',available_quantity:0,reorder_threshold:2,missing_quantity:0,damaged_quantity:0}
  const selectedArtist={id:observationId('01',1),event_id:current,name:'Sample Artist',entry_type:'artist',spots_total:1,spots_checked_in:1}
  const selectedBackstage={event_id:current,guestlist_entry_id:selectedArtist.id,artist_received:true}
  const contextRows={
   events:[20,selectedEvent],incidents:[50,selectedIncident],inventory_items:[100,selectedInventory],
   event_guestlist_entries:[500,selectedArtist],artist_backstage_checklists:[500,selectedBackstage],
  }
  let modelAnswer='local fixture only',rejectModel=false,failedSource=null,failedWithRows=false,crowdedGuestlist=false,manyArtists=false,ignoreSourceScope=false,unconfirmedSource=null,extraArtist=null,extraBackstage=null,ignoreArtistScope=false
  const calls=[]
  let eventsOverride, unexpectedEventRows, alertRows=[]
  let adminReceipt={data:true,error:null}
  let modelBinding=undefined
  const ai={run:async(_model,input)=>{posted=JSON.parse(input.messages[1].content);if(rejectModel)throw Error('local provider failure');return {response:modelAnswer}}}
  const db={
   rpc:name=>({retry(value){assert.equal(value,false);return this},abortSignal(signal){assert.ok(signal);return Promise.resolve(name==='upt_is_admin'?adminReceipt:failedSource===name?{error:{code:'unavailable'},data:failedWithRows?[{name:'unconfirmed'}]:null}:{error:null,data:name==='upt_recovery_readiness'?{physicalRestoreProof:'pending'}:alertRows})}}),
   from(table){
    let event,limit=Infinity,fields,scopeKey,entryType
    const orders=[]
    const qb={select(value){fields=value;return qb},eq(key,value){if(key==='event_id'||key==='id'){event=value;scopeKey=key}if(key==='entry_type')entryType=value;return qb},neq(){return qb},is(){return qb},order(key){orders.push(key);return qb},
     limit(n){limit=n;return qb},retry(value){assert.equal(value,false);return qb},abortSignal(signal){assert.ok(signal);return qb},
     then(done){
      const selling=table==='sales_transactions',register=table==='sales_registers'
      const error=failedSource===table||(failedSource==='artist-only'&&entryType==='artist')||(selling&&saleError)||(register&&registerError)
      const scopedSource=contextRows[table]
      const fixture=table==='events'&&eventsOverride?[...eventsOverride]:manyArtists&&table==='event_guestlist_entries'?Array.from({length:101},(_,i)=>({...selectedArtist,id:observationId('02',i)})):crowdedGuestlist&&table==='event_guestlist_entries'?[...Array.from({length:500},(_,i)=>({id:observationId('03',i),event_id:current,name:'Regular guest',entry_type:'guest',spots_total:1,spots_checked_in:0})),selectedArtist]:selling?[...other,...sales]:register?[...otherRegisters,...rows]:scopedSource?
       [...Array.from({length:scopedSource[0]},(_,i)=>({
        id:observationId(table==='events'?'04':'05',i),event_id:newer,
        ...(table==='artist_backstage_checklists'?{guestlist_entry_id:observationId('06',i),artist_received:false}:{}),
        ...(table==='inventory_items'?{name:'Fixture reserve '+i,available_quantity:12,reorder_threshold:3,missing_quantity:0,damaged_quantity:0}:{})
       })),scopedSource[1]]:[]
      calls.push({table,event,limit,orders,fields,entryType})
      if(extraArtist&&table==='event_guestlist_entries')fixture.push(extraArtist)
      if(extraBackstage&&table==='artist_backstage_checklists')fixture.push(extraBackstage)
      const data=error&&!failedWithRows?null:fixture.filter(r=>(!event||r[scopeKey]===event||(selling&&ignoreSalesScope)||(ignoreSourceScope&&['incidents','artist_backstage_checklists'].includes(table))||(ignoreArtistScope&&r===extraArtist))&&(!entryType||r.entry_type===entryType)).slice(0,limit)
      if(!error&&unexpectedEventRows?.[table])data.push(...unexpectedEventRows[table])
      return done(table===unconfirmedSource?{data}:{data,error:error?{code:'unavailable'}:null})
     }}
    return qb
   },
  }
  globalThis.__operationsFixture={db,ai}
  const read=async(locale='nl',scoped=true,expected=200)=>{
   posted=undefined
   calls.length=0
   const req=new Request('https://crew.example.test/api/admin-assistant',{method:'POST',
    headers:{origin:'https://crew.example.test','content-type':'application/json'},
    body:JSON.stringify({eventId:scoped===true?current:scoped||undefined,message:'Cash and tokens?',locale})})
   const result=runtime==='Next'?await next(req):await native(db,req,modelBinding===undefined?ai:modelBinding)
   assert.equal(result.status,expected)
   if(expected!==200){
    const body=await result.json()
    assert.equal(typeof body.error,'string')
    assert.equal('answer' in body,false)
    return
   }
   assert.equal(result.headers.get('cache-control'),'no-store')
   assert.equal(posted.locale,locale)
   return posted.context
  }
  try{
   const confirmedOther={id:newer,name:'Confirmed other event'}
   for(const locale of ['nl','fr','en','de']){
    unexpectedEventRows={
     incidents:[{event_id:null,category:'confirmed general incident'},{category:'unscoped incident'}],
     inventory_items:[{...selectedInventory,event_id:7,name:'unscoped stock'}],
     event_guestlist_entries:[{...selectedArtist,entry_type:'guest',event_id:' ',name:'unscoped guest'}],
     artist_backstage_checklists:[{...selectedBackstage,event_id:undefined}],
    }
    const selectedAlert={event_id:current,kind:'understaffed'}
    alertRows=[selectedAlert,{event_id:newer,kind:'confirmed other event'},{kind:'unknown event'}]
    const withIncompleteScope=await read(locale)
    assert.deepEqual(withIncompleteScope.operationalAlerts,[selectedAlert])
    assert.deepEqual(withIncompleteScope.openIncidents,[selectedIncident])
    assert.deepEqual(withIncompleteScope.inventoryExceptions,[selectedInventory])
    assert.deepEqual(withIncompleteScope.guestlist,[selectedArtist])
    assert.deepEqual(withIncompleteScope.backstageHospitality,[selectedBackstage])
    assert.deepEqual(withIncompleteScope.unavailableSources,['operationalAlerts','incidents','inventory','guestlist','artistPresence','backstage'])
    const globalScope=await read(locale,false)
    assert.ok(globalScope.openIncidents.some(row=>row.category==='confirmed general incident'))
    assert.ok(!globalScope.openIncidents.some(row=>row.category==='unscoped incident'))
    assert.ok(globalScope.unavailableSources.includes('incidents'))
   }
   unexpectedEventRows=undefined
   alertRows=[]
   for(const locale of ['nl','en','fr','de']){
    eventsOverride=[selectedEvent,{...selectedEvent,name:'Obsolete event title'},confirmedOther]
    const scopedReceipt=await read(locale)
    assert.deepEqual(scopedReceipt.events,[])
    assert.ok(scopedReceipt.unavailableSources.includes('events'))
    assert.deepEqual(scopedReceipt.openIncidents,[selectedIncident])
    const overview=await read(locale,false)
    assert.deepEqual(overview.events,[confirmedOther])
    assert.ok(overview.unavailableSources.includes('events'))
    eventsOverride=[selectedEvent,confirmedOther]
    const refreshed=await read(locale)
    assert.deepEqual(refreshed.events,[selectedEvent])
    assert.ok(!refreshed.unavailableSources.includes('events'))
   }
   eventsOverride=undefined
   if(runtime==='Next'){
    adminReceipt={data:'true',error:null}
    await read('nl',true,403)
    assert.equal(posted,undefined)
    assert.deepEqual(calls,[])
    adminReceipt={data:true,error:{code:'unavailable'}}
    await read('nl',true,503)
    assert.equal(posted,undefined)
    assert.deepEqual(calls,[])
    adminReceipt={data:true,error:null}
   }
   for(const unavailable of [null,{}]){
    modelBinding=unavailable
    globalThis.__operationsFixture.ai=unavailable
    await read('nl',true,503)
    assert.equal(posted,undefined)
    assert.deepEqual(calls,[],'no operational records should be loaded without a usable model')
   }
   modelBinding=undefined
   globalThis.__operationsFixture.ai=ai
   for(const locale of ['nl','fr','en','de']){
    const context=await read(locale)
    assert.deepEqual(context.sales,[{eventId:current,net:350,cash:0,card:350,merch:350,tokens:0}])
    assert.deepEqual(context.cashRegisters,rows)
    assert.deepEqual(context.events,[selectedEvent])
    assert.deepEqual(context.openIncidents,[selectedIncident])
    assert.deepEqual(context.inventoryExceptions,[selectedInventory])
    assert.deepEqual(context.guestlist,[selectedArtist])
    assert.deepEqual(context.backstageHospitality,[selectedBackstage])
    assert.deepEqual(context.artistPresence,[{eventId:current,name:selectedArtist.name,present:true,checkedIn:1,totalSpots:1,backstage:true}])
    for(const table of Object.keys(contextRows))assert.equal(calls.find(x=>x.table===table).event,current)
    assert.deepEqual(context.unavailableSources,[])
    assert.match(context.salesClassification,/legacy/i)
    const saleCall=calls.find(x=>x.table==='sales_transactions'), registerCall=calls.find(x=>x.table==='sales_registers')
    assert.equal(saleCall.event,current)
    assert.equal(saleCall.limit,500)
    assert.deepEqual(saleCall.orders,['created_at','id'])
    assert.ok(!saleCall.fields.includes('product_name'))
    assert.equal(registerCall.event,current)
    assert.deepEqual(registerCall.orders,['event_id','workplace_id'])
    assert.equal(registerCall.limit,100)
   }
   assert.deepEqual((await read('nl',current.toUpperCase())).events,[selectedEvent])
   assert.equal(calls.find(x=>x.table==='events').event,current)
   ignoreSourceScope=true
   contextRows.incidents=[0,{...selectedIncident,id:current,event_id:newer}]
   contextRows.artist_backstage_checklists=[0,{...selectedBackstage,event_id:newer}]
   unconfirmedSource='inventory_items'
   const scopedEvidence=await read()
   assert.deepEqual(scopedEvidence.openIncidents,[])
   assert.deepEqual(scopedEvidence.backstageHospitality,[])
   assert.equal(scopedEvidence.artistPresence[0].backstage,null)
   assert.deepEqual(scopedEvidence.inventoryExceptions,[])
   assert.ok(scopedEvidence.unavailableSources.includes('inventory'))
   assert.equal((await read('nl',false)).artistPresence[0].backstage,null)
   ignoreSourceScope=false
   unconfirmedSource=null
   contextRows.incidents=[50,selectedIncident]
   contextRows.artist_backstage_checklists=[500,selectedBackstage]
   crowdedGuestlist=true
   const crowded=await read()
   assert.equal(crowded.guestlist.length,300)
   assert.deepEqual(crowded.artistPresence,[{eventId:current,name:selectedArtist.name,present:true,checkedIn:1,totalSpots:1,backstage:true}])
   assert.deepEqual(crowded.artistPresenceSample,{limit:100,truncated:false})
   assert.equal(calls.find(x=>x.entryType==='artist').event,current)
   assert.equal(calls.find(x=>x.entryType==='artist').limit,101)
   failedSource='artist-only'
   const artistOutage=await read()
   assert.deepEqual(artistOutage.artistPresence,[])
   assert.equal(artistOutage.artistPresenceSample,null)
   assert.deepEqual(artistOutage.unavailableSources,['artistPresence'])
   assert.equal(artistOutage.guestlist.length,300)
   failedSource=null
   crowdedGuestlist=false
   manyArtists=true
   const largeArtistList=await read()
   assert.equal(largeArtistList.artistPresence.length,100)
   assert.deepEqual(largeArtistList.artistPresenceSample,{limit:100,truncated:true})
   manyArtists=false
   // An incomplete receipt does not establish that the artist is absent.
   for(const spots_checked_in of [null,undefined,'1',-1,2,0.5]){
    contextRows.event_guestlist_entries=[0,{...selectedArtist,spots_checked_in}]
    const malformed=await read()
    assert.deepEqual(malformed.artistPresence,[])
    assert.equal(malformed.artistPresenceSample,null)
    assert.ok(malformed.unavailableSources.includes('artistPresence'))
   }
   contextRows.event_guestlist_entries=[0,selectedArtist]
   extraArtist={...selectedArtist,id:observationId('01',2),name:'Unconfirmed fixture artist',spots_checked_in:null}
   const partial=await read()
   assert.deepEqual(partial.artistPresence,[{eventId:current,name:selectedArtist.name,present:true,checkedIn:1,totalSpots:1,backstage:true}])
   assert.ok(partial.unavailableSources.includes('artistPresence'))
   extraArtist={...selectedArtist,spots_checked_in:0}
   const duplicateArtist=await read()
   assert.deepEqual(duplicateArtist.guestlist,[])
   assert.deepEqual(duplicateArtist.artistPresence,[])
   assert.ok(duplicateArtist.unavailableSources.includes('artistPresence'))
   assert.ok(duplicateArtist.unavailableSources.includes('guestlist'))
   extraArtist=null
   contextRows.artist_backstage_checklists=[0,selectedBackstage]
   extraBackstage={...selectedBackstage,artist_received:false}
   const duplicateBackstage=await read()
   assert.deepEqual(duplicateBackstage.backstageHospitality,[])
   assert.equal(duplicateBackstage.artistPresence[0].backstage,null)
   assert.ok(duplicateBackstage.unavailableSources.includes('backstage'))
   // A bad later observation with a known identity also prevents confirmation.
   // Preserve the artist's independent check-in while backstage remains unknown.
   for(const locale of ['nl','en','fr','de']){
    extraBackstage={...selectedBackstage,artist_received:'false'}
    const incomplete=await read(locale)
    assert.deepEqual(incomplete.backstageHospitality,[])
    assert.equal(incomplete.artistPresence[0].present,true)
    assert.equal(incomplete.artistPresence[0].backstage,null)
    assert.ok(incomplete.unavailableSources.includes('backstage'))
   }
   extraBackstage=null
   contextRows.artist_backstage_checklists=[500,selectedBackstage]
   extraArtist={...selectedArtist,id:observationId('01',3),event_id:newer,name:'Other event fixture artist'}
   ignoreArtistScope=true
   const verifiedScope=await read()
   assert.deepEqual(verifiedScope.artistPresence.map(row=>row.eventId),[current])
   assert.equal(verifiedScope.unavailableSources.includes('artistPresence'),false)
   assert.deepEqual((await read('en',false)).artistPresence.map(row=>row.eventId),[current,newer])
   ignoreArtistScope=false
   extraArtist=null
   contextRows.event_guestlist_entries=[0,{...selectedArtist,spots_checked_in:0}]
   contextRows.artist_backstage_checklists=[0,{...selectedBackstage,artist_received:'true'}]
   const unreadableBackstage=await read()
   assert.deepEqual(unreadableBackstage.artistPresence,[{eventId:current,name:selectedArtist.name,present:false,checkedIn:0,totalSpots:1,backstage:null}])
   assert.ok(unreadableBackstage.unavailableSources.includes('backstage'))
   assert.deepEqual(unreadableBackstage.backstageHospitality,[])
   contextRows.event_guestlist_entries=[500,selectedArtist]
   contextRows.artist_backstage_checklists=[500,selectedBackstage]
   for(const locale of ['nl','fr','en','de']){
    for(const unusable of [undefined,'',' \n ']){
     modelAnswer=unusable
     await read(locale,true,502)
    }
   }
   modelAnswer='local fixture only'
   rejectModel=true
   await read('nl',true,502)
   rejectModel=false
   for(const [table,source] of Object.entries({events:'events',incidents:'incidents',inventory_items:'inventory',
    event_guestlist_entries:'guestlist',artist_backstage_checklists:'backstage',
    upt_operational_alerts:'operationalAlerts',upt_recovery_readiness:'recovery'})){
    failedSource=table
    const outage=await read()
    assert.deepEqual(outage.unavailableSources,source==='guestlist'?['guestlist','artistPresence']:[source])
    assert.equal(outage.sales[0].net,350)
   }
   failedWithRows=true
   for(const [table,source,writtenField] of [
    ['events','events','events'],['incidents','incidents','openIncidents'],
    ['inventory_items','inventory','inventoryExceptions'],['event_guestlist_entries','guestlist','guestlist'],
    ['artist_backstage_checklists','backstage','backstageHospitality'],
   ]){
    failedSource=table
    const outage=await read()
    assert.ok(outage.unavailableSources.includes(source))
    assert.deepEqual(outage[writtenField],[])
    if(source==='backstage')assert.equal(outage.artistPresence[0].backstage,null)
    assert.equal(outage.sales[0].net,350)
   }
   failedSource='upt_recovery_readiness'
   assert.equal((await read()).recovery,null)
   failedSource='upt_operational_alerts'
   assert.deepEqual((await read('nl',false)).operationalAlerts,[])
   failedWithRows=false
   failedSource=null
   const all=await read('nl',false)
   for(const table of Object.keys(contextRows))assert.equal(calls.find(x=>x.table===table).event,undefined)
   assert.equal(all.activeEventId,null)
   assert.deepEqual(all.sales,[{eventId:newer,net:100000,cash:100000,card:0,merch:0,tokens:100000}])
   assert.equal(all.cashRegisters.length,100)
   assert.deepEqual(all.unavailableSources,[])
   sales=[selected[0]]
   assert.equal((await read()).sales[0]?.tokens,200)
   const leapDay={...selected[0],created_at:'2028-02-29T23:59:59.999999+01:00'}
   sales=[leapDay]
   assert.equal((await read()).sales[0]?.tokens,200)
   for(const patch of [{total_cents:null},{total_cents:201},{sale_category:'tokens'},{payment_method:'unknown'}, {quantity:0},
    {created_at:'2026-02-29T23:59:59.999999+01:00'},{created_at:'2026-12-05'},{created_at:'2026-12-05T12:00:00'}]){
    sales=[{...selected[0],...patch}]
    const context=await read()
    assert.equal(context.sales,null)
    assert.deepEqual(context.unavailableSources,['sales'])
    assert.deepEqual(context.cashRegisters,rows)
   }
   sales=[selected[0],selected[0]]
   assert.equal((await read()).sales,null,'duplicate source rows are not counted twice')
   sales=selected
   ignoreSalesScope=true
   assert.equal((await read()).sales,null,'an unexpected event is not used as a sample')
   ignoreSalesScope=false
   registerError=true
   const registersOut=await read()
   assert.equal(registersOut.cashRegisters,null)
   assert.deepEqual(registersOut.unavailableSources,['registers'])
   assert.deepEqual(registersOut.sales,[{eventId:current,net:350,cash:0,card:350,merch:350,tokens:0}])
   registerError=false
   saleError=true
   assert.equal((await read()).sales,null)
   saleError=false
   rows=[{...rows[0],opening_cash_cents:null}]
   assert.equal((await read()).cashRegisters,null)
   rows=[]
   sales=[]
   const empty=await read()
   assert.deepEqual(empty.sales,[])
   assert.deepEqual(empty.cashRegisters,[])
   assert.deepEqual(empty.unavailableSources,[])

   localTest.mock.timers.enable({apis:['setTimeout']})
   for(const stop of ['timeout','caller']){
    const controller=new AbortController()
    let release,invocations=0
    ai.run=()=>{invocations++;return new Promise(resolve=>{release=resolve})}
    const request=new Request('https://crew.example.test/api/admin-assistant',{method:'POST',
     headers:{origin:'https://crew.example.test','content-type':'application/json'},
     body:JSON.stringify({eventId:current,message:'Synthetic retry',locale:'en'}),signal:controller.signal})
    const pending=runtime==='Next'?next(request):native(db,request,ai)
    await new Promise(setImmediate)
    assert.equal(invocations,1)
    if(stop==='timeout')localTest.mock.timers.tick(18_000)
    else controller.abort()
    await new Promise(setImmediate)
    release({response:'Late synthetic answer'})
    const response=await pending
    assert.equal(response.status,503)
    assert.equal(response.headers.get('cache-control'),'no-store')
    assert.equal('answer' in await response.json(),false)
    assert.equal(invocations,1)
   }
  }finally{delete globalThis.__operationsFixture}
 })
})

test('Admin AI settles an unavailable source and keeps confirmed operational data',async t=>{
 for(const runtime of ['Next','Main'])await t.test(runtime,async localTest=>{
  localTest.mock.timers.enable({apis:['setTimeout']})
  let modelContext, ready, reads=0, callbacks=0, shape='normal', modelCalls=0
  const knownStock={event_id:current,name:'Fixture drinks',available_quantity:2,reorder_threshold:3,missing_quantity:0,damaged_quantity:0}
  const invalidStock=[
   {...knownStock,name:'Unknown quantity',available_quantity:null},
   {...knownStock,name:'Unconfirmed threshold',reorder_threshold:'12'},
   {...knownStock,name:'Unconfirmed damage',available_quantity:20,damaged_quantity:'2'},
   {...knownStock,name:'Invalid missing count',missing_quantity:-1},
  ]
  const started=new Promise(resolve=>{ready=resolve})
  const makeQuery=(data,held=false)=>{
   let signal
   return {
    select(){return this},eq(){return this},neq(){return this},is(){return this},
    order(){return this},limit(){return this},retry(value){assert.equal(value,false);return this},
    abortSignal(value){signal=value;return this},
    then(resolve,reject){
     if(!held)return Promise.resolve({data,error:null}).then(resolve,reject)
     reads++
     ready(signal)
     if(!signal)return new Promise(()=>{})
     return new Promise((_,fail)=>signal.addEventListener('abort',()=>{callbacks++;fail(signal.reason)},{once:true})).then(resolve,reject)
    }
   }
  }
  const db={
   rpc(name){return makeQuery(name==='upt_is_admin'?true:shape==='none'?null:name==='upt_recovery_readiness'?{physicalRestoreProof:'pending'}:[])},
   from(name){return makeQuery(shape==='none'||(shape==='partial'&&name==='inventory_items')?[null]:name==='events'?[{id:current,name:'Fixture event'}]:
    name==='inventory_items'&&shape==='invalid-stock'?[knownStock,...invalidStock]:
     name==='inventory_items'&&shape==='known-stock'?[knownStock]:[],shape==='normal'&&name==='inventory_items')},
  }
  const ai={run:async(_model,input)=>{modelCalls++;modelContext=JSON.parse(input.messages[1].content).context;return {response:'Unconfirmed inventory'}}}
  globalThis.__operationsFixture={db,ai}
  try{
   const begin=()=> {
    const req=new Request('https://crew.example.test/api/admin-assistant',{method:'POST',
     headers:{origin:'https://crew.example.test','content-type':'application/json'},
     body:JSON.stringify({eventId:current,message:'Inventory?',locale:'en'})})
    return runtime==='Next'?next(req):native(db,req,ai)
   }
   const pending=begin()
   const readSignal=await started
   assert.ok(readSignal,'each source must have a deadline and cancellation signal')
   await new Promise(setImmediate)
   localTest.mock.timers.tick(4000)
   const res=await pending
   assert.equal(res.status,200)
   assert.equal(readSignal.aborted,true)
   assert.equal(reads,1)
   assert.equal(callbacks,1)
   assert.deepEqual(modelContext.events,[{id:current,name:'Fixture event'}])
   assert.deepEqual(modelContext.unavailableSources,['inventory'])
   assert.deepEqual(modelContext.inventoryExceptions,[])
   shape='partial'
   const partial=await begin()
   assert.equal(partial.status,200)
   assert.deepEqual(modelContext.unavailableSources,['inventory'])
   assert.deepEqual(modelContext.inventoryExceptions,[])
   assert.equal(modelCalls,2)
   shape='invalid-stock'
   assert.equal((await begin()).status,200)
   assert.deepEqual(modelContext.unavailableSources,['inventory'])
   assert.deepEqual(modelContext.inventoryExceptions,[knownStock])
   shape='known-stock'
   assert.equal((await begin()).status,200)
   assert.deepEqual(modelContext.unavailableSources,[])
   assert.deepEqual(modelContext.inventoryExceptions,[knownStock])
   shape='none'
   const none=await begin()
   assert.equal(none.status,503)
   assert.equal(none.headers.get('cache-control'),'no-store')
   assert.equal(modelCalls,4,'no model call should use completely unavailable operational data')
  }finally{delete globalThis.__operationsFixture}
 })
})


test('Next Admin assistant returns a retryable result for interrupted session setup and stops before model submission',async t=>{
 const request=()=>new Request('https://crew.example.test/api/admin-assistant',{method:'POST',
  headers:{origin:'https://crew.example.test','content-type':'application/json'},
  body:JSON.stringify({eventId:current,message:'Inventory?',locale:'en'})})
 let reads=0,modelCalls=0
 globalThis.__operationsFixture={
  identity:async()=>{throw new Error('offline session service')},
  db:{rpc(){reads++;throw new Error('should not start database work')}},
  ai:{run(){modelCalls++;throw new Error('should not start the model')}},
 }
 t.after(()=>delete globalThis.__operationsFixture)
 const stopped=await next(request())
 assert.equal(stopped.status,503)
 assert.equal(stopped.headers.get('cache-control'),'no-store')
 globalThis.__operationsFixture.identity=async()=>null
 assert.equal((await next(request())).status,401)
 globalThis.__operationsFixture.identity=async()=>({id:'local-admin'})
 globalThis.__operationsFixture.setup=async()=>{throw Error('offline client service')}
 const clientUnavailable=await next(request())
 assert.equal(clientUnavailable.status,503)
 assert.equal(clientUnavailable.headers.get('cache-control'),'no-store')
 assert.equal(reads,0)
 assert.equal(modelCalls,0)
})

test('Admin AI rejects unreadable and oversized drafts before event reads or model access',async t=>{
 let permissionChecks=0
 const db={
  rpc(name){
   permissionChecks++
   assert.equal(name,'upt_is_admin')
   const q={retry(){return q},abortSignal(){return Promise.resolve({data:true,error:null})}}
   return q
  },
  from(){throw Error('An unusable draft must not load operational data')},
 }
 const ai={run(){assert.fail('An unusable draft must not invoke a model')}}
 globalThis.__operationsFixture={db,ai}
 t.after(()=>delete globalThis.__operationsFixture)
 for(const [text,expected] of [['{"message":',400],[' '.repeat(32_769),413]]){
  const make=()=>new Request('https://crew.example.test/api/admin-assistant',{
   method:'POST',headers:{origin:'https://crew.example.test','content-type':'application/json'},body:text,
  })
  for(const respond of [next,request=>native(db,request,ai)]){
   const response=await respond(make())
   assert.equal(response.status,expected)
   const result=await response.json()
   assert.equal(typeof result.error,'string')
   assert.equal(Object.hasOwn(result,'answer'),false)
  }
 }
 assert.equal(permissionChecks,2,"only the original route performs the membership check before parsing")
})

test('ambiguous operational observations do not remove a confirmed row from another event',()=>{
 const expected={id:observationId('01',4),event_id:current,status:'present'}
 const unrelated={...expected,event_id:newer}
 const malformed={id:observationId('01',5),status:'present'}
 const sample=withoutAmbiguousOperationalIdentities([expected,malformed,unrelated,
  {...expected,status:'absent'},{...expected,status:'pending'}],row=>row.id)
 assert.deepEqual(sample,{rows:[unrelated],incomplete:true})
 assert.deepEqual(withoutAmbiguousOperationalIdentities([expected,unrelated],row=>row.id),{
  rows:[expected,unrelated],incomplete:false,
 })
})

test('backstage proof distinguishes a confirmed empty list, partial status, and duplicate identity',()=>{
 const received={event_id:current,guestlist_entry_id:observationId('01',6),artist_received:true}
 const waiting={...received,guestlist_entry_id:observationId('01',7),artist_received:false}
 const other={...received,event_id:newer}
 assert.deepEqual(operationalBackstageEvidence([]),{rows:[],incomplete:false})
 assert.deepEqual(operationalBackstageEvidence([received,waiting,other]),{rows:[received,waiting,other],incomplete:false})
 assert.deepEqual(operationalBackstageEvidence([received,{...waiting,artist_received:null},other]),{rows:[received,other],incomplete:true})
 assert.deepEqual(operationalBackstageEvidence([received,{...received,artist_received:'false'},waiting,other]),{rows:[waiting,other],incomplete:true})
})
