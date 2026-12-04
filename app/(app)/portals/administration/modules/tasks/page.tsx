import AdminEventTasks from '@/app/(app)/admin/management/event-tasks/page'
import {OfficeAdminOperation} from '@/components/administration/office-admin-operation'
import {asOfficeEventTasks,officeEventTasksView} from '@/lib/event-tasks-workspace'
import AdministrationModulePage from "../[slug]/page"

export const dynamic = "force-dynamic"

export default async function Page({searchParams}:{searchParams:Promise<{page?:string;status?:string;case?:string;event?:string;view?:string}>}){
 const params=await searchParams
 if(params.view===officeEventTasksView)return <OfficeAdminOperation back="tasks" render={()=>AdminEventTasks({searchParams:Promise.resolve(asOfficeEventTasks(params))})}/>
 return AdministrationModulePage({params:Promise.resolve({slug:"tasks"}),searchParams})
}
