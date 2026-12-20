import {parseCsv} from '../administration/ticket-import.ts'

/** Guess the spreadsheet convention from the first nonempty logical record;
 * punctuation inside quoted fields is not a delimiter. */
function delimiter(source:string):','|';'|'\t' {
 let quoted=false,record=false,tab=false,semicolon=false
 for(let i=0;i<source.length;i++){
  const ch=source[i]
  if(ch==='"'){
   if(quoted&&source[i+1]==='"'){i++;continue}
   quoted=!quoted
  }else if(quoted){
   if(ch.trim())record=true
  }else{
   if(ch==='\r'||ch==='\n'){
    if(record)break
    tab=false;semicolon=false
   }else if(ch==='\t')tab=true
   else if(ch===';')semicolon=true
   else if(ch!==','&&ch.trim())record=true
  }
 }
 return tab?'\t':semicolon?';':','
}

export function parseGuestlistDelimited(text:string):string[][] {
 const input=text.replace(/^\uFEFF/,'')
 try{return parseCsv(input,{delimiter:delimiter(input),maxRows:1001,maxColumns:256,allowPadding:true})}
 catch(error){
  if(error instanceof RangeError){
   if(error.message==='Too many rows')throw Error('Maximaal 1000 regels per import.')
   if(error.message==='Too many columns')throw Error('Het importbestand bevat te veel kolommen.')
  }
  throw Error('Ongeldig CSV- of tekstbestand. Controleer de aanhalingstekens.')
 }
}

const countHeaders=new Set(['spots','guest spots','guest_spots','plaatsen','aantal','qty','quantity'])
const guestlistHeaderNames=new Set([
 'name','naam','artist','artiest','guest','gast','type','soort',...countHeaders,
 'drank','drinks','hospitality','notes','notitie',
])
const defaultGuestlistKinds=new Set(['artist','artiest','performer','guest','gast'])

/** A positional import can start with an ordinary artist/guest data row. Its
 * type looks like a column label, but a name, type and optional number of
 * spots are data. Retain the header interpretation if the first or third
 * field names a known column. Invalid data counts must still be validated. */
export function hasGuestlistHeader(first:readonly string[]):boolean{
 const [name,kind,spots]=first
 if(name&&defaultGuestlistKinds.has(kind)&&(/^\d+$/.test(spots??'')||
  (!guestlistHeaderNames.has(name)&&!guestlistHeaderNames.has(spots??''))))return false
 return first.some(value=>guestlistHeaderNames.has(value))
}

export const invalidGuestlistSpots={
 error:'Vul bij Plaatsen een geheel getal van 1 tot 100 in. Er is niets geïmporteerd.',
 code:'guestlist_invalid_spots',
} as const

export function hasInvalidGuestlistSpots(rows:readonly {spots:string}[]):boolean{
 // A missing value is already defaulted to one by the parser. Never let
 // the database silently coerce a supplied invalid value to one or 100.
 return rows.some(({spots})=>!/^\d+$/.test(spots)||Number(spots)<1||Number(spots)>100)
}

export class GuestlistDuplicateColumn extends Error{
 constructor(){super('Dubbele kolom in het importbestand: geef elke kolom een unieke naam.')}
}

/** Do not silently replace an earlier named column with a repeated one. */
export function guestlistCellValues(headers:readonly string[],values:readonly (string|null)[]):Record<string,string>{
 const row=Object.create(null) as Record<string,string>
 for(const [index,header] of headers.entries()){
  const key=countHeaders.has(header)?'spots':header
  const raw=values[index]
  // null denotes an Excel calculation/error cell without a usable result;
  // distinguish it from a genuinely blank input before defaulting counts.
  const value=raw===null&&key==='spots'?'#INVALID!':raw??''
  const previous=row[key]?.trim()
  if(previous&&value.trim()&&previous!==value.trim())throw new GuestlistDuplicateColumn()
  if(!previous)row[key]=value
 }
 return row
}
