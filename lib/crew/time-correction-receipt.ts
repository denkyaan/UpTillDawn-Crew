import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'

const auditId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const emptyId='00000000-0000-0000-0000-000000000000'

type Result={data?:unknown;error?:unknown;status?:number}

function successful(result:Result|null|undefined){
 return typeof result?.status==='number'&&Number.isInteger(result.status)&&result.status>=200&&result.status<300&&result.error===null
}

export function confirmedTimeCorrection(result:Result|null|undefined){
 const id=result?.data
 return successful(result)&&typeof id==='string'&&id!==emptyId&&auditId.test(id)
}

export function readConfirmedCorrectionTimes(result:Result|null|undefined,targetId:string){
 const row=result?.data
 if(!successful(result)||!row||typeof row!=='object'||Array.isArray(row)||!('id' in row)||row.id!==targetId||
  !('started_at' in row)||!('ended_at' in row))return null
 const start=postgresJsonTimestamp(row.started_at)
 if(!start)return null
 if(row.ended_at===null)return {started_at:start.value,ended_at:null}
 const end=postgresJsonTimestamp(row.ended_at)
 if(!end||end.instant<start.instant||
  (end.instant===start.instant&&end.subMillisecond<=start.subMillisecond))return null
 return {started_at:start.value,ended_at:end.value}
}
