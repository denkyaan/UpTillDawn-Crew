import PromotionDisciplinePage from "@/app/(app)/portals/administration/promotion-discipline/page"

export const dynamic="force-dynamic"

// Reuse the audited moderation workflow without mounting Administration navigation.
type RouteProps=Pick<NonNullable<Parameters<typeof PromotionDisciplinePage>[0]>,"searchParams">
export default function Page({searchParams}:RouteProps){
 return <PromotionDisciplinePage entry="admin" searchParams={searchParams}/>
}
