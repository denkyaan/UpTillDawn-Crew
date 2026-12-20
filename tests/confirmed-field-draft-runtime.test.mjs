import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const runtimeKey=Symbol.for('upt.confirmedFieldDraft.runtimeTest')
const reactStub='export const useState=initial=>globalThis[Symbol.for("upt.confirmedFieldDraft.runtimeTest")](initial)'
const hook=registerHooks({resolve(id,context,next){
 if(id==='react'&&context.parentURL?.endsWith('/use-confirmed-field-draft.ts'))
  return {url:'data:text/javascript,'+encodeURIComponent(reactStub),shortCircuit:true}
 return next(id,context)
}})
const {useConfirmedFieldDraft}=await import('../components/crew/use-confirmed-field-draft.ts').finally(()=>hook.deregister())

// One hook call per simulated render; the smaller state adapter schedules rerenders.
function DraftFieldProbe({saved}){return useConfirmedFieldDraft(saved)}

function mount(t){
 let state,changed
 globalThis[runtimeKey]=initial=>{
  state??=initial
  return [state,next=>{state=next;changed=true}]
 }
 t.after(()=>delete globalThis[runtimeKey])
 return saved=>{
  for(let renders=0;renders<3;renders++){
   changed=false
   const field=DraftFieldProbe({saved})
   if(!changed)return field
  }
  assert.fail('new confirmed data must settle without an update loop')
 }
}

test('untouched and explicitly restored fields follow confirmed changes',t=>{
 const render=mount(t)
 assert.equal(render('2').value,'2')
 assert.equal(render('4').value,'4')
 render('4').setValue('9')
 assert.equal(render('4').value,'9')
 render('4').setValue('4')
 assert.equal(render('7').value,'7')
})

test('in-progress guest edits survive refresh and yield only after confirmed normalized acknowledgement',t=>{
 const render=mount(t)
 render('Alice').setValue('  Lola  ')
 assert.equal(render('Alice').value,'  Lola  ')
 assert.equal(render('Célia').value,'  Lola  ')
 assert.equal(render('Lola').value,'Lola')
 assert.equal(render('Jules').value,'Jules')
})

test('explicitly clearing existing input is a draft, not an instruction to restore the prior value',t=>{
 const render=mount(t)
 render('4').setValue('')
 assert.equal(render('4').value,'')
 assert.equal(render('6').value,'')
 assert.equal(render('').value,'')
 assert.equal(render('8').value,'8')
})
