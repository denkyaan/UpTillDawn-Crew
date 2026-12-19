import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,other]=[1,2,3,4].map(key)
const start='2026-12-19T20:00:00+01:00',end='2026-12-20T05:30:00+01:00'
const db=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:db.origin,SUPABASE_ANON_KEY:'sb_publishable_route_fixture',UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',
 UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',UPT_MIGRATION_ALLOW_WRITES:'true'}
const base64=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),exp=Math.floor(Date.now()/1000)+3600
const token=base64({alg:'HS256',typ:'JWT'})+'.'+base64({sub:actor,exp})+'.synthetic'
const user={id:actor,role:'authenticated',app_metadata:{},user_metadata:{}}
const cookie='sb-'+db.hostname.split('.')[0]+'-auth-token=base64-'+base64({access_token:token,refresh_token:'fixture-refresh',expires_at:exp,user})
const routes=[
 ['updateEvent','events',event,{event_id:event,name:'Fixture event',start_at:start,end_at:end,radius:'100'}],
 ['updateWorkplace','workplaces',workplace,{workplace_id:workplace,name:'Fixture workplace',default_shift_start:start,default_shift_end:end}],
]

for(const [action,table,target,fields] of routes){
 test('Main routed '+action+' asks the signed database to return only the changed record ID',async t=>{
  const originalFetch=globalThis.fetch
  t.after(()=>{globalThis.fetch=originalFetch})
  const unconfirmed=409
  for(const [label,receipt,status] of [['no matching row',[],unconfirmed],['other row',[{id:other}],unconfirmed],['exact row',[{id:target}],200]]){
   const patches=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init)
    const url=new URL(req.url)
    assert.equal(url.origin,db.origin,'Transport is intercepted; no network fallback')
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(url.pathname==='/rest/v1/rpc/upt_current_session_context')return Response.json([
     {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
    ])
    if(url.pathname==='/rest/v1/rpc/upt_is_admin')return Response.json(true)
    assert.equal(url.pathname,'/rest/v1/'+table)
    assert.equal(url.searchParams.get('id'),'eq.'+target)
    if(req.method==='GET'){
     assert.equal(table,'workplaces')
     assert.equal(url.searchParams.get('select'),'event_id')
     return Response.json({event_id:event})
    }
    assert.equal(req.method,'PATCH')
    if(table==='workplaces')assert.equal(url.searchParams.get('event_id'),'eq.'+event)
    patches.push({fields:url.searchParams.get('select'),prefer:req.headers.get('prefer'),row:await req.json()})
    return Response.json(receipt)
   }
   const fd=new FormData()
   for(const [k,v] of Object.entries(fields))fd.set(k,v)
   const id='lib/actions/uptilldawn.ts#'+action,body=new FormData()
   body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json()
   assert.equal(res.status,status,label+': '+JSON.stringify(result))
   assert.equal(result.refresh===true,status===200,label)
   if(status!==200)assert.equal(result.code,action==='updateEvent'?'event_configuration_unconfirmed':'platform_operation_unknown')
   assert.equal(patches.length,1,label+': single write without replay')
   assert.equal(patches[0].fields,'id')
   assert.match(patches[0].prefer,/return=representation/)
   assert.equal(patches[0].row.name,fields.name)
  }
 })
}
