import Finance from "@/app/(app)/portals/administration/finance/page"

export const dynamic = "force-dynamic"

export default function Page({searchParams}:{searchParams:Parameters<typeof Finance>[0]["searchParams"]}){
 return Finance({searchParams,adminTool:true})
}
