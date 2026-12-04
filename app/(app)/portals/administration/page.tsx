import {OfficeAdminOperation} from '@/components/administration/office-admin-operation'
import {officeDashboardSearch} from '@/lib/admin-dashboard-workspace'
import PortalPage from "../[portal]/page"

export const dynamic = "force-dynamic"

export default async function AdministrationHome({searchParams}:{searchParams?:Promise<{view?:string}>}={}){
 const params=searchParams?await searchParams:{}
 if(params.view==='operations')return <OfficeAdminOperation back="overview" render={async()=>{
  const {default:AdminDashboard}=await import('@/app/(app)/admin/page')
  return <AdminDashboard searchParams={Promise.resolve(officeDashboardSearch)}/>
 }}/>
 return PortalPage({params:Promise.resolve({portal:"administration"})})
}
