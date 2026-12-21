/** Real guestlist upload form and Worker parser. Synthetic signed RPC boundary only. */
import assert from "node:assert/strict"
import {createServer} from "node:http"
import {createRequire} from "node:module"
import {readFile} from "node:fs/promises"
import {resolve} from "node:path"
import {build} from "esbuild"
import {chromium} from "playwright"
import {browserEvidencePlan} from "../tooling/chromium-source-evidence.mjs"
import {buildXlsx} from "../src/api/worker-xlsx.ts"
import {nativeGuestlistImport} from "../src/api/native-original-guestlist.ts"
const root=resolve(import.meta.dirname,"../.."),event="370dbffb-de3c-47b6-a400-f1ee2102be38"
const origin="http://127.0.0.1:39751"
const plan=browserEvidencePlan({root,fixture:"guestlist-import-form",tracked:["components/crew/guestlist-import-form.tsx"],bundleUrl:origin+"/fixture.js"})
const built=await build({...plan.buildOptions,stdin:{contents:`import React from "react";import {createRoot} from "react-dom/client";import {GuestlistImportForm} from "./components/crew/guestlist-import-form";createRoot(document.querySelector("#root")).render(React.createElement(GuestlistImportForm,{eventId:${JSON.stringify(event)},locale:document.documentElement.lang}))`,resolveDir:root,loader:"tsx"},alias:{"@":root},nodePaths:[resolve(root,"modern/node_modules")],jsx:"automatic",bundle:true,write:false,platform:"browser",logLevel:"silent"})
const xlsxFile={name:"guestlist.xlsx",
 mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
 buffer:Buffer.from(await readFile(new URL("./fixtures/guestlist-office-empty-cells.base64",import.meta.url),"utf8"),"base64"),
}
const namespacedWorkbook={...xlsxFile,name:"guestlist-namespaced.xlsx",
 buffer:Buffer.from(await readFile(new URL("./fixtures/guestlist-office-namespace-grid.base64",import.meta.url),"utf8"),"base64"),
}
const invalidWorkbook=Buffer.from(buildXlsx([{name:"Guestlist",rows:[["Naam","Plaatsen","Notitie"],["Synthetic","2","1"]]}]))
const duplicatePosition=invalidWorkbook.indexOf(Buffer.from('r="C2"'))
assert.ok(duplicatePosition>0)
Buffer.from('r="B2"').copy(invalidWorkbook,duplicatePosition)
const testRequire=createRequire(new URL("../../package.json",import.meta.url))
const Zip=createRequire(testRequire.resolve("exceljs"))("jszip")
async function countWorkbook(name,countCell){
 const zip=await Zip.loadAsync(buildXlsx([{name:"Guestlist",rows:[["Naam","Plaatsen","Notitie"],["Synthetic Fixture",2,"Keep the original note"]]}]))
 const part="xl/worksheets/sheet1.xml"
 const sheet=await zip.file(part).async("string")
 const replaced=sheet.replace(/<c\b[^>]*\br="B2"[^>]*>.*?<\/c>/s,countCell)
 assert.notEqual(replaced,sheet)
 zip.file(part,replaced)
 return {...xlsxFile,name,buffer:await zip.generateAsync({type:"nodebuffer",compression:"DEFLATE"})}
}
const checkboxWorkbook=await countWorkbook("checkbox.xlsx",'<c r="B2" t="b"><v>1</v></c>')
const correctedWorkbook=await countWorkbook("corrected-count.xlsx",'<c r="B2" t="n"><v>2.00</v></c>')
const submits=[],writes=[]
let receiptMode="valid"
const evidence=plan.track(built.outputFiles),bundle=built.outputFiles.find(file=>!file.path.endsWith(".map"))
const server=createServer(async(req,res)=>{
 try{
  if(req.url==="/fixture.js"){
   res.setHeader("Content-Type","text/javascript; charset=utf-8");return res.end(bundle.contents)
  }
  if(req.url==="/api/guestlist/import"&&req.method==="POST"){
   const chunks=[];for await(const chunk of req)chunks.push(chunk)
   const headers=new Headers()
   for(const [name,value] of Object.entries(req.headers))if(typeof value==="string")headers.set(name,value)
   const request=new Request(origin+req.url,{method:"POST",headers,body:Buffer.concat(chunks)})
   submits.push(req.url)
   const response=await nativeGuestlistImport({rpc:async(name,args)=>{
    if(name==="upt_is_approved")return {data:true,error:null}
    if(name==="upt_is_admin")return receiptMode==="access-unavailable"
      ?{data:null,error:{code:"FETCH_ERROR"}}:{data:true,error:null}
    assert.equal(name,"upt_guestlist_import");writes.push(args)
    return receiptMode==="missing"?{data:{inserted:1},error:null}:{data:{inserted:args.p_entries.length,duplicates:0,supplemented:0},error:null}
   }},event,request)
   res.statusCode=response.status;res.setHeader("Content-Type","application/json; charset=utf-8");return res.end(await response.text())
  }
  const lang=new URL(req.url,origin).searchParams.get("lang")??"nl"
  assert.ok(["nl","fr","en","de"].includes(lang))
  res.setHeader("Content-Type","text/html; charset=utf-8")
  res.end(`<!doctype html><html lang="${lang}"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>`)
 }catch(err){res.statusCode=500;res.end("fixture error");console.error(err)}
})
await new Promise(ok=>server.listen(39751,"127.0.0.1",ok))
const labels={nl:"Ongeldig CSV- of tekstbestand. Controleer de aanhalingstekens.",fr:"Fichier CSV ou texte invalide. Vérifiez les guillemets.",en:"Invalid CSV or text file. Check the quotation marks.",de:"Ungültige CSV- oder Textdatei. Prüfen Sie die Anführungszeichen."}
const recovery={
 nl:["De import is niet bevestigd. Controleer de guestlist voordat je opnieuw importeert.","Guestlist opnieuw laden"],
 fr:["L’importation n’est pas confirmée. Vérifiez la liste des invités avant de réimporter.","Recharger la liste des invités"],
 en:["The import was not confirmed. Check the guest list before importing again.","Reload guest list"],
 de:["Der Import wurde nicht bestätigt. Prüfe die Gästeliste vor einem erneuten Import.","Gästeliste neu laden"],
}
const submitLabels={
 nl:["DOCUMENT IMPORTEREN","IMPORTEREN…"],fr:["IMPORTER LE DOCUMENT","IMPORTATION…"],
 en:["IMPORT DOCUMENT","IMPORTING…"],de:["DOKUMENT IMPORTIEREN","WIRD IMPORTIERT…"],
}

let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:["--no-sandbox"]})
 for(const [locale,feedback] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   let breakTransport=true,malformSuccess=false,fileUnavailable=null
   await context.route("**/*",route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort("blockedbyclient")
    if(breakTransport&&url.pathname==="/api/guestlist/import"){
     breakTransport=false
     return route.abort("internetdisconnected")
    }
    if(fileUnavailable&&url.pathname==="/api/guestlist/import")
     return fileUnavailable.then(()=>route.fulfill({status:503,json:{code:"guestlist_file_unreadable"}}))
    if(malformSuccess&&url.pathname==="/api/guestlist/import")return route.fulfill({json:{inserted:1}})
    return route.continue()
   })
   const page=await context.newPage()
   page.setDefaultTimeout(7000)
   const errors=[];page.on("pageerror",error=>errors.push(error.message))
   const view=origin+"/?lang="+locale
   await evidence?.start(page)
   await page.goto(view)
   const [submitLabel,busyLabel]=submitLabels[locale]
   const file=page.locator('input[type="file"]'),button=page.getByRole("button",{name:submitLabel,exact:true}),startWrites=writes.length
   if(process.env.QA_GUESTLIST_TYPE_ONLY==='1'){
    breakTransport=false
    const typeFeedback={
     nl:'De kolom Type spreekt de ingevulde kolom Artiest of Gast tegen. Er is niets geïmporteerd.',
     fr:'La colonne Type contredit la colonne Artiste ou Invité renseignée. Rien n’a été importé.',
     en:'The Type column conflicts with the filled Artist or Guest column. Nothing was imported.',
     de:'Die Spalte Typ widerspricht der ausgefüllten Spalte Künstler oder Gast. Es wurde nichts importiert.',
    }[locale]
    for(const source of [
     {name:'roles.csv',mimeType:'text/csv',buffer:Buffer.from('Artiest;Soort;Plaatsen\nFictieve artiest;gast;2')},
     {name:'roles.xlsx',mimeType:xlsxFile.mimeType,buffer:Buffer.from(buildXlsx([{name:'Guestlist',rows:[['Gast','Type','Plaatsen'],['Fictieve gast','artiest',2]]}]))},
    ]){
     await file.setInputFiles(source)
     await (mobile?button.tap():button.click())
     await page.getByText(typeFeedback,{exact:true}).waitFor()
     assert.equal(await button.isEnabled(),true)
     assert.equal(await file.evaluate(input=>input.files[0]?.name),source.name)
     assert.equal(page.url(),view)
     assert.equal(writes.length,startWrites)
    }
    await file.setInputFiles({name:'corrected.csv',mimeType:'text/csv',buffer:Buffer.from('Artiest;Soort;Plaatsen\nFictieve artiest;artiest;2')})
    await (mobile?button.tap():button.click())
    await page.getByText(typeFeedback,{exact:true}).waitFor({state:'hidden'})
    assert.equal(writes.length,startWrites+1)
    assert.deepEqual(writes.at(-1).p_entries,[{name:'Fictieve artiest',type:'artist',spots:'2',notes:'',drinks:'',hospitality_notes:''}])
    assert.deepEqual(errors,[])
    console.log(JSON.stringify({locale,mobile,guestlistTypeVerified:true}))
    continue
   }
   let startSubmits=submits.length
   await file.setInputFiles({name:"guestlist.csv",mimeType:"text/csv",buffer:Buffer.from('name,spots\nGood,2\n"unclosed,1')})
   await button.click()
   const [uncertain,check]=recovery[locale]
   const reloadFromUncertain=async()=>{
    await page.getByText(uncertain,{exact:true}).waitFor()
    assert.equal(await button.isEnabled(),false)
    assert.equal(await file.isEnabled(),false)
    const reload=page.waitForNavigation()
    await page.getByRole("button",{name:check,exact:true}).click()
    await reload
    assert.equal(page.url(),view)
   }
   await reloadFromUncertain()
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits)
   await file.setInputFiles({name:"guestlist.csv",mimeType:"text/csv",buffer:Buffer.from('name,spots\nGood,2\n"unclosed,1')})
   await button.click()
   await page.getByText(feedback,{exact:true}).waitFor()
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits+1)
   const duplicateFeedback={
    nl:"Dubbele kolom in het importbestand: geef elke kolom een unieke naam.",
    fr:"Colonne en double : donnez un nom unique à chaque colonne.",
    en:"Duplicate column: give each column a unique name.",
    de:"Doppelte Spalte: Gib jeder Spalte einen eindeutigen Namen.",
   }[locale]
   await file.setInputFiles({name:"duplicate.csv",mimeType:"text/csv",buffer:Buffer.from("naam;naam;plaatsen\nEerste;Tweede;1")})
   await button.click()
   await page.getByText(duplicateFeedback,{exact:true}).waitFor()
   assert.equal(await button.isEnabled(),true)
   assert.equal(await file.evaluate(input=>input.files[0]?.name),"duplicate.csv")
   assert.equal(page.url(),view)
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits+2)
   startSubmits++
   const peopleFeedback={
    nl:"Vul per rij alleen Artiest of Gast in, niet beide. Er is niets geïmporteerd.",
    fr:"Dans chaque ligne, renseignez soit Artiste, soit Invité, pas les deux. Rien n’a été importé.",
    en:"Fill in either Artist or Guest on each row, not both. Nothing was imported.",
    de:"Fülle pro Zeile entweder Künstler oder Gast aus, nicht beides. Es wurde nichts importiert.",
   }[locale]
   await file.setInputFiles({name:"people.csv",mimeType:"text/csv",buffer:Buffer.from("artiest;gast;plaatsen\nFictieve artiest;Fictieve gast;2")})
   await button.click()
   await page.getByText(peopleFeedback,{exact:true}).waitFor()
   assert.equal(await button.isEnabled(),true)
   assert.equal(await file.evaluate(input=>input.files[0]?.name),"people.csv")
   assert.equal(page.url(),view)
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits+2)
   startSubmits++
   const mismatchedFeedback={
    nl:"De kolommen Naam en Artiest/Gast bevatten verschillende namen op dezelfde rij. Er is niets geïmporteerd.",
    fr:"Les colonnes Nom et Artiste/Invité contiennent des noms différents sur la même ligne. Rien n’a été importé.",
    en:"The Name and Artist/Guest columns contain different names on the same row. Nothing was imported.",
    de:"Die Spalten Name und Künstler/Gast enthalten in derselben Zeile unterschiedliche Namen. Es wurde nichts importiert.",
   }[locale]
   await file.setInputFiles({name:"mismatched.csv",mimeType:"text/csv",buffer:Buffer.from("naam;artiest;plaatsen\nFictieve gast;Fictieve artiest;2")})
   await button.click()
   await page.getByText(mismatchedFeedback,{exact:true}).waitFor()
   assert.equal(await button.isEnabled(),true)
   assert.equal(await file.evaluate(input=>input.files[0]?.name),"mismatched.csv")
   assert.equal(page.url(),view)
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits+2)
   startSubmits++
   const worksheetFeedback={
    nl:"Ongeldig Excel-werkblad. Exporteer het bestand opnieuw en probeer nog eens. Er is niets geïmporteerd.",
    fr:"Feuille Excel invalide. Exportez de nouveau le fichier, puis réessayez. Rien n’a été importé.",
    en:"Invalid Excel worksheet. Export the file again, then retry. Nothing was imported.",
    de:"Ungültiges Excel-Arbeitsblatt. Exportiere die Datei erneut und versuche es noch einmal. Es wurde nichts importiert.",
   }[locale]
   await file.setInputFiles({...xlsxFile,name:"ambiguous.xlsx",buffer:invalidWorkbook})
   await button.click()
   await page.getByRole("status").filter({hasText:worksheetFeedback}).waitFor()
   assert.equal(await button.isEnabled(),true)
   assert.equal(await file.evaluate(input=>input.files[0]?.name),"ambiguous.xlsx")
   assert.equal(page.url(),view)
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits+2)
   startSubmits++
   const spotsFeedback={
    nl:"Vul bij Plaatsen een geheel getal van 1 tot 100 in. Er is niets geïmporteerd.",
    fr:"Dans la colonne Places, saisissez un entier de 1 à 100. Rien n’a été importé.",
    en:"Enter a whole number from 1 to 100 in the Spots column. Nothing was imported.",
    de:"Gib in der Spalte Plätze eine ganze Zahl von 1 bis 100 ein. Es wurde nichts importiert.",
   }[locale]
   await file.setInputFiles({name:"count.csv",mimeType:"text/csv",buffer:Buffer.from("naam;plaatsen\nEerste;2\nTweede;2.5")})
   await button.click()
   await page.getByText(spotsFeedback,{exact:true}).waitFor()
   assert.equal(await button.isEnabled(),true)
   assert.equal(await file.evaluate(input=>input.files[0]?.name),"count.csv")
   assert.equal(page.url(),view)
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits+2)
   startSubmits++
   const emptyFeedback={
    nl:"Geen bruikbare guestlistregels gevonden.",fr:"Aucune ligne de guestlist exploitable trouvée.",
    en:"No usable guestlist rows found.",de:"Keine brauchbaren Gästelistenzeilen gefunden.",
   }[locale]
   await file.setInputFiles({name:"empty.csv",mimeType:"text/csv",buffer:Buffer.from("name,spots\n")})
   await button.click()
   await page.getByText(emptyFeedback,{exact:true}).waitFor()
   assert.equal(await button.isEnabled(),true)
   assert.equal(await file.evaluate(input=>input.files[0]?.name),"empty.csv")
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits+2)
   const notesColumn={nl:mobile?"Opmerkingen":"Notities",fr:"Remarques",en:"Notes",de:"Bemerkungen"}[locale]
   const validFile={name:"guestlist.csv",mimeType:"text/csv",buffer:Buffer.from('name;spots;'+notesColumn+'\r\n"DJ; Duo";2;"Quiet\r\nRoom"')}

   const fileFeedback={
    nl:"Het importbestand kon niet worden gelezen. Selecteer het bestand opnieuw.",
    fr:"Le fichier d’importation n’a pas pu être lu. Sélectionnez-le à nouveau.",
    en:"The import file could not be read. Select the file again.",
    de:"Die Importdatei konnte nicht gelesen werden. Wähle die Datei erneut aus.",
   }[locale]
   const releaseUpload=Promise.withResolvers()
   fileUnavailable=releaseUpload.promise
   await file.setInputFiles(validFile)
   await button.click()
   assert.equal(await page.getByRole("button",{name:busyLabel,exact:true}).isDisabled(),true)
   assert.equal(await file.isDisabled(),true)
   releaseUpload.resolve()
   await page.getByRole("status").filter({hasText:fileFeedback}).waitFor()
   assert.equal(await file.isEnabled(),true)
   assert.equal(await button.isEnabled(),true)
   assert.equal(await page.getByRole("button",{name:check,exact:true}).count(),0)
   assert.equal(page.url(),view)
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits+2)
   fileUnavailable=null

   const accessFeedback={
    nl:"De toegang kon tijdelijk niet worden gecontroleerd. Je bestand blijft geselecteerd. Probeer opnieuw.",
    fr:"L’accès n’a pas pu être vérifié. Votre fichier reste sélectionné. Réessayez.",
    en:"Access could not be verified. Your file is still selected. Try again.",
    de:"Der Zugriff konnte nicht geprüft werden. Deine Datei bleibt ausgewählt. Versuche es erneut.",
   }[locale]
   receiptMode="access-unavailable"
   await file.setInputFiles(validFile)
   await button.click()
   await page.getByText(accessFeedback,{exact:true}).waitFor()
   assert.equal(await file.evaluate(input=>input.files[0]?.name),validFile.name)
   assert.equal(await button.isEnabled(),true)
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits+3)
   receiptMode="valid"
   malformSuccess=true
   await button.click()
   await reloadFromUncertain()
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits+3)
   malformSuccess=false
   receiptMode="missing"
   await file.setInputFiles(validFile)
   await button.click()
   await reloadFromUncertain()
   assert.equal(writes.length,startWrites+1)
   assert.equal(submits.length,startSubmits+4)
   receiptMode="valid"
   await file.setInputFiles(validFile)
   const reload=page.waitForNavigation()
   await button.click()
   await reload
   assert.equal(page.url(),view)
   assert.equal(submits.length,startSubmits+5)
   const confirmed={p_event:event,p_source_document:"guestlist.csv",p_entries:[{
    name:"DJ; Duo",type:"guest",spots:"2",notes:"Quiet\r\nRoom",drinks:"",hospitality_notes:"",
   }]}
   await file.setInputFiles(xlsxFile)
   const confirmWorkbook=page.waitForNavigation()
   if(mobile)await button.tap();else await button.click()
   await confirmWorkbook
   assert.equal(page.url(),view)
   assert.equal(submits.length,startSubmits+6)
   const workbook={p_event:event,p_source_document:"guestlist.xlsx",p_entries:[{
    name:"Noémie & équipe",type:"guest",spots:"2",notes:"Ingang naast de trap",drinks:"",hospitality_notes:"",
   }]}
   await file.setInputFiles(namespacedWorkbook)
   const confirmNamespaced=page.waitForNavigation()
   if(mobile)await button.tap();else await button.click()
   await confirmNamespaced
   assert.equal(page.url(),view)
   assert.equal(submits.length,startSubmits+7)
   const namespaced={p_event:event,p_source_document:namespacedWorkbook.name,p_entries:[
    {name:"Élodie D'Hondt",type:"artist",spots:"2",notes:"Côté accueil — «salut» & entrée",drinks:"",hospitality_notes:""},
    {name:"Jürgen Example",type:"guest",spots:"1",notes:"",drinks:"",hospitality_notes:""},
   ]}
   assert.deepEqual(writes.slice(startWrites),[confirmed,confirmed,workbook,namespaced])
   await file.setInputFiles(checkboxWorkbook)
   await button.click()
   await page.getByText(spotsFeedback,{exact:true}).waitFor()
   assert.equal(await button.isEnabled(),true)
   assert.equal(await file.evaluate(input=>input.files[0]?.name),checkboxWorkbook.name)
   assert.equal(page.url(),view)
   assert.equal(writes.length,startWrites+4)
   assert.equal(submits.length,startSubmits+8)
   await file.setInputFiles(correctedWorkbook)
   const confirmCorrected=page.waitForNavigation()
   if(mobile)await button.tap();else await button.click()
   await confirmCorrected
   assert.equal(page.url(),view)
   assert.equal(submits.length,startSubmits+9)
   assert.equal(writes.length,startWrites+5)
   assert.deepEqual(writes.at(-1),{p_event:event,p_source_document:correctedWorkbook.name,p_entries:[
    {name:"Synthetic Fixture",type:"guest",spots:"2",notes:"Keep the original note",drinks:"",hospitality_notes:""},
   ]})
   await evidence?.finish(page)
   assert.deepEqual(errors,[])
   console.log("PASS Main guestlist import form",locale,mobile?"mobile":"desktop")
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
