import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalFinanceResponse} from '../src/api/native-final-finance-actions.ts'
import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const id='bbb16c71-1399-436e-a5ea-a2f3eacc965d'
const finance='app/(app)/portals/administration/finance/page.tsx#updateDraftNotes'
const billing='components/administration/billing-profile.tsx#save'
const metadata='components/administration/peppol-document-fields.tsx#saveReferences'
function request(action,fields){
 const form=new FormData()
 for(const [key,value] of Object.entries(fields))form.set(key,value)
 const body=new FormData()
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([form],body)))
 return new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body})
}
for(const mode of ['admin','office','office-forged','staff-mode','blocked'])for(const action of [finance,billing,metadata]){
 test('Finance action stays within signed workspace: '+mode+' '+action.split('#')[1],async()=>{
  const realAdmin=['admin','staff-mode','blocked'].includes(mode),role=realAdmin?'admin':'staff'
  const actor={id,role,effective_role:mode==='admin'||mode==='blocked'?'admin':'staff',approved:true,account_blocked:mode==='blocked',is_owner:false}
  const touched=[]
  const db={
   auth:{getUser:async()=>({data:{user:{id}},error:null})},
   rpc:async name=>({data:name==='upt_current_session_context'?[actor]:name==='upt_is_admin'?realAdmin:
    [{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}),
   from(table){
    touched.push(table)
    const q={eq:()=>q,update:()=>q,insert:()=>q,select:()=>q,
     maybeSingle:async()=>({data:table==='admin_billing_profile'?{updated_at:'latest'}:{id,status:'void'},error:null}),
     then:(ok,bad)=>Promise.resolve({data:[{id}],error:null}).then(ok,bad)}
    return q
   }
  }
  const fields={document_id:id,notes:'Fixture updated',version:'older',buyer_reference:'fixture'}
  if(mode!=='office')fields.admin_finance_workspace='admin'
  const res=await (action===finance?finalFinanceResponse:finalAdminDetailsResponse)(request(action,fields),db,action)
  const allowed=mode==='admin'||mode==='office'
  assert.equal(res.status,allowed?200:422)
  if(!allowed){assert.deepEqual(touched,[]);return}
  assert.deepEqual(touched,[action===billing?'admin_billing_profile':'admin_financial_documents'])
  const base=(mode==='admin'?'/admin/management/finance':'/portals/administration/finance')
  const target=action===billing?(mode==='admin'?base+'/billing':'/portals/administration/modules/settings')+'?billing=error':base+(action===metadata?'?error=1':'')
  assert.deepEqual(await res.json(),{redirect:target})
 })
}
