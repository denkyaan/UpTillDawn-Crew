import {correctionReasons} from './own-register-admin-report.ts'
import {salesInstant} from './recorded-time.ts'
import {comparePostgresJsonTimestamps,samePostgresJsonTimestamp} from '../postgres-json-timestamp.ts'

const keys=['eventId','workplaceId','receiptId','station','recordedAt','originalCents','cashCents','issuedVouchers','redeemedHalfUnits','correctionReason','reviewClosedAt','canCloseReview','lines','cup'] as const
const money=(value:unknown,max:number):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=max

type EvidenceLine={label:string|null;quantity:number;unit:number}
type Cup={unit:number;eligible:number;returned:number}
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)

export type OwnRegisterReceiptEvidence={
 receiptId:string;station:'tokens'|'bar'|'merch';recordedAt:string;originalCents:number;cashCents:number;
 issuedVouchers:number;redeemedHalfUnits:number;lines:EvidenceLine[];cup:Cup|null;correctionReason:typeof correctionReasons[number]|null;reviewClosedAt:string|null;canCloseReview:boolean
}

function confirmedReviewChronology(recordedAt:string,closedAt:string){
 const order=comparePostgresJsonTimestamps(recordedAt,closedAt)
 return order!==null&&order<=0
}

export function sameOwnRegisterReceipt(a:OwnRegisterReceiptEvidence,b:OwnRegisterReceiptEvidence):boolean{
 return a.receiptId===b.receiptId&&a.station===b.station&&samePostgresJsonTimestamp(a.recordedAt,b.recordedAt)&&
  a.originalCents===b.originalCents&&a.cashCents===b.cashCents&&a.issuedVouchers===b.issuedVouchers&&a.redeemedHalfUnits===b.redeemedHalfUnits&&
  a.lines.length===b.lines.length&&a.lines.every((line,index)=>{
   const other=b.lines[index]
   return line.label===other.label&&line.quantity===other.quantity&&line.unit===other.unit
  })&&(a.cup===null?b.cup===null:b.cup!==null&&a.cup.unit===b.cup.unit&&a.cup.eligible===b.cup.eligible&&a.cup.returned===b.cup.returned)
}

export function parseOwnRegisterReceiptEvidence(input:unknown,eventId:string,workplaceId:string,receiptId:string):OwnRegisterReceiptEvidence|null{
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||
  !keys.every(key=>Object.hasOwn(input,key)))return null
 const r=input as Record<(typeof keys)[number],unknown>
 const {station,originalCents,cashCents,issuedVouchers,redeemedHalfUnits,recordedAt,reviewClosedAt,canCloseReview}=r
 const correctionReason=r.correctionReason===null?null:correctionReasons.find(reason=>reason===r.correctionReason)
 if(r.eventId!==eventId||r.workplaceId!==workplaceId||r.receiptId!==receiptId||correctionReason===undefined||
  !money(originalCents,5_000_000)||!money(cashCents,5_000_000)||!money(issuedVouchers,1000)||!money(redeemedHalfUnits,200_000)||
  cashCents!==(originalCents>5?Math.floor((originalCents+2)/5)*5:originalCents)||
  typeof recordedAt!=='string'||!salesInstant(recordedAt)||typeof canCloseReview!=='boolean'||
  reviewClosedAt!==null&&(typeof reviewClosedAt!=='string'||!confirmedReviewChronology(recordedAt,reviewClosedAt)||!correctionReason||canCloseReview)||
  canCloseReview&&!correctionReason)return null
 if(station!=='tokens'&&station!=='bar'&&station!=='merch')return null
 if(station==='tokens'?!(originalCents>0&&issuedVouchers>0&&!redeemedHalfUnits):
    station==='bar'?!(originalCents===0&&!issuedVouchers&&redeemedHalfUnits>0):
    !(originalCents>0&&!issuedVouchers&&!redeemedHalfUnits))return null
 if(!Array.isArray(r.lines)||r.lines.length<1||r.lines.length>(station==='tokens'?12:100))return null
 const lines:EvidenceLine[]=[]
 for(const line of r.lines){
  if(!object(line)||Object.keys(line).length!==3||
   (station==='tokens'?line.label!==null:(typeof line.label!=='string'||!line.label.trim()||line.label.length>160))||
   !money(line.quantity,station==='tokens'?999:1000)||line.quantity<1||
   !money(line.unit,station==='bar'?200_000:station==='tokens'?500_000:5_000_000)||line.unit<1||
   station==='bar'&&line.unit%2!==0)return null
  lines.push({label:typeof line.label==='string'?line.label:null,quantity:line.quantity,unit:line.unit})
 }
 let cup:Cup|null=null
 if(r.cup!==null){
  if(station!=='bar'||!object(r.cup)||Object.keys(r.cup).length!==3||!money(r.cup.unit,200_000)||r.cup.unit<1||
   !money(r.cup.eligible,1000)||!money(r.cup.returned,r.cup.eligible)||
   r.cup.eligible>lines.reduce((n,line)=>n+line.quantity,0))return null
  cup={unit:r.cup.unit,eligible:r.cup.eligible,returned:r.cup.returned}
 }
 const lineTotal=lines.reduce((n,line)=>n+line.quantity*line.unit,0)
 if(station==='tokens'&&new Set(lines.map(line=>line.unit)).size!==lines.length)return null
 if(station==='bar'?(lineTotal+(cup?(cup.eligible-cup.returned)*cup.unit:0)!==redeemedHalfUnits):lineTotal!==originalCents)return null
 return {receiptId,station,recordedAt,originalCents,cashCents,issuedVouchers,redeemedHalfUnits,lines,cup,correctionReason,reviewClosedAt,canCloseReview}
}

export function confirmedOwnRegisterReview(input:unknown,eventId:string,workplaceId:string,receiptId:string,station:OwnRegisterReceiptEvidence['station']){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==8)return null
 const r=input as Record<string,unknown>
 if(r.eventId!==eventId||r.workplaceId!==workplaceId||r.receiptId!==receiptId||r.station!==station||
  r.status!=='awaiting-manual-review'||typeof r.caseId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(r.caseId)||
  !salesInstant(r.requestedAt))return null
 return correctionReasons.find(reason=>reason===r.reason)??null
}
