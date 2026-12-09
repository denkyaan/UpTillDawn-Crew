const ADMINISTRATION='/portals/administration'
const PROMOTION='/portals/promotion'
const within=(pathname:string,portal:string)=>pathname===portal||pathname.startsWith(portal+'/')
export function isAdministrationWorkspace(pathname:string){
 return within(pathname,ADMINISTRATION)
}
export function isPromotionWorkspace(pathname:string){
 return within(pathname,PROMOTION)
}

/** Fallback chrome and offline status must use the same portal as the page. */
export function portalWorkspaceLinks(pathname:string){
 if(isAdministrationWorkspace(pathname))
  return {home:ADMINISTRATION,events:ADMINISTRATION+'/modules/events',chat:ADMINISTRATION+'/chat',sync:ADMINISTRATION+'/sync'}
 if(isPromotionWorkspace(pathname))
  return {home:PROMOTION,events:PROMOTION+'/tasks',chat:PROMOTION+'/chats',sync:PROMOTION+'/sync'}
 return {home:'/',events:'/events',chat:'/chat',sync:'/sync'}
}
