import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {jsx,jsxs,Fragment} from 'react/jsx-runtime'
import {renderToStaticMarkup} from 'react-dom/server'
import {withRequestDeadline} from '../lib/request-deadline.ts'
import {qrSignedSession} from '../lib/qr-entry-read.ts'

const source=readFileSync('app/maker-mode/page.tsx','utf8')
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText
const gateCopy={
 nl:['Makerrechten konden niet worden gecontroleerd.','Opnieuw controleren'],
 fr:['Impossible de vérifier les droits de créateur.','Vérifier à nouveau'],
 en:['Could not verify maker access.','Check again'],
 de:['Die Maker-Berechtigung konnte nicht geprüft werden.','Erneut prüfen'],
}
const signed={data:{user:{id:'qa-maker'}},error:null}
const pending=()=>new Promise(()=>{})
function fixture({locale='nl',portal='administration',session=()=>signed,owner=()=>({data:true,error:null}),deadline=6500}={}){
 const read={user:0,owner:0,observedAbort:false}
 const exports={}
 const modules={
  'react/jsx-runtime':{jsx,jsxs,Fragment},
  'next/navigation':{redirect:dest=>{throw Error('REDIRECT:'+dest)}},
  '@/lib/server-locale':{requestUiLocale:async()=>locale},
  '@/lib/ui-translation-runtime':{translateRuntimeUi:value=>value},
  '@/lib/request-deadline':{withRequestDeadline:(ms,fn)=>{assert.equal(ms,6500);return withRequestDeadline(deadline,fn)}},
  '@/lib/qr-entry-read':{qrSignedSession},
  '@/lib/actions/god-mode':{enterGodModeFromMakerSession:async()=>assert.fail('read only')},
  '@/lib/actions/auth':{enterNormalAppFromMakerSession:async()=>assert.fail('read only')},
  '@/lib/supabase/crew-server':{createClient:async()=>({
   auth:{getUser:async()=>{read.user++;return session()}},
   rpc:name=>{
    assert.equal(name,'upt_current_is_owner')
    read.owner++
    return {retry(enabled){
     assert.equal(enabled,false)
     return {abortSignal(signal){assert.ok(signal instanceof AbortSignal);signal.addEventListener('abort',()=>{read.observedAbort=true},{once:true});return owner()}}
    }}
   },
  })},
 }
 runInNewContext(compiled,{exports,require:key=>modules[key]||{}})
 return {read,render:async()=>renderToStaticMarkup(await exports.default({searchParams:Promise.resolve({portal})}))}
}

test('Maker chooser keeps all locales on the same route when ownership is unavailable',async()=>{
 for(const [locale,copy] of Object.entries(gateCopy)){
  for(const owner of [()=>({data:null,error:{code:'57014'}}),()=>({data:true,error:{code:'unexpected'}}),()=>({data:[true],error:null}),()=>({data:null,error:null})]){
   const f=fixture({locale,owner})
   const html=await f.render()
   assert.ok(html.includes('role="alert"'))
   for(const phrase of copy)assert.ok(html.includes(phrase))
   assert.ok(html.includes('href="/maker-mode?portal=administration"'))
   assert.doesNotMatch(html,/<form|<button|God Mode/)
   assert.deepEqual(f.read,{user:1,owner:1,observedAbort:false})
  }
 }
})

test('verified denial and missing login are distinct from an unavailable permission check',async()=>{
 const denied=fixture({owner:()=>({data:false,error:null})})
 await assert.rejects(denied.render,/REDIRECT:\/unauthorized/)
 assert.equal(denied.read.owner,1)
 for(const error of [null,{name:'AuthSessionMissingError'}]){
  const missing=fixture({session:()=>({data:{user:null},error})})
  await assert.rejects(missing.render,/REDIRECT:\/login\/admin/)
  assert.equal(missing.read.owner,0)
 }
 const errored=fixture({session:()=>({data:{user:null},error:{name:'AuthRetryableFetchError'}}),portal:'//fixture.invalid'})
 assert.match(await errored.render(),/href="\/maker-mode\?portal=admin"/)
 assert.equal(errored.read.owner,0)
 const authorized=fixture()
 const html=await authorized.render()
 assert.match(html,/value="administration"/)
 assert.match(html,/God Mode/)
 assert.match(html,/Normale app/)
 assert.equal(authorized.read.owner,1)
})

test('a stalled session or owner probe never exposes Maker actions or repeats reads',async()=>{
 const own=fixture({owner:pending,deadline:30})
 assert.doesNotMatch(await own.render(),/<form|God Mode/)
 assert.deepEqual(own.read,{user:1,owner:1,observedAbort:true})
 const session=fixture({session:pending,deadline:30})
 assert.doesNotMatch(await session.render(),/<form|God Mode/)
 assert.deepEqual(session.read,{user:1,owner:0,observedAbort:false})
})
