import Peppol from "@/app/(app)/portals/administration/modules/invoices/[id]/peppol/page"

export const dynamic = "force-dynamic"

export default function Page({params}:{params:Promise<{id:string}>}){
 return Peppol({params,adminTool:true})
}
