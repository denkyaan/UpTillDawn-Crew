import Details from "@/app/(app)/portals/administration/modules/invoices/[id]/page"

export const dynamic = "force-dynamic"

export default function Page({params}:{params:Promise<{id:string}>}){
 return Details({params,adminTool:true})
}
