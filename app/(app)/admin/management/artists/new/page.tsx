import NewArtistBooking from "@/app/(app)/portals/administration/modules/artists/new/page"

export const dynamic = "force-dynamic"

export default function Page({searchParams}:{searchParams?:Promise<{contract?:string;event?:string}>}){
 return NewArtistBooking({searchParams,adminTool:true})
}
