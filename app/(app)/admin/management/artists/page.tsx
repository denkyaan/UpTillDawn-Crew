import AdministrationModulePage from "@/app/(app)/portals/administration/modules/[slug]/page"

export const dynamic = "force-dynamic"

export default function Page({searchParams}:{searchParams?:Promise<{event?:string;bookingPage?:string;followUpPage?:string}>}){
 return AdministrationModulePage({params:Promise.resolve({slug:"artists"}),searchParams,adminTool:true})
}
