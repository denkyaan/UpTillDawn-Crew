import test from 'node:test'
import assert from 'node:assert/strict'
import {validateUploadSecurity} from '../lib/upload-security.ts'

const png=Uint8Array.of(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a)
function headerFixture(read){
 const file=new File([png],'fictional.png',{type:'image/png'})
 const head=file.slice.bind(file)
 let attempts=0
 file.slice=(from,to)=>{
  assert.deepEqual([from,to],[0,4096])
  const part=head(from,to)
  part.arrayBuffer=()=>{attempts++;return read(part)}
  return part
 }
 return {file,attempts:()=>attempts}
}

test('shared upload validation returns when a local preview cannot read the header',async t=>{
 const response=Promise.withResolvers()
 const {file,attempts}=headerFixture(()=>response.promise)
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  let result
  const pending=validateUploadSecurity(file).catch(error=>{result=error;return error})
  await new Promise(setImmediate)
  assert.equal(attempts(),1)
  t.mock.timers.tick(4000)
  await new Promise(setImmediate)
  assert.match(result?.message??'',/kon niet worden gelezen/)
  response.resolve(png.buffer)
  assert.equal(await pending,result)
  assert.equal(attempts(),1)
 }finally{response.resolve(png.buffer);t.mock.timers.reset()}
})

test('normal file reading and invalid contents keep distinct behavior',async()=>{
 const good=await validateUploadSecurity(new File([png],'fictional.png',{type:'image/png'}))
 assert.deepEqual(good,{mime:'image/png',extension:'png',kind:'image',size:png.length})
 await assert.rejects(validateUploadSecurity(new File(['fixture text'],'fictional.png',{type:'image/png'})),/inhoud/)
 const {file,attempts}=headerFixture(()=>Promise.reject(new Error('private device path')))
 await assert.rejects(validateUploadSecurity(file),{message:'Het bestand kon niet worden gelezen. Selecteer het opnieuw.'})
 assert.equal(attempts(),1)
})
