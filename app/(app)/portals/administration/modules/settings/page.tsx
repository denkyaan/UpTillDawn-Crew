import AdministrationModulePage from "../[slug]/page"
import AuditPage from "@/app/(app)/audit/page"
import {OfficeAdminOperation} from "@/components/administration/office-admin-operation"
import BillingProfile from '@/components/administration/billing-profile'

export const dynamic = "force-dynamic"

export default async function Page({searchParams}:{searchParams:Promise<{billing?:string;audit?:string;platform?:string;assetsPage?:string}>}){
 const params=await searchParams
 if(params.platform==="1")return <OfficeAdminOperation back="settings" render={async()=>{
  const {PlatformWorkspace}=await import('@/components/admin/platform-workspace')
  return <PlatformWorkspace workspace="administration" assetsPage={params.assetsPage}/>
 }}/>
 if(params.audit==="1")return <OfficeAdminOperation back="settings" render={AuditPage}/>
 let stage="workspace"
 let workspace:Awaited<ReturnType<typeof AdministrationModulePage>>
 let billing:Awaited<ReturnType<typeof BillingProfile>>
 try{
  workspace=await AdministrationModulePage({params:Promise.resolve({slug:"settings"})})
  stage="billing"
  billing=await BillingProfile({failed:params.billing==='error'})
 }catch(error){
  // Isolated CI only: error names/stacks identify the source of an unavailable
  // Settings page without exposing user data, provider secrets or the database.
  if(process.env.UPT_E2E_SESSION_BRIDGE==="1"){
   const diagnosis=error instanceof Error?error:{name:typeof error,message:"non-Error rejection",stack:""}
   console.error("UPT_SETTINGS_RENDER_FAILURE",stage,diagnosis.name,diagnosis.message,String(diagnosis.stack??"").split("\n").slice(0,7).join("\n"))
  }
  throw error
 }
 return <>{workspace}{billing}</>
}
