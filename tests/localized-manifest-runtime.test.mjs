import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {cp,mkdir,mkdtemp,readFile,rm,symlink} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'

const exec=promisify(execFile)
const manifestUrl=new URL('../app/manifest.ts',import.meta.url).href
const localeUrl=new URL('../lib/server-locale.ts',import.meta.url).href
const slot=Symbol.for('upt.localized-manifest-runtime')
const ref='globalThis[Symbol.for("upt.localized-manifest-runtime")]'
const aliases={
 '@/lib/server-locale':localeUrl,
 '@/lib/locale-preferences':new URL('../lib/locale-preferences.ts',import.meta.url).href,
 './product-copy':new URL('../lib/product-copy.ts',import.meta.url).href,
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL!==manifestUrl&&context.parentURL!==localeUrl)return next(id,context)
 if(id==='next/headers')return {shortCircuit:true,url:'data:text/javascript,'+
  encodeURIComponent('export const cookies=async()=>'+ref+'.cookies;export const headers=async()=>'+ref+'.headers')}
 return next(aliases[id]??id,context)
}})
const {default:manifest}=await import(manifestUrl).finally(()=>hook.deregister())

const labels={
 nl:'UP TILL DAWN PERSONEELSBEHEER',
 fr:'UP TILL DAWN GESTION DU PERSONNEL',
 en:'UP TILL DAWN CREW MANAGEMENT',
 de:'UP TILL DAWN PERSONALVERWALTUNG',
}
function locale(header,cookie){
 globalThis[slot]={cookies:{get:key=>key==='uptilldawn-language'&&cookie?{value:cookie}:undefined},
  headers:new Headers(header?{'accept-language':header}:{})}
}

test('standalone PWA and original server emit the same install manifests in all four languages',async t=>{
 const root=await mkdtemp(join(tmpdir(),'upt-localized-install-'))
 t.after(async()=>{delete globalThis[slot];await rm(root,{force:true,recursive:true})})
 const script='modern/scripts/prepare-original-assets.mjs',copy='lib/product-copy.ts'
 await Promise.all(['modern/scripts','lib'].map(dir=>mkdir(join(root,dir),{recursive:true})))
 await Promise.all([
  cp(script,join(root,script)),cp(copy,join(root,copy)),
  symlink(resolve('public'),join(root,'public'),'dir'),
  symlink(resolve('node_modules'),join(root,'node_modules'),'dir'),
 ])
 await exec(process.execPath,[join(root,script)],{cwd:root,timeout:15_000})
 const read=async name=>JSON.parse(await readFile(join(root,'modern/public',name),'utf8'))
 const descriptions=new Set()
 for(const [language,label] of Object.entries(labels)){
  locale(language+'-BE;q=0.9, nl;q=0.5','en')
  const original=await manifest(),standalone=await read('manifest-'+language+'.webmanifest')
  assert.deepEqual(original,standalone)
  assert.equal(standalone.lang,language)
  assert.equal(standalone.name,label)
  assert.ok(standalone.description.length>0)
  descriptions.add(standalone.description)
  assert.equal(standalone.display,'standalone')
  assert.equal(standalone.start_url,'/')
  assert.equal(standalone.scope,'/')
  assert.deepEqual(standalone.icons,[{src:'/up-till-dawn-mark.webp',sizes:'216x216',type:'image/webp'}])
 }
 assert.equal(descriptions.size,4)
 locale('es-ES','fr')
 assert.deepEqual(await manifest(),await read('manifest-fr.webmanifest'))
 locale(null,null)
 assert.deepEqual(await manifest(),await read('manifest.webmanifest'))
})
