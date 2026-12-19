import test from 'node:test'
import assert from 'node:assert/strict'
import {PostgrestClient} from '@supabase/postgrest-js'
import {encode} from '../../lib/migration/wire.ts'
import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const action='app/(app)/portals/administration/modules/artists/new/page.tsx#createBooking'
const event='1c234567-1234-4321-8123-123456789abc'
const agency='2c234567-1234-4321-8123-123456789abc'
const booking='3c234567-1234-4321-8123-123456789abc'
const user='4c234567-1234-4321-8123-123456789abc'
const base='/portals/administration/modules/artists'

for(const scenario of ['supplier','both','blank','customer','missing','read failure','wrong identity','invalid ID','event unavailable','save failed','wrong receipt','missing receipt']){
 test('Main contract creation: '+scenario,async()=>{
  const calls=[]
  let submittedId
  const withoutAgency=['blank','save failed','wrong receipt','missing receipt'].includes(scenario)
  const dbRest=new PostgrestClient('http://127.0.0.1:18499/rest/v1',{retry:false,fetch:async(url,request)=>{
   const uri=new URL(url)
   const table=uri.pathname.split('/').at(-1)
   calls.push([table,request.method,uri.searchParams.get('id'),uri.searchParams.get('select')])
   if(table==='events')return Response.json(scenario==='event unavailable'?[]:[{id:event}])
   if(table==='admin_counterparties'){
    if(scenario==='read failure')return Response.json({message:'fixture unavailable'},{status:503})
    if(scenario==='missing')return Response.json([])
    return Response.json([{id:scenario==='wrong identity'?booking:agency,kind:scenario}])
   }
   assert.equal(table,'admin_artist_bookings')
   assert.equal(request.method,'POST')
   const payload=JSON.parse(request.body)
   submittedId=payload.id
   assert.match(submittedId,/^[a-f0-9-]{36}$/)
   assert.deepEqual(payload,{id:submittedId,artist_name:'Fixture DJ',event_id:event,
    agency_contact_id:withoutAgency?null:agency,
    rider_notes:null,internal_notes:null,fee_amount:125.5,performance_at:'2026-12-11T21:30:00.000Z',
    status:'enquiry',currency:'EUR'})
   return scenario==='save failed'?Response.json({message:'fixture save error'},{status:503}):
    Response.json(scenario==='missing receipt'?[]:[{id:scenario==='wrong receipt'?booking:submittedId}])
  }})
  const db={
   auth:{getUser:async()=>({data:{user:{id:user}},error:null})},
   rpc:async name=>{
    if(name==='upt_current_session_context')return {data:[{
     id:user,role:'staff',approved:true,account_blocked:false,is_owner:false,effective_role:'staff',
    }],error:null}
    assert.equal(name,'upt_my_portal_assignments')
    return {data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
   },
   from:dbRest.from.bind(dbRest),
  }
  const fields={artist_name:'Fixture DJ',event_id:event,contract_context:'1',
   agency_contact_id:withoutAgency?'':scenario==='invalid ID'?'-'.repeat(36):['supplier','both'].includes(scenario)?agency.toUpperCase():agency,
   performance_at:'2026-12-11T22:30:00+01:00',fee_amount:'125.50'}
  const form=new FormData()
  for(const [key,value] of Object.entries(fields))form.set(key,value)
  const body=new FormData()
  body.set('_id',action)
  body.set('_args',JSON.stringify(encode([form],body)))
  const req=new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body})
  const result=await finalAdminDetailsResponse(req,db,action)
  const success=['supplier','both','blank'].includes(scenario)
  const unknown=['save failed','wrong receipt','missing receipt'].includes(scenario)
  assert.equal(result.status,success?200:unknown?409:422)
  if(success)assert.deepEqual(await result.json(),{redirect:base+'/'+submittedId+'/agreement'})
  if(unknown)assert.equal((await result.json()).code,'platform_operation_unknown')
  assert.deepEqual(calls,[
   ...(scenario==='invalid ID'?[]:[['events','GET','eq.'+event,'id']]),
   ...(withoutAgency||['invalid ID','event unavailable'].includes(scenario)?[]:[['admin_counterparties','GET','eq.'+agency,'id,kind']]),
   ...(success||unknown?[['admin_artist_bookings','POST',null,'id']]:[]),
  ])
 })
}
