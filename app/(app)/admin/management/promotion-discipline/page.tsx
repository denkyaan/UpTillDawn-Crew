import PromotionDisciplinePage from "@/app/(app)/portals/administration/promotion-discipline/page"

export const dynamic="force-dynamic"

// Reuse the audited moderation workflow without mounting Administration navigation.
export default function Page(){return <PromotionDisciplinePage entry="admin"/>}
