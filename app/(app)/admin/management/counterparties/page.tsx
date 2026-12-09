import CounterpartiesPage from "@/app/(app)/portals/administration/counterparties/page"

export const dynamic = "force-dynamic"

type RouteProps = Pick<Parameters<typeof CounterpartiesPage>[0], "searchParams">

export default function Page({searchParams}:RouteProps){
 return CounterpartiesPage({searchParams,adminTool:true})
}
