import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const source=new URL('../lib/venue/register-photo.ts',import.meta.url)
const hooks=registerHooks({resolve(specifier,context,next){
 if(context.parentURL===source.href&&['./register-catalog','../request-deadline'].includes(specifier))
  return {url:new URL(specifier+'.ts',source).href,shortCircuit:true}
 return next(specifier,context)
}})
let registerPhotoPreview,registerPhotoJpeg
try{({registerPhotoPreview,registerPhotoJpeg}=await import(source.href))}finally{hooks.deregister()}
const jpeg=(size)=>'data:image/jpeg;base64,'+Buffer.alloc(size,7).toString('base64')
const file=new File([new Uint8Array([0xff,0xd8,0xff])],'fixture.jpg',{type:'image/jpeg'})
function options(t,{width=720,height=360,decodeError=null,hangDecode=false,hasCanvas=true,encode=()=>jpeg(6)}={}){
 const widths=[],urls=[],oldImage=Object.getOwnPropertyDescriptor(globalThis,'Image'),oldDoc=Object.getOwnPropertyDescriptor(globalThis,'document')
 const restore=(key,descriptor)=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key]
 t.after(()=>{restore('Image',oldImage);restore('document',oldDoc)})
 Object.defineProperty(globalThis,'Image',{configurable:true,value:class {
  naturalWidth=width;naturalHeight=height
  async decode(){if(decodeError)throw decodeError;if(hangDecode)return new Promise(()=>{})}
 }})
 Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement(tag){
  assert.equal(tag,'canvas')
  return {
   getContext(kind){
    assert.equal(kind,'2d')
    return hasCanvas?{drawImage:(image,x,y,w,h)=>{
     assert.equal(image.src,'blob:synthetic-'+urls.length)
     assert.equal(x,0);assert.equal(y,0);assert.equal(w,this.width);assert.equal(h,this.height)
    }}:null
   },
   toDataURL(format,quality){widths.push([this.width,this.height,format,quality]);return encode(format,this.width)}
  }
 }}})
 const create=t.mock.method(URL,'createObjectURL',blob=>{
  assert.equal(blob,file)
  const id='blob:synthetic-'+(urls.length+1);urls.push(id);return id
 })
 const revoke=t.mock.method(URL,'revokeObjectURL',id=>assert.ok(urls.includes(id)))
 return {widths,urls,create,revoke}
}
test('register preview scales down a local image, uses canvas and releases its temporary URL',async t=>{
 const f=options(t,{encode:()=> 'data:image/webp;base64,YnJvd3Nlci1wcmV2aWV3'})
 assert.equal(await registerPhotoPreview(file),'data:image/webp;base64,YnJvd3Nlci1wcmV2aWV3')
 assert.deepEqual(f.widths,[[360,180,'image/webp',0.8]])
 assert.deepEqual(f.revoke.mock.calls.map(call=>call.arguments[0]),f.urls)
})
test('register photo rejects unsupported input before creating any temporary URL',async t=>{
 const f=options(t)
 for(const image of [new File(['fixture'],'file.txt',{type:'text/plain'}),new File([],'empty.jpg',{type:'image/jpeg'})]){
  await assert.rejects(registerPhotoPreview(image),{message:'Unsupported register photo'})
 }
 assert.equal(f.create.mock.callCount(),0)
})
for(const [label,fixture,error] of [
 ['undecodable image',{decodeError:Error('decode failed')},'decode failed'],
 ['empty dimension',{width:0},'Photo dimensions'],
 ['too many pixels',{width:6000,height:5000},'Photo dimensions'],
 ['preview surface not available',{hasCanvas:false},'Photo preview unavailable'],
]){
 test('register preview releases its URL after '+label,async t=>{
  const f=options(t,fixture)
  await assert.rejects(registerPhotoPreview(file),{message:error})
  assert.equal(f.create.mock.callCount(),1)
  assert.equal(f.revoke.mock.callCount(),1)
  assert.equal(f.widths.length,0)
 })
}
test('register JPEG uses the first compliant recode and does not forward the input file',async t=>{
 const oversized=jpeg(65537),acceptable=jpeg(65536)
 const f=options(t,{encode:(format,w)=>{
  assert.equal(format,'image/jpeg')
  return w>256?oversized:acceptable
 }})
 const recoded=await registerPhotoJpeg(file)
 assert.equal(recoded,acceptable.split(',')[1])
 assert.deepEqual(f.widths,[[360,180,'image/jpeg',0.8],[256,128,'image/jpeg',0.8]])
 assert.deepEqual(f.revoke.mock.calls.map(call=>call.arguments[0]),f.urls)
})
test('register JPEG errors if the browser cannot emit a bounded JPEG at any supported size',async t=>{
 const f=options(t,{encode:(_,w)=>w===360?'data:image/png;base64,AAAA':jpeg(65537)})
 await assert.rejects(registerPhotoJpeg(file),{message:'Register photo is too large'})
 assert.deepEqual(f.widths.map(args=>args[0]),[360,256,180])
 assert.deepEqual(f.revoke.mock.calls.map(call=>call.arguments[0]),f.urls)
})

test('stalled image decode has a deadline and frees its temporary URL',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const f=options(t,{hangDecode:true})
 let outcome
 void registerPhotoPreview(file).then(
  ()=>{outcome='unexpected success'},
  error=>{outcome=error.name},
 )
 await Promise.resolve()
 t.mock.timers.tick(5000)
 // Let the promise jobs (not another timer) deliver the result.
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(outcome,'TimeoutError')
 assert.deepEqual(f.revoke.mock.calls.map(call=>call.arguments[0]),f.urls)
 assert.equal(f.widths.length,0)
})

test('selecting a replacement aborts the older decode and releases its temporary URL',async t=>{
 const f=options(t,{hangDecode:true})
 const controller=new AbortController()
 const preview=registerPhotoPreview(file,undefined,undefined,controller.signal)
 await Promise.resolve()
 controller.abort()
 await assert.rejects(preview,{name:'AbortError'})
 assert.deepEqual(f.revoke.mock.calls.map(call=>call.arguments[0]),f.urls)
 assert.equal(f.widths.length,0)
})
