import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import {requestUiLocale} from "@/lib/server-locale"
import {redirect} from 'next/navigation'
import NotificationsPage from '@/app/(app)/notifications/page'
import {administrationAccess} from '@/lib/administration/access'
export const dynamic='force-dynamic'
export default async function AdministrationNotifications({searchParams}:{searchParams:Promise<{page?:string;view?:string;notificationPage?:string}>}){
 const access=await administrationAccess()
 if(!access.ok){
  if(access.status===503)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  redirect(access.status===401?'/login/administration':'/portals')
 }
 const {page,view,notificationPage}=await searchParams
 // Older Administration bookmarks paginated the unfiltered personal inbox.
 const useLegacyPage=page===undefined&&notificationPage!==undefined
 return <NotificationsPage searchParams={Promise.resolve({
  page:useLegacyPage?notificationPage:page,
  view:view??(useLegacyPage?'all':undefined),
  scope:'administration',
 })}/>
}
