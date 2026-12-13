const routeFeatures=["events","operations","workplaces","inventory","guestlist","sales","briefings","tasks","chat","crew","incidents","exports","personnel","settings"] as const

export function featureForNotificationLink(link:string|null){
  if(!link)return null
  const feature=routeFeatures.find(key=>link.startsWith("/"+key))
  if(feature)return feature
  if(link.startsWith("/shifts"))return "workplaces"
  if(link.startsWith("/admin/platform")||link.startsWith("/control-center"))return "platform"
  if(link==="/"||link.startsWith("/admin"))return "overview"
  return null
}

export function featureForShellPath(pathname:string){
  const personalRoute=pathname.startsWith("/settings")||pathname.startsWith("/notifications")||pathname.startsWith("/portals")
  const routeFeature=featureForNotificationLink(pathname)
  return personalRoute?null:
    routeFeature==="platform"||routeFeature==="overview"&&pathname!=="/"&&pathname!=="/admin"?null:routeFeature
}
