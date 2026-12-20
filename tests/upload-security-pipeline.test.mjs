import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const security=readFileSync('lib/upload-security.ts','utf8')
const queue=readFileSync('lib/crew-queue.ts','utf8')
const actions=readFileSync('lib/actions/uptilldawn.ts','utf8')
const guestlist=readFileSync('app/api/guestlist/import/route.ts','utf8')

test('central upload security validates real file signatures and executable names',()=>{
 assert.match(security,/signatureMatches/)
 assert.match(security,/executableExtensions/)
 assert.match(security,/doubleExtension/)
 assert.match(security,/file\.slice\(0,4096\)\.arrayBuffer/)
 assert.match(security,/UPLOAD_LIMITS/)
})

test('realtime chat and incident uploads use fast validation before storage',()=>{
 assert.match(queue,/await validateUploadSecurity\(file/)
 assert.match(queue,/allowDocuments:false/)
 const validation=queue.indexOf('await validateUploadSecurity(file')
 const enqueue=queue.indexOf('await writeUpload(upload)')
 assert.ok(validation>=0&&enqueue>validation)
})

test('managed documents and work media share central validation',()=>{
 assert.match(actions,/await validateUploadSecurity\(file\)/)
 assert.match(actions,/await validateUploadSecurity\(fileValue\)/)
 assert.match(actions,/safeUploadName\(fileValue\.name\)/)
})

test('guestlist validates supported binary uploads before parsing',()=>{
 assert.match(guestlist,/validateUploadSecurity\(file\)/)
 assert.ok(guestlist.indexOf('validateUploadSecurity(file)')<guestlist.indexOf('const entries=await parseUpload(file,request.signal)'))
})

test('each supported upload format recognises its own binary or text signature',async()=>{
 const {validateUploadSecurity}=await import('../lib/upload-security.ts')
 const bytes=(...numbers)=>new Uint8Array(numbers)
 const [jpg,png,webp,mp4,webm,pdf,text,office]=[
  bytes(255,216,255),bytes(137,80,78,71,13,10,26,10),'RIFF0000WEBP','0000ftyp',bytes(26,69,223,163),
  '%PDF-1.7','test fixture',bytes(80,75,3,4),
 ]
 const officeMime='application/vnd.openxmlformats-officedocument.'
 const formats=[
  ['image/jpeg','jpg','image',jpg],['image/png','png','image',png],['image/webp','webp','image',webp],
  ['video/mp4','mp4','video',mp4],['video/webm','webm','video',webm],['video/quicktime','mov','video',mp4],
  ['application/pdf','pdf','document',pdf],['text/plain','txt','document',text],['text/csv','csv','document',text],
  [officeMime+'wordprocessingml.document','docx','document',office],
  [officeMime+'presentationml.presentation','pptx','document',office],
  [officeMime+'spreadsheetml.sheet','xlsx','document',office],
 ]
 for(const [mime,extension,kind,content]of formats){
  const filename='fixture.'+extension
  const file=new File([content],filename,{type:mime})
  assert.deepEqual(await validateUploadSecurity(file),{mime,extension,kind,size:file.size})
  await assert.rejects(validateUploadSecurity(new File([bytes(0,0,0)],filename,{type:mime})),/inhoud van het bestand/,mime)
 }
})
