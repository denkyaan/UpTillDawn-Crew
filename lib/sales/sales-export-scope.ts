const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function salesExportScope(params:URLSearchParams){
 const events=params.getAll('event'),desks=params.getAll('workplace')
 if(events.length!==1||!uuid.test(events[0])||desks.length>1||desks.length===1&&!uuid.test(desks[0]))return null
 return {eventId:events[0].toLowerCase(),workplaceId:desks[0]?.toLowerCase()??null}
}

export async function confirmedSalesExportDesk(eventId:string,workplaceId:string,read:()=>PromiseLike<{
 data:{id:unknown;event_id:unknown;name:unknown}|null;error:unknown
}>){
 const {data,error}=await read()
 if(error!==null)throw Error('Sales workplace unavailable')
 if(!data)return null
 if(data.id!==workplaceId||data.event_id!==eventId||typeof data.name!=='string')throw Error('Mismatched sales workplace')
 return {id:workplaceId,name:data.name}
}

export function salesExportFilename(eventId:string,workplaceId:string|null){
 return 'uptilldawn-sales-'+eventId+(workplaceId?'-workplace-'+workplaceId:'')+'.xlsx'
}
