export const bookingCommunicationPageSize=50
export const bookingCommunicationMaxPage=10_000

export function bookingCommunicationPage(value:unknown){
 if(typeof value!=='string'||!/^\d{1,5}$/.test(value))return 1
 const page=Number(value)
 return page>=1&&page<=bookingCommunicationMaxPage?page:1
}

export function bookingCommunicationPageLink(root:string,page:number){
 const params=new URLSearchParams((root.split('?')[1]??'').split('#')[0])
 if(page>1)params.set('historyPage',String(page))
 else params.delete('historyPage')
 return root.split(/[?#]/)[0]+(params.size?'?'+params:'')+'#booking-communication'
}

type BookingCommunication={id:string;booking_id:string;kind:string;details:string;actor_id:string;created_at:string}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const kinds=new Set(['email_sent','reply_received','follow_up'])

export function readBookingCommunicationPage(data:unknown,bookingId:string):BookingCommunication[]|null{
 if(!Array.isArray(data)||data.length>bookingCommunicationPageSize+1)return null
 const ids=new Set<string>()
 const rows:BookingCommunication[]=[]
 for(const value of data){
  if(!value||typeof value!=='object')return null
  const {id,booking_id,kind,details,actor_id,created_at}=value as Record<string,unknown>
  if(typeof id!=='string'||!uuid.test(id)||ids.has(id.toLowerCase())||
   typeof booking_id!=='string'||booking_id.toLowerCase()!==bookingId.toLowerCase()||
   typeof kind!=='string'||!kinds.has(kind)||typeof details!=='string'||
   typeof actor_id!=='string'||!uuid.test(actor_id)||
   typeof created_at!=='string'||!Number.isFinite(Date.parse(created_at)))return null
  ids.add(id.toLowerCase())
  rows.push({id,booking_id,kind,details,actor_id,created_at})
 }
 return rows
}
