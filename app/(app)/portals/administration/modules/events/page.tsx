import {OfficeAdminOperation} from '@/components/administration/office-admin-operation'
import AdministrationModulePage from "../[slug]/page"

export const dynamic = "force-dynamic"

/** Preserve action deep links in the existing Events workspace. */
export default async function Page({searchParams}:{searchParams?:Promise<{create?:string;view?:string;event?:string;draft?:string}>}){
 const params=searchParams?await searchParams:{}
 if(params.view==='management')return <OfficeAdminOperation back="events" render={async()=>{
  const {default:ManagementPage}=await import('@/app/(app)/events/manager-page')
  return <ManagementPage searchParams={searchParams} workspace="administration"/>
 }}/>
 return AdministrationModulePage({params:Promise.resolve({slug:"events"}),searchParams})
}
