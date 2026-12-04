import {OfficeAdminOperation} from '@/components/administration/office-admin-operation'
import {OperationsWorkspace,type OperationsSearch} from '@/app/(app)/operations/operations-workspace'

export const dynamic='force-dynamic'

export default function AdministrationOperations({searchParams}:{searchParams?:OperationsSearch}){
 return <OfficeAdminOperation render={()=>OperationsWorkspace({searchParams,workspace:'administration'})}/>
}
