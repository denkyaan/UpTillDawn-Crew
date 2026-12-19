import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {encode,decode} from '../lib/migration/wire.ts'
import {CrewConfirmationUnconfirmed} from '../lib/crew/crew-confirmation-receipt.ts'
import {crewConfirmationCopy} from '../lib/crew/crew-confirmation-copy.ts'

const key='lib/actions/personnel.ts#setPersonnelBlock'
const source=new URL('../app/api/migration/actions/route.ts',import.meta.url).href
const slot=Symbol.for('upt.fixture.migration-confirmation')
const bridge=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
const mocks={
 '@/lib/actions/auth':'export const getCurrentUser=()=>({id:"synthetic-operator"})',
 '@/lib/migration/main-qa-boundary':'export const migrationRequestAllowed=()=>true',
 '@/lib/migration/original-action-registry':`export const originalActions={${JSON.stringify(key)}:()=> (...args)=>globalThis[Symbol.for("upt.fixture.migration-confirmation")](...args)}`,
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL!==source)return next(id,context)
 if(Object.hasOwn(mocks,id))return bridge(mocks[id])
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 if(id==='next/server'||id==='next/dist/client/components/redirect-error')return next(id+'.js',context)
 return next(id,context)
}})
const {POST}=await import(source).finally(()=>hook.deregister())

test('original signed action dispatch preserves the exact confirmation outcome in four languages',async t=>{
 let executions=0
 let denied=false
 globalThis[slot]=form=>{
  assert.equal(form.get('blocked'),'true')
  executions++
  if(denied)throw new CrewConfirmationUnconfirmed()
  return undefined
 }
 t.after(()=>delete globalThis[slot])
 const makeRequest=locale=>{
  const args=new FormData(),body=new FormData()
  args.set('blocked','true')
  body.set('_id',key)
  body.set('_args',JSON.stringify(encode([args],body)))
  return new Request('https://crew.fixture.invalid/api/migration/actions',{method:'POST',body,headers:{'accept-language':locale}})
 }
 const confirmed=await POST(makeRequest('nl'))
 assert.equal(confirmed.status,200)
 const saved=await confirmed.json()
 assert.equal(decode(saved.value,new FormData()),undefined)
 assert.equal(saved.refresh,true)
 denied=true
 for(const [language,error] of Object.entries(crewConfirmationCopy)){
  const rejected=await POST(makeRequest(language))
  assert.equal(rejected.status,409)
  assert.equal(rejected.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await rejected.json(),{code:'crew_confirmation_unconfirmed',error})
 }
 assert.equal(executions,5)
})
