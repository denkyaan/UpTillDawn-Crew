const workplaceTitlePrefix='Prijslijst · '

/** A valid workplace name (up to 200 UTF-16 units) must stay usable in
 * the document's 200-unit title, including the explanatory prefix. */
export function priceListDocumentTitle(workplace:string){
 const available=200-workplaceTitlePrefix.length
 const clipped=workplace.slice(0,available).replace(/[\uD800-\uDBFF]$/,'').trimEnd()
 return workplaceTitlePrefix+clipped
}
