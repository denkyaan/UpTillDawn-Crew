type StaffRows<T>={data:T[]|null;error:unknown}
type StaffEvent={id:string;end_at:string}
type StaffMembership={event_id:string}
type StaffShift=StaffMembership&{scheduled_start:string;scheduled_end:string}

export function staffTaskReadRows<T>(read:StaffRows<T>):T[]|null{
 if(read.error!==null||!Array.isArray(read.data)||read.data.some(row=>!row||typeof row!=='object'||Array.isArray(row)))return null
 return read.data
}

export function staffTaskShiftScope(events:StaffRows<StaffEvent>,members:StaffRows<StaffMembership>,shifts:StaffRows<StaffShift>,now:number){
 const eventRows=staffTaskReadRows(events),memberRows=staffTaskReadRows(members),shiftRows=staffTaskReadRows(shifts)
 if(!eventRows||!memberRows||!shiftRows)return null
 const text=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
 if(eventRows.some(row=>!text(row.id)||!text(row.end_at)||!Number.isFinite(Date.parse(row.end_at)))||
    memberRows.some(row=>!text(row.event_id))||
    shiftRows.some(row=>{
     const start=text(row.scheduled_start)?Date.parse(row.scheduled_start):NaN
     const end=text(row.scheduled_end)?Date.parse(row.scheduled_end):NaN
     return !text(row.event_id)||!Number.isFinite(start)||!Number.isFinite(end)||start>end
    }))return null
 const ids=new Set(eventRows.filter(row=>Date.parse(row.end_at)>=now).map(row=>row.id))
 const assignedOpen=new Set(memberRows.filter(row=>ids.has(row.event_id)).map(row=>row.event_id))
 const current=shiftRows.filter(row=>assignedOpen.has(row.event_id)&&Date.parse(row.scheduled_start)<=now&&Date.parse(row.scheduled_end)>=now)
 return {open:assignedOpen.size>0,eventIds:new Set(current.map(row=>row.event_id))}
}
