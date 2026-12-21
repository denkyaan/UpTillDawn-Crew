import {confirmedMovementCount,movementSampleSize} from '../lib/administration/movement-sample.ts'
import {confirmedRouteLists,hasText,maybeText} from '../lib/administration/confirmed-route-list.ts'
import {observePromotionTaskList,observePromotionEvidenceList} from '../lib/promotion-task-observations.ts'
import {confirmInvoiceRegisterPage} from '../lib/administration/invoice-register-observation.ts'
// Execute the actual server pages with a read-only in-memory Supabase client.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {confirmedNotificationInboxPage,confirmedNotificationInboxSample} from '../lib/notification-inbox-read.ts'
import {confirmedPushUnreadCount} from '../lib/push-security.ts'
import {withRequestDeadline} from '../lib/request-deadline.ts'
import {listPage,escapeLikeSearch} from '../lib/list-query.ts'
import {administrationModules,administrationCopy} from '../lib/administration/modules.ts'
import {administrationWorkspaceIntro} from '../lib/administration/workspace-copy.ts'
import {invoiceStatuses,invoiceStatusLabels,isOverdueInvoice} from '../lib/administration/invoice-status.ts'

const nodeRequire=createRequire(import.meta.url)
const userId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const user={id:userId,approved:true,account_blocked:false,isOwner:false,isAdmin:true,realIsAdmin:true}
function database(target){
 const calls=[]
 const db={
  auth:{getUser:async()=>({data:{user:{id:userId}},error:null})},
  rpc:name=>{
   if(name==='upt_admin_promotion_task_members')return {order(){return this},range(){return this},abortSignal:async()=>({data:[],error:null,count:0})}
   if(name==='upt_promotion_is_blocked')return {abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve({data:false,error:null})}}
   return Promise.resolve({data:name==='upt_notification_badge_count'?0:[],error:null})
  },
  from:table=>{
   const operations=[]
   const query=new Proxy({}, {get(_target,key){
    if(key==='then')return resolve=>{
     const range=operations.find(([name])=>name==='range')
     const start=range?.[1]??0
     const data=table===target&&range?Array.from({length:range[2]-start+1},(_,n)=>{
      const index=start+n
      return {id:'00000000-0000-4000-8000-'+String(index).padStart(12,'0'),name:'Item '+index,title:'Item '+index,body:null,description:'Details',workplace_id:null,updated_at:'2026-11-07T10:00:00Z',promotion_only:true,kind:'supplier',event_id:null,status:'NOT STARTED',created_at:'2026-11-07T10:00:00Z',user_id:userId,read_at:null,link:null,confirmed_at:null,portal_scope:'promotion',tasks:{id:'10000000-0000-4000-8000-'+String(index).padStart(12,'0'),title:'Item '+index,body:null,description:'Details',event_id:null,promotion_only:true}}
     }):[]
     return Promise.resolve({data,error:null,count:table===target?1000:0}).then(resolve)
    }
    return (...args)=>{operations.push([key,...args]);calls.push({table,method:key,args});return query}
   }})
   return query
  },
 }
 return {db,calls}
}
function loadPage(path,db){
 const source=readFileSync(path,'utf8')
 const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const moduleExports={exports:{}}
 const loadSharedNotificationPage=path.startsWith('app/(app)/notifications/')?()=>null:loadPage('app/(app)/notifications/page.tsx',db)
 const mocks={
  '@/lib/administration/movement-sample':{confirmedMovementCount,movementSampleSize},
  '@/lib/administration/confirmed-route-list':{confirmedRouteLists,hasText,maybeText},
  '@/lib/request-deadline':{withRequestDeadline},
  '@/lib/push-security':{confirmedPushUnreadCount},
  '@/app/(app)/notifications/page':{__esModule:true,default:loadSharedNotificationPage},
  '@/lib/administration/access':{administrationAccess:async()=>({ok:true,db,user})},
  '@/lib/notification-inbox-read':{confirmedNotificationInboxPage,confirmedNotificationInboxSample},
  '@/lib/list-query':{listPage,escapeLikeSearch},
  '@/lib/promotion-task-observations':{observePromotionTaskList,observePromotionEvidenceList},
  '@/lib/actions/auth':{getCurrentUser:async()=>user},
  '@/lib/supabase/crew-server':{createClient:async()=>db},
  '@/lib/server-locale':{requestUiLocale:async()=> 'en'},
  '@/lib/administration/modules':{administrationModules,administrationCopy},
  '@/lib/administration/workspace-copy':{administrationWorkspaceIntro},
  '@/lib/administration/invoice-status':{invoiceStatuses,invoiceStatusLabels,isOverdueInvoice},
  '@/lib/administration/workflow-links':{administrationWorkflowHref:()=>null},
  '@/lib/portal-access':{canOpenPortal:()=>true},
  '@/lib/administration/page-access':{administrationPageAccess:async()=>({ok:true,db,user})},
  '@/lib/administration/invoice-register-observation':{confirmInvoiceRegisterPage},
  '@/lib/administration/invoice-filter-validation':{invoiceDateRange:()=>({from:'',to:''})},
  '@/lib/administration/navigation':{administrationNotificationHref:value=>value},
  'next/navigation':{redirect:path=>{throw Error('Unexpected redirect '+path)},notFound:()=>{throw Error('Unexpected 404')}},
 }
 const stub=()=>null
 const require=name=>{
  if(name==='@/app/(app)/portals/administration/modules/notifications/page')return {__esModule:true,default:loadPage('app/(app)/portals/administration/modules/notifications/page.tsx',db)}
  if(mocks[name])return mocks[name]
  if(name==='@/components/notification-badge-sync')return {NotificationBadgeSync:()=>null}
  if(name.startsWith('@/components/')||name==='next/link')return {__esModule:true,default:stub}
  if(name.startsWith('@/'))return new Proxy({},{get:()=>value=>value})
  return nodeRequire(name)
 }
 runInNewContext(compiled,{exports:moduleExports.exports,module:moduleExports,require,console,URL,URLSearchParams,FormData,Date,Intl,Buffer,File})
 return moduleExports.exports.default
}
function elements(node){
 if(!node||typeof node!=='object')return []
 if(Array.isArray(node))return node.flatMap(elements)
 return [node,...elements(node.props?.children)]
}
const directory='app/(app)/portals/'

for(const scenario of [
 {name:'counterparty directory',path:directory+'administration/counterparties/page.tsx',table:'admin_counterparties',params:{page:'2',q:'100%_crew',kind:'supplier'},start:50},
 {name:'promotion administration',path:directory+'administration/promotion-tasks/page.tsx',table:'tasks',params:{page:'2',q:'100%_crew'},start:50},
 {name:'shared notification inbox',path:'app/(app)/notifications/page.tsx',table:'crew_notifications',params:{page:'2'},start:50},
 {name:'promotion assignment list',path:directory+'promotion/tasks/page.tsx',table:'task_assignments',params:{page:'2'},start:100},
 {name:'canonical Administration notification bookmark',path:directory+'administration/modules/notifications/page.tsx',table:'crew_notifications',params:{notificationPage:'3'},start:100,scope:'administration'},
 {name:'explicit Administration inbox filter wins over a legacy page',path:directory+'administration/modules/notifications/page.tsx',table:'crew_notifications',params:{notificationPage:'3',page:'2',view:'unread'},start:50,scope:'administration'},
 {name:'administration notification module',path:directory+'administration/modules/[slug]/page.tsx',table:'crew_notifications',params:{notificationPage:'2'},start:50,slug:'notifications',scope:'administration'},
]){
 test(scenario.name+' requests and renders page two',async()=>{
  const {db,calls}=database(scenario.table)
  const page=loadPage(scenario.path,db)
  let tree=await page({searchParams:Promise.resolve(scenario.params),params:Promise.resolve({slug:scenario.slug})})
  if(scenario.scope){
   const params=await tree.props.searchParams
   assert.equal(params.scope,scenario.scope)
   assert.equal(params.view,scenario.params.view??'all')
   tree=await tree.type(tree.props)
  }
  const range=calls.find(call=>call.table===scenario.table&&call.method==='range')
  assert.ok(range,'Missing database pagination')
  assert.equal(range.args[0],scenario.start)
  const nodes=elements(tree)
  const hrefs=nodes.map(node=>node.props?.href).filter(value=>typeof value==='string')
  const previous=scenario.start===100&&scenario.scope?'2':'1'
  assert.ok(hrefs.some(href=>new URL(href,'http://fixture.invalid').searchParams.get('page')===previous),'Missing working previous page link')
  if(scenario.scope)assert.ok(hrefs.some(href=>href.startsWith('/portals/administration/modules/notifications?')&&new URL(href,'http://fixture.invalid').searchParams.get('view')===(scenario.params.view??'all')))
  if(scenario.params.q){
   assert.ok(calls.some(call=>call.method==='ilike'&&call.args[1]===String.raw`%100\%\_crew%`),'Search wildcards must remain literal')
   assert.ok(hrefs.some(href=>href.includes('q=100%25_crew')),'Pagination lost the search filter')
  }
 })
}

const inboxPage='app/(app)/notifications/page.tsx'
function renderedText(node){
 if(typeof node==='string'||typeof node==='number')return String(node)
 if(Array.isArray(node))return node.map(renderedText).join('')
 if(!node||typeof node!=='object')return ''
 return renderedText(node.props?.children)
}
async function renderInbox(rows,count,scope='promotion',pageNumber='1',sampleRow={read_at:'2026-03-08T10:00:00Z'}){
 let samples=0
 const db={
  auth:{getUser:async()=>({data:{user:{id:userId}},error:null})},
  rpc:name=>{assert.equal(name,'upt_notification_badge_count');return {retry(enabled){assert.equal(enabled,false);return this},abortSignal:async()=>({data:count,error:null})}},
  from:table=>{
   assert.equal(table,'crew_notifications')
   let sample=false
   const query=new Proxy({}, {get(_t,key){
    if(key==='then')return resolve=>Promise.resolve({data:sample?sampleRow:rows,error:null}).then(resolve)
    if(key==='select')return fields=>{sample=fields==='read_at';if(sample)samples++;return query}
    return ()=>query
   }})
   return query
  },
 }
 const page=loadPage(inboxPage,db)
 const tree=await page({searchParams:Promise.resolve({page:pageNumber,view:'unread',scope})})
 return {tree,nodes:elements(tree),samples}
}
test('inbox does not clear a badge or fabricate a zero when the count is unconfirmed',async()=>{
 for(const invalid of [null,undefined,-1,1.5,'0',Number.MAX_SAFE_INTEGER+1]){
  const {nodes,tree,samples}=await renderInbox([],invalid)
  assert.ok(nodes.some(node=>node.props?.role==='alert'))
  assert.match(renderedText(tree),/Could not check the status of your entire inbox/)
  assert.ok(!nodes.some(node=>Object.hasOwn(node.props??{},'count')))
  assert.ok(!renderedText(tree).includes('Unread (0)'))
  assert.equal(samples,1,'confirmed rows are fetched independently')
  assert.ok(nodes.some(node=>node.props?.href==='/portals/promotion/notifications?view=all&scope=promotion'))
 }
 for(const valid of [0,5]){
  const {nodes,tree}=await renderInbox([],valid)
  assert.ok(!nodes.some(node=>node.props?.role==='alert'))
  assert.ok(nodes.some(node=>node.props?.count===valid))
  assert.ok(renderedText(tree).includes('Unread ('+valid+')'))
 }
})
test('inbox does not present a missing or malformed page as proof of no unread rows',async()=>{
 for(const rows of [null,undefined,{},[null],[{}]]){
  const {nodes,tree,samples}=await renderInbox(rows,2,'administration','2')
  assert.ok(nodes.some(node=>node.props?.role==='alert'))
  assert.ok(!renderedText(tree).includes('No unread notifications.'))
  assert.equal(samples,0,'avoid deriving bulk actions from an invalid page')
  assert.ok(!nodes.some(node=>typeof node.props?.action==='function'))
  const hrefs=nodes.map(node=>node.props?.href)
  assert.ok(hrefs.includes('/portals/administration/modules/notifications?page=1&view=unread&scope=administration'))
  assert.ok(!hrefs.includes('/portals/administration/modules/notifications?page=3&view=unread&scope=administration'))
 }
})
test('an invalid inbox sample does not expose a bulk removal button or disable page recovery',async()=>{
 const {nodes,tree,samples}=await renderInbox([],0,'promotion','2',{})
 assert.equal(samples,1)
 assert.match(renderedText(tree),/Could not check the status of your entire inbox/)
 assert.ok(!nodes.some(node=>typeof node.props?.action==='function'))
 assert.ok(nodes.some(node=>node.props?.href==='/portals/promotion/notifications?page=1&view=unread&scope=promotion'))
})

test('counterparty list survives a timed-out selected row without treating it as missing',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const {db,calls}=database('admin_counterparties'),from=db.from
 let getSignal
 const started=new Promise(resolve=>{getSignal=resolve})
 db.from=name=>{
  const query=from(name)
  const next=()=>new Promise(()=>{})
  return {
   select(fields){return fields.includes('street_address')?this:query.select(fields)},
   eq(key,value){assert.equal(key,'id');assert.equal(value,userId);return this},
   retry(value){assert.equal(value,false);return this},
   abortSignal(signal){getSignal(signal);return this},
   maybeSingle:next,
  }
 }
 const page=loadPage(directory+'administration/counterparties/page.tsx',db)
 const rendering=page({searchParams:Promise.resolve({edit:userId,page:'2',kind:'supplier'})})
 const signal=await started
 await new Promise(resolve=>setImmediate(resolve)) // Let the independent list resolve first.
 t.mock.timers.tick(6500)
 assert.equal(signal.aborted,true)
 const tree=await rendering
 const nodes=elements(tree)
 assert.ok(nodes.some(node=>node.props?.['data-counterparty-read-state']==='record'))
 assert.ok(!nodes.some(node=>node.props?.['data-counterparty-read-state']==='missing'))
 assert.match(renderedText(tree),/Item 50/)
 assert.ok(calls.some(call=>call.method==='retry'&&call.args[0]===false))
})

test('Original counterparty directory renders verified list and editor states independently without losing its selected search',async()=>{
 const contact='ecba0000-0000-4000-8000-000000000001'
 const row={id:contact,name:'Fixture partnership',kind:'supplier',email:'local@example.invalid'}
 const other={...row,id:'ecba0000-0000-4000-8000-000000000002',name:'Previously selected record'}
 const good={data:[row],error:null},selected={data:row,error:null}
 for(const [listing,record,alerts,showList,showEditor] of [
  [{data:[row]},selected,['list'],false,true],
  [{data:[row],error:false},selected,['list'],false,true],
  [{data:[row,{...row,id:contact.toUpperCase()}],error:null},selected,['list'],false,true],
  [{data:[{...row,name:'  '}],error:null},selected,['list'],false,true],
  [good,{data:row},['record'],true,false],
  [good,{data:null,error:false},['record'],true,false],
  [good,{data:other,error:null},['record'],true,false],
  [good,{data:null,error:null},['missing'],true,false],
  [good,selected,[],true,true],
 ]){
  const db={from(table){
   assert.equal(table,'admin_counterparties')
   let single=false
   const query=new Proxy({}, {get(_target,key){
    if(key==='then')return resolve=>Promise.resolve(single?record:listing).then(resolve)
    if(key==='maybeSingle')return ()=>{single=true;return query}
    if(key==='retry')return enabled=>{assert.equal(enabled,false);return query}
    return ()=>query
   }})
   return query
  }}
  const tree=await loadPage(directory+'administration/counterparties/page.tsx',db)({
   searchParams:Promise.resolve({q:'Sound & Light',kind:'supplier',page:'2',edit:contact}),
  })
  const nodes=elements(tree),hrefs=nodes.map(node=>node.props?.href).filter(href=>typeof href==='string')
  assert.deepEqual(nodes.map(node=>node.props?.['data-counterparty-read-state']).filter(Boolean),alerts)
  assert.equal(hrefs.some(href=>href.includes('edit='+contact)),showList)
  assert.equal(nodes.some(node=>node.props?.defaultValue===row.email),showEditor)
  assert.doesNotMatch(renderedText(tree),/Previously selected record/)
  assert.equal(hrefs.some(href=>href.includes('q=Sound+%26+Light')&&href.includes('kind=supplier')),showList)
  if(alerts.some(alert=>alert!=='missing'))assert.ok(hrefs.includes(''))
 }
})

test('Original promotion picker requires a stable exact roster across pages before offering assignment',async()=>{
 const event='f0000000-0000-4000-8000-000000000001',task='f0000000-0000-4000-8000-000000000002'
 const member=i=>'e0000000-0000-4000-8000-'+String(i).padStart(12,'0')
 const members=Array.from({length:1001},(_,i)=>({event_id:event,user_id:member(i)}))
 for(const mode of ['complete','different total','duplicate','incomplete','unavailable']){
  const reads=[]
  const record=(data,count=data.length)=>({data,count,error:null})
  const query=(table,load)=>{let offset=0;let selected=[]
   const q={select(){return q},eq(){return q},in(_field,list){selected=list;return q},order(){return q},limit(){return q},
    range(from){offset=from;return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);reads.push([table,offset]);return Promise.resolve(load(offset,selected))}}
   return q
  }
  const db={
   from(table){return query(table,offset=>{
    if(table==='tasks')return record([{id:task,title:'Flyer briefing',description:null,event_id:event,workplace_id:null,created_at:'2026-03-01T10:00:00Z',updated_at:'2026-03-01T10:00:00Z',promotion_only:false}])
    if(table==='events')return record([{id:event,name:'Friday show'}])
    if(table==='task_assignments')return record([])
    assert.equal(table,'event_members')
    if(offset===0)return record(members.slice(0,1000),mode==='different total'?1002:1001)
    if(mode==='unavailable')return {data:null,count:null,error:{code:'timeout'}}
    if(mode==='incomplete')return record([],1001)
    return record([mode==='duplicate'?members[0]:members[1000]],1001)
   })},
   rpc(name){return query(name,(_offset,selected)=>{
    if(name==='upt_admin_promotion_task_members')return record([{user_id:member(0),full_name:'Crew 0'}])
    assert.equal(name,'upt_visible_operational_profiles')
    return record(selected.map(id=>({id,full_name:'Crew '+id.slice(-4)})))
   })},
  }
  const page=loadPage(directory+'administration/promotion-tasks/page.tsx',db)
  let tree=await page({searchParams:Promise.resolve({})})
  const nodes=elements(tree)
  assert.ok(renderedText(tree).includes('Flyer briefing'),mode)
  assert.deepEqual(reads.filter(r=>r[0]==='event_members').map(r=>r[1]),[0,1000],mode)
  const picker=nodes.find(x=>x.type==='select'&&x.props?.name==='user_id')
  assert.equal(Boolean(picker),mode==='complete',mode)
  if(mode==='complete')assert.ok(elements(picker).some(x=>x.props?.value===member(0)))
  else assert.ok(nodes.some(x=>x.type==='a'&&renderedText(x)==='Try again'),mode)
 }
})
