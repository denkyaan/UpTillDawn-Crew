import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {roleMenuTarget,visibleRoleMenuReady} from '../modern/tests/browser-qa-menu-readiness.mjs'
test('role tabs wait for true desktop pressed state or exact toggled mobile expansion',()=>{
 assert.deepEqual(roleMenuTarget({key:'management',pressed:'false'}),{key:'management',attribute:'aria-pressed',value:'true'})
 assert.deepEqual(roleMenuTarget({key:'operations',expanded:'false'}),{key:'operations',attribute:'aria-expanded',value:'true'})
 assert.deepEqual(roleMenuTarget({key:'operations',expanded:'true'}),{key:'operations',attribute:'aria-expanded',value:'false'})
 assert.equal(roleMenuTarget({key:'home',pressed:'true'}),null)
 assert.equal(roleMenuTarget({key:'operations'}),null)
})
test('opening a mobile category requires the exact visible button and its controlled panel',()=>{
 const was={document:globalThis.document,style:globalThis.getComputedStyle}
 const make=(key,isVisible,attributes={})=>({...attributes,dataset:{roleCategory:key},getBoundingClientRect:()=>({width:isVisible?20:0,height:isVisible?20:0}),
  getAttribute:k=>attributes[k]??null,setAttribute:(k,value)=>{attributes[k]=value}})
 const hidden=make('operations',false,{'aria-expanded':'true','aria-controls':'hidden-panel'})
 const shown=make('operations',true,{'aria-expanded':'false','aria-controls':'active-panel'})
 let panel=make('none',false)
 globalThis.document={querySelectorAll:()=>[hidden,shown],getElementById:id=>id==='active-panel'?panel:null}
 globalThis.getComputedStyle=()=>({display:'block',visibility:'visible'})
 try{
  const args=roleMenuTarget({key:'operations',expanded:'false'})
  assert.equal(visibleRoleMenuReady(args),false)
  shown.setAttribute('aria-expanded','true')
  assert.equal(visibleRoleMenuReady(args),false)
  panel=make('none',true)
  assert.equal(visibleRoleMenuReady(args),true)
 }finally{
  globalThis.document=was.document
  globalThis.getComputedStyle=was.style
 }
})
test('live QA still compares all the selected menus and retains the AI refresh test',()=>{
 const script=readFileSync('modern/tests/browser-auth-qa.mjs','utf8')
 assert.match(script,/Math\.min\(await buttons\.count\(\),6\)/)
 assert.match(script,/waitForFunction\(visibleRoleMenuReady,mainTarget/)
 assert.match(script,/waitForFunction\(visibleRoleMenuReady,candidateTarget/)
 assert.match(script,/await compare\(a,b,label\+'-menu-'\+i\);menuComparisons\+\+/)
 assert.match(script,/ORIGINAL_CLIENT_STATE_LOST_ON_REFRESH/)
})
