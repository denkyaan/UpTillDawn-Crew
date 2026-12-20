/** Strict, side-effect-free ticket-sales CSV validation before any database mutation. */
export type TicketSale = {externalId:string;eventId:string;quantity:number;grossCents:number;currency:string;soldAt:string}
export type TicketImportResult = {rows:TicketSale[];errors:{line:number;message:string}[];grossCents:number;quantity:number}

type CsvDelimiter=','|';'|'\t'
type CsvOptions={delimiter?:CsvDelimiter;maxRows?:number;maxColumns?:number;allowPadding?:boolean;onRecordLine?:(line:number)=>void}
export class CsvSyntaxError extends Error {
 readonly line:number
 constructor(message:string,line:number){super(message);this.line=line}
}

export function parseCsv(input:string,{delimiter=',',maxRows=Infinity,maxColumns=Infinity,allowPadding=false,onRecordLine}:CsvOptions={}):string[][] {
 const rows:string[][]=[];let row:string[]=[];let cell="";let state:"start"|"plain"|"quoted"|"closed"="start"
 let physicalLine=1,recordStart=1
 const endField=()=>{
  if(row.length>=maxColumns)throw new RangeError('Too many columns')
  row.push(cell)
 }
 const endRow=()=>{
  endField()
  if(!row.some(x=>x.trim()))return
  if(rows.length>=maxRows)throw new RangeError('Too many rows')
  rows.push(row)
  onRecordLine?.(recordStart)
 }
 const source=input.replace(/^\uFEFF/,"")
 for(let i=0;i<source.length;i++){
  const ch=source[i]
  if(state==="quoted"){
   if(ch==='"'&&source[i+1]==='"'){cell+='"';i++}
   else if(ch==='"')state="closed"
   else {
    if(ch==='\n'||ch==='\r'&&source[i+1]!=='\n')physicalLine++
    cell+=ch
   }
   continue
  }
  if(state==='closed'&&ch!==delimiter&&ch!=='\n'&&ch!=='\r'){
   if(allowPadding&&(ch===' '||ch==='\t'))continue
   throw new CsvSyntaxError('Unexpected characters after closing quote',physicalLine)
  }
  if(ch==='"'){
   if(state==="start"||(allowPadding&&state==="plain"&&!cell.trim())){cell="";state="quoted";continue}
   throw new CsvSyntaxError('Unexpected quote',physicalLine)
  }
  if(ch===delimiter){
   endField();cell="";state="start";continue
  }
  if(ch==='\n'||ch==='\r'){
   if(ch==='\r'&&source[i+1]==='\n')i++
   endRow()
   recordStart=++physicalLine
   row=[];cell="";state="start";continue
  }
  if(state==="start")state="plain"
  cell+=ch
 }
 if(state==="quoted")throw new CsvSyntaxError('Unterminated quoted field',recordStart)
 endRow()
 return rows
}
const csvTimestamp=/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/

/** Keep CSV dates within the same supported year range before and after converting to UTC. */
export function normalizeSalesCsvTimestamp(value:string):string|null {
 const parts=csvTimestamp.exec(value)
 if(!parts||parts[1].startsWith('0000-'))return null
 const instant=new Date(value)
 const year=instant.getUTCFullYear()
 if(!(year>=1&&year<=9999)||!new Date(parts[1]).toISOString().startsWith(parts[1]))return null
 return instant.toISOString()
}

function moneyToCents(value:string):number|null {
 if(!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(value))return null
 const [whole,fraction='']=value.split('.');const result=Number(whole)*100+Number(fraction.padEnd(2,'0'))
 return Number.isSafeInteger(result)?result:null
}
/** Optional external ID imports must first be authorized against an active mapping server-side.
 * The normalized output always uses the internal event ID passed by the caller. */
export function validateTicketSalesCsv(csv:string,expectedEventId:string,maxRows=10000,expectedExternalEventId?:string):TicketImportResult {
 const result:TicketImportResult={rows:[],errors:[],grossCents:0,quantity:0}
 if(typeof csv!=="string"||new TextEncoder().encode(csv).length>2_000_000)return {...result,errors:[{line:1,message:'Import exceeds file limit'}]}
 if(!expectedEventId.trim())return {...result,errors:[{line:1,message:'Missing target event'}]}
 if(expectedExternalEventId!==undefined&&!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(expectedExternalEventId))
  return {...result,errors:[{line:1,message:'Invalid external event ID'}]}
 if(!Number.isSafeInteger(maxRows)||maxRows<0)return {...result,errors:[{line:1,message:'Invalid row limit'}]}
 let records:string[][]
 const recordLines:number[]=[]
 try{records=parseCsv(csv,{maxRows:maxRows+1,onRecordLine:line=>recordLines.push(line)})}
 catch(e){
  const message=(e as Error).message
  return {...result,errors:[{line:e instanceof CsvSyntaxError?e.line:1,message:message==='Too many rows'?'Import exceeds row limit':message}]}
 }
 const header=['external_id',expectedExternalEventId===undefined?'event_id':'external_event_id','quantity','gross_amount','currency','sold_at']
 if(records[0]?.length!==header.length||!header.every((name,i)=>name===records[0][i].trim().toLowerCase()))
  return {...result,errors:[{line:1,message:'Invalid CSV header'}]}
 const ids=new Set<string>()
 for(let i=1;i<records.length;i++){
  const [externalId,eventId,rawQuantity,rawGross,rawCurrency,rawDate]=records[i].map(x=>x.trim())
  const line=recordLines[i]
  if(records[i].length!==6){result.errors.push({line,message:'Incorrect number of columns'});continue}
  if(!externalId||externalId.length>160||/[\u0000-\u001f\u007f]/.test(externalId)||/^[=+@\-]/.test(externalId)||ids.has(externalId)){result.errors.push({line,message:'Missing, oversized or duplicate external ID'});continue}
  if(eventId!==(expectedExternalEventId??expectedEventId)){result.errors.push({line,message:'Event mismatch'});continue}
  const quantity=Number(rawQuantity),grossCents=moneyToCents(rawGross)
  if(!/^[1-9]\d*$/.test(rawQuantity)||!Number.isSafeInteger(quantity)||quantity<1||quantity>100000||!Number.isSafeInteger(result.quantity+quantity)){result.errors.push({line,message:'Invalid quantity'});continue}
  if(grossCents===null||!Number.isSafeInteger(result.grossCents+grossCents)){result.errors.push({line,message:'Invalid gross amount'});continue}
  if(rawCurrency!=='EUR'){result.errors.push({line,message:'Unsupported currency'});continue}
  const soldAt=normalizeSalesCsvTimestamp(rawDate)
  if(!soldAt){result.errors.push({line,message:'Invalid timestamp'});continue}
  ids.add(externalId)
  result.rows.push({externalId,eventId:expectedEventId,quantity,grossCents,currency:rawCurrency,soldAt})
  result.grossCents+=grossCents;result.quantity+=quantity
 }
 // All-or-nothing: callers must never persist a partial, invalid batch.
 if(!records.slice(1).length)result.errors.push({line:1,message:'No ticket sales rows'})
 if(result.errors.length){result.rows=[];result.grossCents=0;result.quantity=0}
 return result
}
