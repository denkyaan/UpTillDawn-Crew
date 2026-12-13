import RostersPage,{type RosterSearchParams} from "@/app/(app)/portals/administration/rosters/page"

export const dynamic = "force-dynamic"

export default function Page({searchParams}:{searchParams?:RosterSearchParams}={}){
 return RostersPage({searchParams,workspace:"admin"})
}
