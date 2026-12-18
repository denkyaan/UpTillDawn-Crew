const auditId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const emptyId='00000000-0000-0000-0000-000000000000'
const timestamp=/^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/

type Result={data?:unknown;error?:unknown;status?:number}

function successful(result:Result|null|undefined){
 return typeof result?.status==='number'&&Number.isInteger(result.status)&&result.status>=200&&result.status<300&&result.error===null
}

export function confirmedTimeCorrection(result:Result|null|undefined){
 const id=result?.data
 return successful(result)&&typeof id==='string'&&id!==emptyId&&auditId.test(id)
}

function recordedTimestamp(value:unknown){
 if(typeof value!=='string')return null
 const parts=timestamp.exec(value)
 if(!parts)return null
 const year=Number(parts[1]),month=Number(parts[2]),day=Number(parts[3])
 const leap=year%4===0&&(year%100!==0||year%400===0)
 const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31]
 if(!year||day<1||day>(days[month-1]??0))return null
 const instant=Date.parse(value)
 return Number.isFinite(instant)?{value,instant}:null
}

export function readConfirmedCorrectionTimes(result:Result|null|undefined,targetId:string){
 const row=result?.data
 if(!successful(result)||!row||typeof row!=='object'||Array.isArray(row)||!('id' in row)||row.id!==targetId||
  !('started_at' in row)||!('ended_at' in row))return null
 const start=recordedTimestamp(row.started_at)
 if(!start)return null
 if(row.ended_at===null)return {started_at:start.value,ended_at:null}
 const end=recordedTimestamp(row.ended_at)
 if(!end||end.instant<=start.instant)return null
 return {started_at:start.value,ended_at:end.value}
}
