import OriginalPage from '@/app/(app)/guestlist/page'
import {OfficeAdminOperation} from '@/components/administration/office-admin-operation'

export const dynamic='force-dynamic'

export default function AdministrationOperation({searchParams}:{searchParams:Promise<{event?:string;workplace?:string;user?:string;focus?:string;incident?:string}>}){
 return <OfficeAdminOperation render={()=>OriginalPage({searchParams})}/>
}
