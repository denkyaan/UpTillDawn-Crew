import AdministrationModulePage from "@/app/(app)/portals/administration/modules/[slug]/page"

export const dynamic = "force-dynamic"

// Keep payroll under the Admin shell, with the shared signed export workflow.
export default function Page({searchParams}:{searchParams?:Promise<{page?:string}>}){
 return AdministrationModulePage({params:Promise.resolve({slug:"staff"}),searchParams,adminTool:true})
}
