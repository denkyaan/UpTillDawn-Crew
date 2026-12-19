import test from 'node:test'
import assert from 'node:assert/strict'
import {observePromotionEvidenceList,observePromotionTaskList} from '../lib/promotion-task-observations.ts'

const assignment='72bc7c55-3b08-49dc-bcf2-bcceaa4c80d8'
const outside='82bc7c55-3b08-49dc-bcf2-bcceaa4c80d8'
const timestamp='2026-01-02T10:00:00Z'
const task={id:assignment,status:'IN PROGRESS',confirmed_at:timestamp,portal_scope:'promotion',
 tasks:{id:outside,event_id:null,title:'Fixture assignment',description:null,promotion_only:true}}
const evidence={assignment_id:assignment,verification_status:'pending',verification_details:null,submitted_at:timestamp}

test('Promotion checks actual assignment rows and distinguishes genuine empty data from lost responses',()=>{
 const list=(data,error=null)=>observePromotionTaskList({data,error})
 assert.deepEqual(list([]),[])
 assert.deepEqual(list([task]),[task])
 for(const data of [null,{},[null],[task,task],[{...task,confirmed_at:'bad'}],[{...task,portal_scope:'event_operations'}],
  [{...task,tasks:null}],[{...task,tasks:{...task.tasks,promotion_only:null}}],Array(102).fill(task)]){
  assert.equal(list(data),null)
 }
 assert.equal(list([task],Error('synthetic read failure')),null)
})

test('Promotion only shows verified evidence responses for displayed assignments',()=>{
 const list=(data,error=null)=>observePromotionEvidenceList({data,error},new Set([assignment]))
 assert.deepEqual(list([]),[])
 assert.deepEqual(list([evidence]),[evidence])
 const second={...evidence,verification_status:'verified'}
 assert.deepEqual(list([evidence,second]),[evidence,second])
 for(const data of [null,{length:0},[null],[{...evidence,assignment_id:outside}],
  [{...evidence,verification_status:''}],[{...evidence,submitted_at:'invalid'}],Array(1001).fill(evidence)]){
  assert.equal(list(data),null)
 }
 assert.equal(list([evidence],Error('synthetic read failure')),null)
})
