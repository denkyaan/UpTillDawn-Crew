import test from 'node:test'
import assert from 'node:assert/strict'
import {PostgrestClient} from '@supabase/postgrest-js'
import {encode} from '../../lib/migration/wire.ts'
import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const id='40000000-0000-4000-8000-000000000001'
const owner='40000000-0000-4000-8000-000000000002'
const action='app/(app)/portals/administration/modules/artists/[id]/page.tsx#updateBooking'
function post(){
 const fd=new FormData()
 for(const [key,value] of Object.entries({id,status:'negotiating',rider_notes:'Expected rider'}))fd.set(key,value)
 const body=new FormData()
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([fd],body)))
 return new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body})
}
function fixture(readShape){
 const methods=[]
 const rest=new PostgrestClient('http://127.0.0.1:18499/rest/v1',{fetch:async(url,request)=>{
  assert.equal(new URL(url).pathname,'/rest/v1/admin_artist_bookings')
  const search=new URL(url).searchParams
  assert.equal(search.get('id'),'eq.'+id)
  methods.push(request.method)
  const row={id,status:'enquiry',internal_notes:null,agency_contact_id:null,performance_at:null,fee_amount:120}
  if(request.method==='GET'){
   const body=readShape==='array'?[row]:readShape==='empty'?[]:readShape==='multiple'?[row,row]:readShape==='wrong'?{...row,id:owner}:row
   return Response.json(body)
  }
  assert.equal(request.method,'PATCH')
  assert.equal(search.get('status'),'eq.enquiry')
  assert.equal(search.get('internal_notes'),'is.null')
  const patch=JSON.parse(request.body)
  assert.equal(patch.status,'negotiating')
  assert.equal(patch.rider_notes,'Expected rider')
  assert.equal(patch.internal_notes,null)
  return Response.json({id})
 }})
 const db={
  auth:{getUser:async()=>({data:{user:{id:owner}},error:null})},
  rpc:async(name)=>{
   if(name==='upt_current_session_context')return {data:[{
    id:owner,role:'staff',approved:true,account_blocked:false,is_owner:false,effective_role:'staff'
   }],error:null}
   assert.equal(name,'upt_my_portal_assignments')
   return {data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
  },
  from:rest.from.bind(rest)
 }
 return {db,methods}
}
for(const shape of ['object','array','empty','multiple','wrong']){
 test('booking update keeps exact signed row guards with '+shape+' read response',async()=>{
  const {db,methods}=fixture(shape)
  const response=await finalAdminDetailsResponse(post(),db,action)
  const valid=['object','array'].includes(shape)
  assert.equal(response.status,valid?200:422)
  assert.deepEqual(methods,valid?['GET','PATCH']:['GET'])
  if(valid)assert.deepEqual(await response.json(),{redirect:'/portals/administration/modules/artists'})
 })
}
