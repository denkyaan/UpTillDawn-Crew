import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import {requestUiLocale} from "@/lib/server-locale"
import {redirect} from 'next/navigation'
import NotificationsPage from '@/app/(app)/notifications/page'
import {administrationAccess} from '@/lib/administration/access'
export const dynamic='force-dynamic'
export default async function AdministrationNotifications({searchParams}:{searchParams:Promise<{page?:string;view?:string}>}){
 const access=await administrationAccess()
 if(!access.ok){
  if(access.status===503)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  redirect(access.status===401?'/login/administration':'/portals')
 }
 const {page,view}=await searchParams
 return <NotificationsPage searchParams={Promise.resolve({page,view,scope:'administration'})}/>
}
