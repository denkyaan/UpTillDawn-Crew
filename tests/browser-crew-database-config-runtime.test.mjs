import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/supabase/crew-client.ts',import.meta.url).href
const slot=Symbol.for('upt.browser-crew-database.fixture')
const hook=registerHooks({resolve(id,context,next){
 if(id==='@supabase/ssr'&&context.parentURL===source)return {shortCircuit:true,
  url:'data:text/javascript,'+encodeURIComponent('export const createBrowserClient=(...args)=>globalThis[Symbol.for("upt.browser-crew-database.fixture")](...args)')}
 return next(id,context)
}})
const {createClient}=await import(source).finally(()=>hook.deregister())

test('Original app browser reads use only public configuration without forwarding server credentials',t=>{
 const config={NEXT_PUBLIC_SUPABASE_URL:'https://public.fixture.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'synthetic-public-browser-key',SUPABASE_SERVICE_ROLE_KEY:'never-forward-this-fixture'}
 const old=Object.fromEntries(Object.keys(config).map(key=>[key,process.env[key]]))
 Object.assign(process.env,config)
 const calls=[],client={auth:{}}
 globalThis[slot]=(...args)=>{calls.push(args);return client}
 t.after(()=>{
  delete globalThis[slot]
  for(const [key,value] of Object.entries(old))if(value===undefined)delete process.env[key];else process.env[key]=value
 })
 assert.equal(createClient(),client)
 process.env.SUPABASE_SERVICE_ROLE_KEY='different-server-fixture'
 assert.equal(createClient(),client)
 assert.deepEqual(calls,Array.from({length:2},()=>[config.NEXT_PUBLIC_SUPABASE_URL,config.NEXT_PUBLIC_SUPABASE_ANON_KEY]))
})
