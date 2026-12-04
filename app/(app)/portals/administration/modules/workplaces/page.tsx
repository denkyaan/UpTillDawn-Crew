import {WorkplaceWorkspace} from '@/components/crew/workplace-workspace'
import {OfficeAdminOperation} from '@/components/administration/office-admin-operation'

export const dynamic='force-dynamic'

export default function AdministrationOperation({searchParams}:{searchParams:Promise<{event?:string;workplace?:string}>}){
 return <OfficeAdminOperation render={()=>WorkplaceWorkspace({searchParams,workspace:'administration'})}/>
}
