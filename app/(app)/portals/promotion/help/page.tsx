import IncidentsPage from '@/app/(app)/incidents/page'
import {PromotionUnavailable} from '@/components/promotion/promotion-unavailable'
import {requestUiLocale} from '@/lib/server-locale'
import {promotionSelfServiceAccess} from '../self-service-access'

export const dynamic='force-dynamic'

export default async function PromotionHelp(){
 const access=await promotionSelfServiceAccess()
 if(!access.ok)return access.unavailable?<PromotionUnavailable locale={await requestUiLocale()}/>:null
 return <IncidentsPage promotionHelp/>
}
