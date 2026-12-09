import CounterpartiesPage from "@/app/(app)/portals/administration/counterparties/page"

export const dynamic = "force-dynamic"

export default function Page({searchParams}:Parameters<typeof CounterpartiesPage>[0]){
 return CounterpartiesPage({searchParams,adminTool:true})
}
