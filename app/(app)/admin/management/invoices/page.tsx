import AdministrationModulePage from "@/app/(app)/portals/administration/modules/[slug]/page"

export const dynamic = "force-dynamic"

export default function Page({searchParams}:{searchParams?:Parameters<typeof AdministrationModulePage>[0]["searchParams"]}){
 return AdministrationModulePage({params:Promise.resolve({slug:"invoices"}),searchParams,adminTool:true})
}
