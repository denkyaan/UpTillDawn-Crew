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

const guestlistFields={
 name:['name','naam','nom','nom complet','vollstandiger name'],
 artist:['artist','artists','artiest','artiesten','artiste','artistes','kunstler','kunstlerinnen'],
 guest:['guest','guests','gast','gasten','gaste','invite','invitee','invites','invitees'],
 type:['type','soort','category','categorie','kategorie','typ','art'],
 spots:['spots','guest spots','guest_spots','plaatsen','aantal','qty','quantity',
  'places','nombre de places','anzahl','platze','anzahl der platze'],
 notes:['notes','note','notitie','notities','opmerking','opmerkingen','remarks','remarques','notizen','bemerkungen'],
 drinks:['drinks','drink','drank','beverage','hospitality','boissons','getranke'],
 hospitality_notes:['hospitality notes','hospitality_notes','backstage notes','backstage_notes',
  'backstage','notes coulisses','notes en coulisses','backstage-notizen'],
} as const
const guestlistHeaderAliases=new Map<string,string>(
 Object.entries(guestlistFields).flatMap(([field,aliases])=>aliases.map(alias=>[alias,field] as const)),
)
const artistKinds=new Set([...guestlistFields.artist,'performer'])
const guestKinds=new Set<string>(guestlistFields.guest)
const defaultGuestlistKinds=new Set([...artistKinds,...guestKinds])

function normalizeGuestlistValue(text:string|null|undefined){
 return (text??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
}

/** A positional import can start with an ordinary artist/guest data row. Its
 * type looks like a column label, but a name, type and optional number of
 * spots are data. Retain the header interpretation if the first or third
 * field names a known column. Invalid data counts must still be validated. */
export function hasGuestlistHeader(first:readonly string[]):boolean{
 const [name,kind,spots]=first
 if(name&&defaultGuestlistKinds.has(kind)&&(/^\d+$/.test(spots??'')||
  (!guestlistHeaderAliases.has(name)&&!guestlistHeaderAliases.has(spots??''))))return false
 // A positional row may omit its kind. A detail that happens to say
 // "Notes" or "Backstage" cannot identify a header by itself. Still allow
 // named imports whose actual identity column follows custom columns.
 if(name&&!kind&&!guestlistHeaderAliases.has(name)&&!guestlistHeaderAliases.has(spots??'')){
  const identityColumn=first.slice(3).some(value=>{
   const field=guestlistHeaderAliases.get(value)
   return field==='name'||field==='artist'||field==='guest'
  })
  if(!identityColumn)return false
 }
 return first.some(value=>guestlistHeaderAliases.has(value))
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

export class GuestlistConflictingPeople extends Error{
 constructor(){super('Vul per rij alleen Artiest of Gast in, niet beide. Er is niets geïmporteerd.')}
}

export class GuestlistNameMismatch extends Error{
 constructor(){super('De kolommen Naam en Artiest/Gast bevatten verschillende namen op dezelfde rij. Er is niets geïmporteerd.')}
}

export class GuestlistTypeMismatch extends Error{
 constructor(){super('De kolom Type spreekt de ingevulde kolom Artiest of Gast tegen. Er is niets geïmporteerd.')}
}

/** Do not silently replace an earlier named column with a repeated one. */
export function guestlistCellValues(headers:readonly string[],values:readonly (string|null)[]):Record<string,string>{
 const row=Object.create(null) as Record<string,string>
 for(const [index,header] of headers.entries()){
  const key=guestlistHeaderAliases.get(header)??header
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


const positionalGuestlistHeaders=['name','type','spots','drinks','notes','hospitality_notes']

/** Keep the same localized columns and classification in both app runtimes. */
export function guestlistEntriesFromMatrix(matrix:readonly (readonly (string|null)[])[]){
 if(!matrix.length)return []
 const first=matrix[0].map(normalizeGuestlistValue)
 const hasHeader=hasGuestlistHeader(first)
 const headers=hasHeader?first.map((value,index)=>value||'column_'+index):positionalGuestlistHeaders
 const records=hasHeader?matrix.slice(1):matrix
 return records.map(values=>{
  const row=guestlistCellValues(headers,values)
  const artist=row.artist?.trim(),guest=row.guest?.trim()
  if(artist&&guest)throw new GuestlistConflictingPeople()
  const named=row.name?.trim(),typed=artist||guest
  if(named&&typed&&normalizeGuestlistValue(named)!==normalizeGuestlistValue(typed))
   throw new GuestlistNameMismatch()
  const name=named||typed||''
  const declared=normalizeGuestlistValue(row.type)
  if((artist&&guestKinds.has(declared))||(guest&&artistKinds.has(declared)))throw new GuestlistTypeMismatch()
  const type:'artist'|'guest'=artist||(!guest&&artistKinds.has(declared))?'artist':'guest'
  return {name,type,spots:row.spots?.trim()||'1',notes:row.notes?.trim()||'',
   drinks:row.drinks?.trim()||'',hospitality_notes:row.hospitality_notes?.trim()||''}
 }).filter(row=>row.name)
}
