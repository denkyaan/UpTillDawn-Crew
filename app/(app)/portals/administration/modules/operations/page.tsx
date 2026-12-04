import {OfficeAdminOperation} from '@/components/administration/office-admin-operation'
import {OperationsWorkspace,type OperationsSearch} from '@/app/(app)/operations/operations-workspace'

export const dynamic='force-dynamic'

export default async function AdministrationOperations({searchParams:requested}:{searchParams?:OperationsSearch}){
 // Keep the renderer stable while the shared Office guard suspends on Main.
 const searchParams=Promise.resolve((await requested)??{})
 return <OfficeAdminOperation render={()=>OperationsWorkspace({searchParams,workspace:'administration'})}/>
}
