import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedReturnReviews as confirm} from '../lib/crew/inventory-return-reviews.ts'

const id=n=>'62000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [review,workplace,event,issue,worker,foreign]=[1,2,3,4,5,6].map(id)
const workplaces=[{id:workplace,event_id:event}]
const record={id:review,event_id:event,workplace_id:workplace,issue_id:issue,user_id:worker,
 condition:'returned',quantity:1,notes:null,status:'pending',inventory_issues:{
  id:issue,event_id:event,workplace_id:workplace,user_id:worker,outstanding_quantity:1,
  inventory_items:{name:'Spare cable',event_id:event,workplace_id:workplace},
 }}
const result=data=>({data,error:null,count:data.length})

test('inventory exposes only complete pending reports for the verified workplace and material',()=>{
 assert.deepEqual(confirm(result([]),workplaces),[])
 for(const [condition,notes] of [['returned',null],['damaged','Photo follows'],['missing','Reported after closing']]){
  assert.deepEqual(confirm(result([{...record,condition,notes}]),workplaces),[
   {id:review,workplace_id:workplace,condition,quantity:1,notes,item:'Spare cable'},
  ])
 }
})
test('inventory refuses incomplete results, duplicate reports and cross-workplace issue details',()=>{
 for(const bad of [null,{data:[],count:0},{...result([record]),count:2},result([record,record]),result([null])])
  assert.equal(confirm(bad,workplaces),null)
 for(const patch of [
  {id:'wrong'},{workplace_id:foreign},{event_id:foreign},{issue_id:foreign},{condition:'other'},
  {status:'approved'},{quantity:0},{quantity:2},{quantity:1.5},{user_id:foreign},{user_id:null},{notes:[]},
  {inventory_issues:null},{inventory_issues:{...record.inventory_issues,workplace_id:foreign}},
  {inventory_issues:{...record.inventory_issues,event_id:foreign}},
  {inventory_issues:{...record.inventory_issues,outstanding_quantity:'1'}},
  ...[null,{name:''},{name:'Cable',event_id:foreign,workplace_id:workplace},{name:null,event_id:event,workplace_id:workplace}].map(inventory_items=>({
   inventory_issues:{...record.inventory_issues,inventory_items},
  })),
 ])assert.equal(confirm(result([{...record,...patch}]),workplaces),null)
 assert.equal(confirm(result([record]),[]),null)
})
