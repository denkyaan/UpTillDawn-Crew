import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const id='68331623-7af2-47a3-b7cd-ea8af2ff0631',db=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:db.origin,SUPABASE_ANON_KEY:'sb_publishable_briefing_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'true',UPT_ENABLE_EXTERNAL_BRIEFING_AI:'false'}
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256'})+'.'+encode({sub:id,exp})+'.synthetic'
const signed='sb-'+db.hostname.split('.')[0]+'-auth-token=base64-'+encode({
 access_token:token,refresh_token:'fixture-refresh',expires_at:exp,
 user:{id,app_metadata:{},user_metadata:{}},
})
function fixture(t,sequence){
 const calls=[]
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,db.origin,'no files forwarded to any provider')
  assert.equal(req.method,'POST')
  assert.equal(url.pathname,'/rest/v1/rpc/upt_current_session_context')
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const value=sequence[calls.length]
  calls.push(value)
  if(value==='unavailable')return Response.json({code:'PGRST000',message:'Synthetic outage'},{status:503})
  if(value==='logged_out')return Response.json([])
  if(value==='admin'||value==='staff')return Response.json([{id,role:value,effective_role:value,approved:true,account_blocked:false,is_owner:false}])
  throw Error('Unexpected extra RPC read')
 })
 return calls
}
const submit=(route)=>{
 const body=new FormData()
 body.set('file',new File(['Fixture soundcheck'], 'briefing.txt',{type:'text/plain'}))
 return app.request(new Request(MAIN_ORIGIN+route,{method:'POST',headers:{Cookie:signed,Origin:MAIN_ORIGIN},body}),{},env)
}
for(const route of ['/api/briefing-analyze','/api/briefing-extract-media']){
 for(const [seq,status,error] of [
  [['unavailable'],503,'Toegang kon niet worden gecontroleerd.'],
  [['logged_out'],401,'Niet ingelogd.'],
  [['admin','unavailable'],503,'Toegang kon niet worden gecontroleerd.'],
  [['staff','staff'],403,'Geen toegang.'],
 ]){
  test(route+' preserves the exact access state '+seq.join('/'),async t=>{
   const calls=fixture(t,seq),r=await submit(route)
   assert.equal(r.status,status)
   assert.equal(r.headers.get('location'),null)
   assert.deepEqual(await r.json(),{error})
   assert.deepEqual(calls,seq)
  })
 }
 test(route+' handles an allowed synthetic text briefing without external analysis',async t=>{
  const calls=fixture(t,['admin','admin']),r=await submit(route)
  if(route.endsWith('analyze')){
   assert.equal(r.status,503)
   assert.deepEqual(await r.json(),{error:'Externe AI-analyse staat uit. Gebruik de lokale briefingimport.'})
  }else{
   assert.equal(r.status,200)
   assert.deepEqual(await r.json(),{images:[]})
  }
  assert.deepEqual(calls,['admin','admin'])
 })
}

test('Main briefing preview ignores an empty Office image placeholder without hiding the next confirmed picture',async t=>{
 const route='/api/briefing-extract-media'
 const fixtures=new URL('./fixtures/',import.meta.url)
 const workbook=await readFile(new URL('briefing-empty-image-placeholder.xlsx',fixtures))
 const corrected=await readFile(new URL('briefing-with-pixel.xlsx',fixtures))
 const calls=fixture(t,Array(16).fill('admin'))
 const image={name:'image1.png',mimeType:'image/png',
  base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9lzzkAAAAASUVORK5CYII='}
 for(const locale of ['nl','fr','en','de']){
  for(const bytes of [workbook,corrected]){
   const body=new FormData()
   body.set('file',new File([bytes],'briefing.xlsx',{
    type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
   }))
   const response=await app.request(new Request(MAIN_ORIGIN+route,{method:'POST',
    headers:{Cookie:signed+'; uptilldawn-language='+locale,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body}),{},env)
   assert.equal(response.status,200,locale)
   assert.deepEqual(await response.json(),{images:[image]},locale)
  }
 }
 assert.deepEqual(calls,Array(16).fill('admin'))
})

test('Worker extracts the same Office image types and applies the five-picture preview limit',async t=>{
 const route='/api/briefing-extract-media'
 const fixtures=new URL('./fixtures/',import.meta.url)
 const variants=[
  ['briefing-six-images.docx','wordprocessingml.document',[
   ['image1.jpg','image/jpeg',632],['image2.png','image/png',79],['image3.jpg','image/jpeg',632],
   ['image4.png','image/png',79],['image5.jpg','image/jpeg',633],
  ]],
  ['briefing-one-slide.pptx','presentationml.presentation',[['image1.jpg','image/jpeg',632]]],
  ['briefing-ordinary-photo.xlsx','spreadsheetml.sheet',[['sc_ne.png','image/png',68]]],
  ['briefing-ordinary-logo.xlsx','spreadsheetml.sheet',[]],
 ]
 const calls=fixture(t,Array(variants.length*2).fill('admin'))
 for(const [name,type,expected] of variants){
  const form=new FormData()
  form.set('file',new File([await readFile(new URL(name,fixtures))],name,{
   type:'application/vnd.openxmlformats-officedocument.'+type,
  }))
  const response=await app.request(new Request(MAIN_ORIGIN+route,{method:'POST',
   headers:{Cookie:signed,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body:form}),{},env)
  assert.equal(response.status,200,name)
  const {images}=await response.json()
  assert.deepEqual(images.map(image=>{
   const imageBytes=Buffer.from(image.base64,'base64')
   assert.equal(imageBytes.subarray(0,image.mimeType==='image/jpeg'?3:8).toString('hex'),
    image.mimeType==='image/jpeg'?'ffd8ff':'89504e470d0a1a0a',name)
   return [image.name,image.mimeType,imageBytes.length]
  }),expected,name)
 }
 assert.deepEqual(calls,Array(variants.length*2).fill('admin'))
})
