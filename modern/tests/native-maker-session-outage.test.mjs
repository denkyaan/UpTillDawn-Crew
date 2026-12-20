import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeMakerStudioReadResponse} from '../src/api/native-maker-studio-reads.ts'
import {nativeMakerBusinessResponse} from '../src/api/native-maker-business-writes.ts'
import {makerAuthorization,makerError} from '../src/api/native-maker-execution-guard.ts'
import {makerReadResponse} from '../src/api/native-maker-reads.ts'

const env={SUPABASE_URL:'https://npbjrtiolqperdgljnhi.supabase.co'}
const cookie='uptilldawn-god-session=synthetic-only'
const make=path=>new Request('https://fixture.invalid'+path)
const paths=[
 db=>nativeMakerStudioReadResponse(db,make('/api/god/source'),cookie,env,'/api/god/source'),
 db=>nativeMakerBusinessResponse(db,make('/api/god/report'),cookie,env,'report'),
 db=>makerAuthorization(db,make('/api/god/text'),cookie,env).catch(makerError),
 db=>makerReadResponse(db,make('/api/god/error-reports'),cookie,'/api/god/error-reports'),
]
test('a temporary session validation outage never discards the session or starts a protected operation',async()=>{
 for(const invoke of paths){
  for(const [result,status] of [[{data:false,error:null},401],[{data:true,error:{message:'fixture detail'}},503],
   [{data:null,error:null},503],[Error('fixture network failure'),503]]){
   const calls=[]
   const db={async rpc(...args){
    calls.push(args)
    assert.equal(args[0],'upt_god_session_valid')
    if(result instanceof Error)throw result
    return result
   }}
   const response=await invoke(db)
   assert.equal(response.status,status)
   assert.doesNotMatch(await response.text(),/fixture detail|synthetic-only|network failure/)
   assert.equal(response.headers.get('set-cookie'),null)
   assert.deepEqual(calls,[['upt_god_session_valid',{p_token:'synthetic-only'}]])
  }
 }
})
