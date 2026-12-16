import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmResponsibleAssignment,responsibleAssignmentFailure,ResponsibleAssignmentFailure} from '../lib/crew/responsible-assignment-result.ts'

test('responsibility commands run once and distinguish a lost response from an explicit SQL rejection',async()=>{
 for(const [write,kind] of [
  [async()=>({data:null,error:null}),null],
  [async()=>({error:{code:'P0001',message:'Deze persoon is al verantwoordelijk op een andere werkplek'}}),'conflict'],
  [async()=>({error:{code:'42501',message:'private fixture'}}),'rejected'],
  [async()=>({error:{code:'FETCH_ERROR'}}),'unknown'],
  [async()=>({data:{unexpected:true},error:null}),'unknown'],
  [()=>new Promise(()=>{}),'unknown'],
 ]){
  let requests=0
  const result=confirmResponsibleAssignment(()=>{requests++;return write()},8)
  if(kind)await assert.rejects(result,e=>e instanceof ResponsibleAssignmentFailure&&e.kind===kind)
  else await result
  assert.equal(requests,1)
 }
})
test('responsibility failure displays the app language first and does not cache or expose database details',async()=>{
 const expected={nl:'Controleer Werkplekken',fr:'Vérifiez les postes',en:'Check Workplaces',de:'Prüfe die Arbeitsplätze'}
 for(const [locale,phrase] of Object.entries(expected)){
  const request=new Request('https://fixture.invalid',{headers:{cookie:'uptilldawn-language='+locale,'accept-language':'it'}})
  const response=responsibleAssignmentFailure(request,new ResponsibleAssignmentFailure('unknown'))
  assert.equal(response.status,409)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  const body=await response.json()
  assert.equal(body.code,'responsible_assignment_unknown')
  assert.ok(body.error.includes(phrase))
 }
})
