const workplaceTitlePrefix='Prijslijst · '

/** A valid workplace name (up to 200 UTF-16 units) must stay usable in
 * the document's 200-unit title, including the explanatory prefix. */
export function priceListDocumentTitle(workplace:string){
 const available=200-workplaceTitlePrefix.length
 const clipped=workplace.slice(0,available).replace(/[\uD800-\uDBFF]$/,'').trimEnd()
 return workplaceTitlePrefix+clipped
}


/** Both runtime adapters use the same legible download name for typed documents.
 * Preserve letters, diacritics and digits; filenames are metadata, not storage paths. */
export function workplaceTextDocumentFileName(label:string,kind:'inventory'|'price-list'){
 const priceList=kind==='price-list'
 const safe=label.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_-]+/gu,'-')
  .replace(/^[-_\p{M}]+|[-_]+$/gu,'')
  .slice(0,priceList?60:80).replace(/[\uD800-\uDBFF]$/,'').replace(/[-_]+$/,'')
 const base=safe||(priceList?'prijslijst':'inventaris')
 return base+(priceList?'-prijzen.txt':'.txt')
}

/** PostgreSQL length(text) counts Unicode characters, not UTF-16 code units.
 * Keep the full report in the file; clip only the database preview. */
export function eventDocumentDescriptionPreview(text:string){
 let offset=0
 let characters=0
 for(const character of text){
  if(characters===2000)break
  characters++
  offset+=character.length
 }
 return text.slice(0,offset)
}
