export const spreadsheetNamespaces=[
 "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
 "http://purl.oclc.org/ooxml/spreadsheetml/main",
]

// OOXML allows the SpreadsheetML namespace to be named on the root
// rather than set as the default. Keep the same bounded worksheet parsers.
export function normalizeSpreadsheetElementNames(xml:string):string{
 const root=/^(?:\s|<\?[\s\S]*?\?>|<!--[\s\S]*?-->)*<([A-Za-z_][\w.-]*):(?:worksheet|sst)\b([^>]*)>/.exec(xml)
 if(!root)return xml
 const [,prefix,attrs]=root
 const declared=[...attrs.matchAll(/\sxmlns:([A-Za-z_][\w.-]*)\s*=\s*(["'])(.*?)\2/g)]
  .some(([,name,,uri])=>name===prefix&&spreadsheetNamespaces.includes(uri))
 if(!declared)return xml
 return xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w.-]*):(row|c|is|si|rPh|r|t|v|f)(?=[\s/>])/g,
  (tag,close,name,local)=>name===prefix?"<"+close+local:tag)
}
