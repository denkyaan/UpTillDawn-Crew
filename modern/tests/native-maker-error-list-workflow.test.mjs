import test from 'node:test'
import {processErrorReport} from '../src/api/native-error-ai.ts'
import assert from 'node:assert/strict'
import {makerReadResponse} from '../src/api/native-maker-reads.ts'

const path='/api/god/error-reports'
const origin='https://crew.fixture.invalid'
const cookie='uptilldawn-god-session=synthetic-maker-session'
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const first={id,status:'needs_maker',route:'/workplaces',error_message:'Fixture: stock count could not load',
 created_at:'2026-03-16T18:00:00.010001Z',last_reported_at:'2026-03-16T18:00:00.010002Z',reported_count:3}
const second={...first,id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',status:'auto_resolved',reported_count:1}
function fixture(read){
 const calls=[]
 const db={rpc(name,args){
  calls.push([name,args])
  const query={
   retry(value){assert.equal(value,false);return query},
   abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    if(name==='upt_god_session_valid')return Promise.resolve({data:true,error:null})
    return read(signal,name)
   },
  }
  return query
 }}
 const open=(query='',signal)=>makerReadResponse(db,new Request(origin+path+query,{signal}),cookie,path)
 return {open,calls}
}
const result=data=>Promise.resolve({data,error:null})

test('Worker error inbox keeps a complete empty list separate from interrupted or inconsistent report reads',async()=>{
 for(const [query,data,status,expectedLimit] of [
  ['',[],200,50],['?limit=garbled',[first],200,50],['?limit=-1',[second],200,1],
  ['?limit=2.8',[first,second],200,2],['?limit=1',[first,second],503,1],
  ['',null,503,50],['',[first,{...first,id:id.toUpperCase()}],503,50],
  ['',[{...first,status:'unknown'}],503,50],['',[{...first,route:null}],503,50],
  ['',[{...first,error_message:7}],503,50],['',[{...first,reported_count:0}],503,50],
  ['',[{...first,route:'/inventory',ai_summary:''}],200,50],
  ['',[{...first,ai_summary:{}}],503,50],
 ]){
  const f=fixture(()=>result(data))
  const response=await f.open(query)
  assert.equal(response.status,status,JSON.stringify({query,data}))
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.equal(f.calls.length,2)
  assert.deepEqual(f.calls[1],['upt_god_error_reports',{p_token:'synthetic-maker-session',p_limit:expectedLimit}])
  assert.deepEqual(await response.json(),status===200?{reports:data}:{error:'Foutrapporten zijn tijdelijk niet controleerbaar.'})
 }
})

test('Opening a Worker error detail requires the matching open report, not a closed or older timestamp',async()=>{
 for(const [data,status] of [
  [null,200], [first,200], [{...first,id:id.toUpperCase()},200],
  [second,503], [{...first,status:'resolved'},503], [[first],503],
  [{...first,last_reported_at:'2026-03-16T18:00:00.010000Z'},503],
  [{...first,last_reported_at:null},503], [{...first,reported_count:2.5},503],
 ]){
  const f=fixture(()=>result(data))
  const response=await f.open('?id='+id)
  assert.equal(response.status,status,JSON.stringify(data))
  assert.deepEqual(f.calls[1],['upt_god_open_error_report',{p_token:'synthetic-maker-session',p_report:id}])
  assert.deepEqual(await response.json(),status===200?{report:data}:{error:'Foutrapport is tijdelijk niet controleerbaar.'})
 }
 const f=fixture(()=>assert.fail('two selected reports never trigger a read'))
 assert.equal((await f.open('?id='+id+'&id='+id)).status,400)
 assert.equal(f.calls.length,1)
})

test('A cancelled Worker error inbox read releases its transport and a new view gets its own fresh result',async()=>{
 const started=Promise.withResolvers(),pending=Promise.withResolvers()
 let reportReads=0
 const f=fixture(signal=>{
  if(reportReads++>0)return result([first])
  started.resolve(signal)
  return pending.promise
 })
 const controller=new AbortController()
 const waiting=f.open('?',controller.signal)
 const signal=await started.promise
 controller.abort()
 try{
  const result=await waiting
  assert.equal(result.status,503)
  assert.equal(signal.aborted,true)
  assert.equal(reportReads,1)
 }finally{pending.resolve({data:[second],error:null})}
 const retried=await f.open()
 assert.equal(retried.status,200)
 assert.deepEqual(await retried.json(),{reports:[first]})
 assert.equal(reportReads,2)
})

test('Error AI acquires one confirmed claim and does not read or finish an unconfirmed attempt',async t=>{
 const claim='upt_claim_error_report_ai'
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('error processing uses only local fixture replies'))
 const observed=t.mock.method(console,'error',()=>{})
 for(const [report,data,error,writes,log] of [
  ['not-a-report',null,null,0,false],
  [id,null,null,1,false],
  [id,'00000000-0000-0000-0000-000000000000',null,1,false],
  [id,second.id,{message:'fixture claim temporarily unavailable'},1,true],
  [id,second.id,undefined,1,true],
 ]){
  const before=observed.mock.callCount(),calls=[]
  const db={
   rpc(name,args){
    calls.push([name,args])
    assert.equal(name,claim)
    return {
     retry(value){assert.equal(value,false);return this},
     abortSignal(signal){assert.equal(signal.aborted,false);return Promise.resolve({data,error})},
    }
   },
   from:()=>assert.fail('unconfirmed claim cannot read details'),
  }
  await processErrorReport(db,report,{run:async()=>assert.fail('unconfirmed claim cannot classify')})
  assert.deepEqual(calls,writes?[[claim,{p_report:id}]]:[])
  assert.equal(observed.mock.callCount()-before,log?1:0)
 }
 assert.equal(network.mock.callCount(),0)
})

test('incomplete error report evidence has one unresolved diagnostic receipt, without finalization replay',async t=>{
 const log=t.mock.method(console,'error',()=>{})
 const claim='upt_claim_error_report_ai', finish='upt_finish_error_report_ai_attempt'
 for(const [lookup,ack,unconfirmed] of [
  [null,{data:true,error:null},false],
  [{...first,error_name:7},{data:false,error:null},false],
  [{...first,source:'manual',reported_count:0},{data:true,error:{message:'unavailable'}},true],
  [{...first,source:'manual',error_message:null},{data:undefined,error:null},true],
  [{...first,source:'manual',reported_count:1},new Error('lost fixture receipt'),true],
 ]){
  const calls=[]
  const op=(reply)=>({retry(flag){assert.equal(flag,false);return this},abortSignal(signal){
   assert.equal(signal.aborted,false)
   if(reply instanceof Error)throw reply
   return Promise.resolve(reply)
  }})
  const db={
   rpc(name,args){
    calls.push([name,args])
    if(name===claim)return op({data:second.id,error:null})
    assert.equal(name,finish)
    return op(ack)
   },
   from(table){
    assert.equal(table,'user_error_reports')
    const q={select:()=>q,eq:(key,value)=>{assert.deepEqual([key,value],['id',id]);return q},
     retry:value=>{assert.equal(value,false);return q},
     abortSignal:signal=>{assert.equal(signal.aborted,false);return q},
     single:async()=>{
      calls.push(['read'])
      return lookup?.source==='manual'&&lookup?.error_message===first.error_message&&lookup?.reported_count===1?
       {data:lookup,error:{message:'fixture read lost'}}:{data:lookup,error:null}
     },
    }
    return q
   },
  }
  const before=log.mock.callCount()
  await processErrorReport(db,id,{run:async()=>assert.fail('incomplete read must not start Error AI')})
  assert.deepEqual(calls.map(([name])=>name),[claim,'read',finish])
  assert.deepEqual(calls[2][1],{
   p_report:id,p_attempt:second.id,p_status:'failed',p_category:'unknown',p_severity:'medium',
   p_summary:'De achtergrondanalyse kon dit foutrapport niet volledig lezen.',
   p_user_message:'Je foutrapport is bewaard. Het is nog niet opgelost.',p_auto_action:'none',p_maker_action_required:false,
   p_maker_action:undefined,p_god_prompt:undefined,
  })
  assert.equal(log.mock.callCount()-before,unconfirmed?2:1)
 }
})
