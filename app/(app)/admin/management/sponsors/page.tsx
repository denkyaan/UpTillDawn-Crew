import AdministrationModulePage from "@/app/(app)/portals/administration/modules/[slug]/page"

export const dynamic = "force-dynamic"

export default function Page(){
 return AdministrationModulePage({params:Promise.resolve({slug:"sponsors"}),adminTool:true})
}
