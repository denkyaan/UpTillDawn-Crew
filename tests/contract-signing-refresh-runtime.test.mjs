import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {matchesSigningObservation} from '../lib/administration/contract-signing-observation.ts'

const path=new URL('../lib/administration/contract-signing-refresh.ts',import.meta.url).href
const status=new URL('../lib/administration/contract-signing-status.ts',import.meta.url).href
const hooks=registerHooks({resolve(id,context,next){
 if([path,status].includes(context.parentURL)){
  if(id==='server-only')return {url:'data:text/javascript,export {}',shortCircuit:true}
  if(id==='./contract-signing-supabase')return {url:'data:text/javascript,export const authorizedSigningLedger=async()=>globalThis.signingTestLedger',shortCircuit:true}
  if(id==='./documenso-envelope')return {url:'data:text/javascript,export const getContractSigningStatus=async id=>globalThis.signingTestProvider(id)',shortCircuit:true}
  if(id.startsWith('./'))return next(id+'.ts',context)
 }
 return next(id,context)
}})
const {refreshContractSigningStatus}=await import(path).finally(()=>hooks.deregister())
const documentId='00000000-0000-4000-8000-000000000033'
const bookingId='00000000-0000-4000-8000-000000000055'
const input={documentType:'artist',documentId,version:4}
const record={...input,envelopeId:'fixture-envelope',state:'sent'}
const receipt={bookingId,versionId:documentId,version:4}
async function refresh(row,remote,check){
 const reads=[]
 globalThis.signingTestLedger={load:async request=>{assert.deepEqual(request,input);return row}}
 globalThis.signingTestProvider=async id=>{reads.push(id);return remote}
 try{await check(refreshContractSigningStatus(input),reads)}
 finally{delete globalThis.signingTestLedger;delete globalThis.signingTestProvider}
}

test('original signed agreement reads and compares the exact remote contract without writing',async()=>{
 await refresh(record,{id:record.envelopeId,status:'COMPLETED'},async(result,calls)=>{
  assert.deepEqual(await result,{state:'sent',remoteState:'completed',requiresReconciliation:true})
  assert.deepEqual(calls,[record.envelopeId])
 })
 await refresh(record,{id:record.envelopeId,status:'PENDING'},async(result,calls)=>{
  assert.deepEqual(await result,{state:'sent',remoteState:'sent',requiresReconciliation:false})
  assert.deepEqual(calls,[record.envelopeId])
 })
})

test('original signing refresh checks identity and rejects mismatched or stale receipts',async()=>{
 for(const row of [null,{...record,version:5},{...record,documentId:bookingId},{...record,documentType:'staff'},{...record,envelopeId:null}]){
  await refresh(row,{},async(result,calls)=>{await assert.rejects(result);assert.deepEqual(calls,[])})
 }
 for(const remote of [{id:'another',status:'COMPLETED'},{id:record.envelopeId,status:'DRAFT'}]){
  await refresh(record,remote,async(result,calls)=>{await assert.rejects(result);assert.deepEqual(calls,[record.envelopeId])})
 }
})

test('signing UI never presents a wrong-version, contradictory or invalid provider observation',()=>{
 const next={...receipt,state:'sent',remoteState:'completed',requiresReconciliation:true}
 assert.equal(matchesSigningObservation(next,receipt),true)
 assert.equal(matchesSigningObservation({...next,state:'completed',requiresReconciliation:false},receipt),true)
 for(const value of [null,[],{...next,bookingId:documentId},{...next,versionId:bookingId},
  {...next,version:5},{...next,requiresReconciliation:false},{...next,remoteState:'draft'},
  {...next,state:'cancelled'},{...next,remoteState:'oversized'},{...next,state:'constructor'}]){
  assert.equal(matchesSigningObservation(value,receipt),false)
 }
})
