import assert from 'node:assert/strict'
import test from 'node:test'
import {readGodSourceFile} from '../lib/god-source-file.ts'
const sha='a'.repeat(40),path='lib/fixture.ts',max=500000
const row=(content='')=>({path,sha,encoding:'base64',content:Buffer.from(content).toString('base64'),size:Buffer.byteLength(content)})
test('GitHub file reads preserve empty text, BOM, multi-byte letters and line endings',()=>{
 for(const text of ['', '\uFEFFconst résumé = "ä 🌙"\r\n', 'const foo=1\n']){
  const f=row(text)
  f.content=f.content.match(/.{1,8}/g)?.join('\r\n')??''
  assert.deepEqual(readGodSourceFile(f,path,max),{status:'confirmed',path,sha,content:text})
 }
})
test('malformed, incomplete and wrong-path source responses are never editable as blank files',()=>{
 const valid=row('x')
 for(const bad of [null,[],{}, {...valid,path:'lib/other.ts'}, {...valid,sha:'bad'},
  {...valid,size:-1},{...valid,size:1.5},{...valid,size:'1'},{...valid,size:2},
  {...valid,content:''},{...valid,content:'eA=A'},{...valid,content:'eB=='},
  {...valid,content:'/w=='},{...valid,content:'A'.repeat(700000)}]){
   assert.deepEqual(readGodSourceFile(bad,path,max),{status:'unconfirmed'})
 }
 assert.deepEqual(readGodSourceFile(row('\0'),path,max),{status:'unsupported'})
 assert.deepEqual(readGodSourceFile({...valid,size:max+1},path,max),{status:'unsupported'})
 assert.deepEqual(readGodSourceFile({...valid,encoding:'none'},path,max),{status:'unsupported'})
})
