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
