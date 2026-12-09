import AdministrationModulePage from "@/app/(app)/portals/administration/modules/[slug]/page"

export const dynamic = "force-dynamic"

// Display only this allowlisted tool under the signed Admin shell.
export default function Page(){
 return AdministrationModulePage({params:Promise.resolve({slug:"automations"}),adminTool:true})
}
