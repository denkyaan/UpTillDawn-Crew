import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const fixtureName='globalThis.originalStockLifecycleFixture'
const mocked={
 '@/lib/supabase/crew-server':`export const createClient=async()=>${fixtureName}.db`,
 '@/lib/save-success':`export const revalidatePath=async path=>${fixtureName}.refresh.push(path);export const markSaveSuccess=async()=>{}`,
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected lookup")}',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("no provider")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected navigation")}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,s,next){
 if(Object.hasOwn(mocked,id))return {url:'data:text/javascript,'+encodeURIComponent(mocked[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const actions=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())
const [actor,workplace,item,issue,request,saved]=Array.from({length:6},(_,i)=>'75000000-0000-4000-8000-'+String(i+1).padStart(12,'0'))
const result=data=>({data,error:null})
const make=data=>{const form=new FormData();for(const [k,v] of Object.entries(data))form.set(k,v);return form}
const qty={p_quantity:2,p_notes:'Check fixture'}
const issuePayload={p_issue:issue,p_condition:'returned',...qty}
const issuedValues={issue_id:issue,condition:'returned'}
const cases=[
 ['createInventoryItem','upt_create_inventory_item',true,true,{workplace_id:workplace,name:'  Fixture cups  '},
  {p_workplace:workplace,p_name:'Fixture cups',p_category:undefined,p_quantity:2,p_item_kind:'consumable'}],
 ['updateInventoryAssetDetails','upt_set_inventory_asset_details',false,true,
  {item_id:item,item_kind:'asset',asset_code:'  Asset42  ',barcode:'  000042 ',serial_number:''},
  {p_item:item,p_kind:'asset',p_asset_code:'Asset42',p_barcode:'000042',p_serial_number:undefined}],
 ['reportWorkplaceInventoryCondition','upt_report_workplace_inventory_condition',false,true,
  {item_id:item,condition:'damaged',phase:'opening'}, {p_item:item,p_condition:'damaged',p_phase:'opening',...qty}],
 ['restockInventoryItem','upt_restock_inventory_item',false,true,{item_id:item},{p_item:item,...qty}],
 ['issueInventoryItem','upt_issue_inventory',true,true,{item_id:item,user_id:actor},{p_item:item,p_user:actor,...qty}],
 ['settleInventoryIssue','upt_settle_inventory_issue',false,false,issuedValues,issuePayload],
 ['requestInventorySettlement','upt_request_inventory_settlement',true,false,issuedValues,issuePayload],
 ['cancelInventorySettlement','upt_cancel_inventory_settlement',false,false,{request_id:request},{p_request:request}],
 ['decideInventorySettlement','upt_decide_inventory_settlement',false,true,{request_id:request,decision:'approved',note:' '},
  {p_request:request,p_decision:'approved'}],
 ['restoreInventoryQuantity','upt_restore_inventory_quantity',false,true,{item_id:item,condition:'missing'},
  {p_item:item,p_condition:'missing',...qty}],
]
function setup(t,role,receipt){
 const writes=[],refresh=[]
 globalThis.originalStockLifecycleFixture={refresh,db:{
  auth:{getUser:async()=>result({user:{id:actor}})},
  rpc(name,args){
   if(name==='upt_current_profile')return Promise.resolve(result([{approved:true,account_blocked:false,role:'admin'}]))
   if(name==='upt_current_effective_role')return Promise.resolve(result(role))
   writes.push([name,args])
   let retryMode
   const q={retry(value){retryMode=value;return q},abortSignal(signal){
    assert.equal(retryMode,false)
    assert.equal(signal.aborted,false)
    return Promise.resolve(receipt)
   }}
   return q
  },
 }}
 t.after(()=>delete globalThis.originalStockLifecycleFixture)
 return {writes,refresh}
}

for(const [action,rpc,returnsId,managerOnly,fields,expectedPayload] of cases){
 test('original stock lifecycle: '+action+' respects scope and only confirms one written receipt',async t=>{
  const task=actions[action],form=make({quantity:'2',notes:'  Check fixture  ',...fields})
  const allowed=managerOnly?'responsible_lead':'staff'
  for(const [outcome,receipt] of [
   ['ok',result(returnsId?saved:null)],['rejected',{data:null,error:{code:'P0001'}}],
   ['ambiguous',result(returnsId?null:saved)],
  ]){
   const f=setup(t,allowed,receipt)
   if(outcome==='ok'){await task(form);assert.ok(f.refresh.length>0)}
   else{
    await assert.rejects(task(form),outcome==='rejected'?/Opslaan mislukt/:{name:'InventoryWriteUnconfirmed'})
    assert.deepEqual(f.refresh,[])
   }
   assert.deepEqual(f.writes,[[rpc,expectedPayload]])
  }
  if(managerOnly){
   const denied=setup(t,'staff',result(returnsId?saved:null))
   await assert.rejects(task(form),/Geen toegang|Alleen admin of verantwoordelijke/)
   assert.deepEqual(denied.writes,[])
   assert.deepEqual(denied.refresh,[])
  }
 })
}
test('original settlement retains the rejection reason and rejects a blank explanation before saving',async t=>{
 const blank=setup(t,'admin',result(null))
 await assert.rejects(actions.decideInventorySettlement(make({request_id:request,decision:'rejected',note:' '})),{cause:'inventory_decision_note'})
 assert.deepEqual(blank.writes,[])
 const valid=setup(t,'admin',result(null))
 await actions.decideInventorySettlement(make({request_id:request,decision:'rejected',note:'  Missing item needs photo   '}))
 assert.deepEqual(valid.writes,[['upt_decide_inventory_settlement',{p_request:request,p_decision:'rejected',p_note:'Missing item needs photo'}]])
})

test('original inventory never writes ambiguous quantities or turns an uploaded value into a label',async t=>{
 for(const [name,fields,field] of [
  ['createInventoryItem',{workplace_id:workplace,name:'Cup',quantity:'2'},'category'],
  ['updateInventoryAssetDetails',{item_id:item,item_kind:'asset',asset_code:'X'},'asset_code'],
  ['reportWorkplaceInventoryCondition',{item_id:item,condition:'damaged',phase:'opening',quantity:'2'},'condition'],
  ['restockInventoryItem',{item_id:item,quantity:'2'},'quantity'],
  ['issueInventoryItem',{item_id:item,user_id:actor,quantity:'2'},'user_id'],
  ['settleInventoryIssue',{issue_id:issue,condition:'returned',quantity:'2'},'notes'],
  ['requestInventorySettlement',{issue_id:issue,condition:'returned',quantity:'2'},'condition'],
  ['cancelInventorySettlement',{request_id:request},'request_id'],
  ['decideInventorySettlement',{request_id:request,decision:'approved',note:'Checked'},'note'],
  ['restoreInventoryQuantity',{item_id:item,condition:'damaged',quantity:'2'},'item_id'],
 ]){
  for(const kind of ['file','duplicate']){
   const form=make(fields)
   if(kind==='file')form.set(field,new File(['Label'],'label.txt'))
   else{form.set(field,form.get(field)??'First');form.append(field,'Second')}
   const f=setup(t,'admin',result(null))
   await assert.rejects(actions[name](form),{message:"Invalid inventory form value"})
   assert.deepEqual(f.writes,[],name+' '+kind)
   assert.deepEqual(f.refresh,[])
  }
 }
 for(const quantity of ['1e4','0x10','1.0','+1','0','100001','']){
  const f=setup(t,'admin',result(null))
  await assert.rejects(actions.restockInventoryItem(make({item_id:item,quantity})),{message:'Invalid inventory quantity'})
  assert.deepEqual(f.writes,[],quantity)
 }
})
