import {correctionReasons} from './own-register-admin-report.ts'
import {salesInstant} from './recorded-time.ts'

const keys=['eventId','workplaceId','receiptId','station','recordedAt','originalCents','cashCents','issuedVouchers','redeemedHalfUnits','correctionReason','reviewClosedAt','canCloseReview'] as const
const money=(value:unknown,max:number):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=max

export type OwnRegisterReceiptEvidence={
 receiptId:string;station:'tokens'|'bar'|'merch';recordedAt:string;originalCents:number;cashCents:number;
 issuedVouchers:number;redeemedHalfUnits:number;correctionReason:typeof correctionReasons[number]|null;reviewClosedAt:string|null;canCloseReview:boolean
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
  reviewClosedAt!==null&&(typeof reviewClosedAt!=='string'||!salesInstant(reviewClosedAt)||!correctionReason||canCloseReview)||
  canCloseReview&&!correctionReason)return null
 if(station!=='tokens'&&station!=='bar'&&station!=='merch')return null
 if(station==='tokens'?!(originalCents>0&&issuedVouchers>0&&!redeemedHalfUnits):
    station==='bar'?!(originalCents===0&&!issuedVouchers&&redeemedHalfUnits>0):
    !(originalCents>0&&!issuedVouchers&&!redeemedHalfUnits))return null
 return {receiptId,station,recordedAt,originalCents,cashCents,issuedVouchers,redeemedHalfUnits,correctionReason,reviewClosedAt,canCloseReview}
}

export function confirmedOwnRegisterReview(input:unknown,eventId:string,workplaceId:string,receiptId:string,station:OwnRegisterReceiptEvidence['station']){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==8)return null
 const r=input as Record<string,unknown>
 if(r.eventId!==eventId||r.workplaceId!==workplaceId||r.receiptId!==receiptId||r.station!==station||
  r.status!=='awaiting-manual-review'||typeof r.caseId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(r.caseId)||
  !salesInstant(r.requestedAt))return null
 return correctionReasons.find(reason=>reason===r.reason)??null
}
