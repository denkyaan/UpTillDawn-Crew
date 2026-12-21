import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {BriefingZipFixture} from '../helpers/briefing-zip-fixture.mjs'

const fixtureRoot=new URL('../../modern/tests/fixtures/',import.meta.url)
const path='https://office.fixture.invalid/api/briefing-extract-media'
const mimePrefix='application/vnd.openxmlformats-officedocument.'
const documents=[
 {name:'briefing-six-images.docx',mime:mimePrefix+'wordprocessingml.document',
  media:[['image1.jpg','image/jpeg'],['image2.png','image/png'],['image3.jpg','image/jpeg'],['image4.png','image/png'],['image5.jpg','image/jpeg']]},
 {name:'briefing-one-slide.pptx',mime:mimePrefix+'presentationml.presentation',
  media:[['image1.jpg','image/jpeg']]},
 {name:'briefing-empty-image-placeholder.xlsx',mime:mimePrefix+'spreadsheetml.sheet',
  media:[['image1.png','image/png']]},
]
const localizedMissing={nl:'Geen bestand ontvangen.',en:'No file received.',fr:'Aucun fichier reçu.',de:'Keine Datei empfangen.'}
const localizedMultiple={
 nl:'Kies één briefingbestand per upload.',
 en:'Choose one briefing file per upload.',
 fr:'Choisissez un seul fichier de briefing par envoi.',
 de:'Wähle pro Upload eine Briefingdatei aus.',
}
const localizedRead={
 nl:'Ingesloten afbeeldingen konden niet betrouwbaar worden uitgelezen.',
 en:'Embedded images could not be read reliably.',
 fr:'Impossible de lire les images intégrées de manière fiable.',
 de:'Eingebettete Bilder konnten nicht zuverlässig gelesen werden.',
}
function request(body,locale){
 return new Request(path,{method:'POST',headers:{Origin:new URL(path).origin,
  'Sec-Fetch-Site':'same-origin',Cookie:'uptilldawn-language='+locale,'Accept-Language':'nl'},body})
}
function form(doc,bytes){
 const data=new FormData()
 data.set('file',new File([bytes],doc.name,{type:doc.mime}))
 return data
}
export async function assertBriefingMediaBehavior(handler){
 const previewDoc={name:'hand-over.docx',mime:mimePrefix+'wordprocessingml.document'}
 const correct=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRVoAAAAASUVORK5CYII=','base64')
 const sample=new BriefingZipFixture().file('word/document.xml','<document/>')
  .file('word/media/old-preview.jpeg','Unavailable preview')
  .file('word/media/floor-plan.PNG',correct)
  .file('word/media/diagram.gif','Image format not available in the briefing editor')
 for(const compression of ['STORE','DEFLATE']){
  const bytes=await sample.generateAsync({type:'uint8array',compression})
  const result=await handler(request(form(previewDoc,bytes),'en'))
  assert.equal(result.status,200)
  assert.deepEqual((await result.json()).images,[{name:'floor-plan.PNG',mimeType:'image/png',base64:correct.toString('base64')}])
 }
 for(const doc of documents){
  const bytes=await readFile(new URL(doc.name,fixtureRoot))
  for(const locale of Object.keys(localizedMissing)){
   const absent=await handler(request(new FormData(),locale))
   assert.equal(absent.status,400,locale)
   assert.deepEqual(await absent.json(),{error:localizedMissing[locale]},locale)
   const combined=form(doc,bytes)
   combined.append('file',new File(['other selected briefing'],'notes.txt',{type:'text/plain'}))
   const mixed=await handler(request(combined,locale))
   assert.equal(mixed.status,400,locale)
   assert.deepEqual(await mixed.json(),{error:localizedMultiple[locale]},locale)
   const interruptedExport=await handler(request(form(doc,bytes.subarray(0,-22)),locale))
   assert.equal(interruptedExport.status,422,locale)
   assert.deepEqual(await interruptedExport.json(),{error:localizedRead[locale]},locale)
   const result=await handler(request(form(doc,bytes),locale))
   assert.equal(result.status,200,doc.name)
   const images=(await result.json()).images
   assert.deepEqual(images.map(({name,mimeType})=>[name,mimeType]),doc.media)
   assert.equal(new Set(images.map(image=>image.base64)).size,doc.media.length)
   for(const image of images){
    const value=Buffer.from(image.base64,'base64')
    assert.equal(value.subarray(0,4).toString('hex'),image.mimeType==='image/jpeg'?'ffd8ffe0':'89504e47')
   }
  }
 }
}
