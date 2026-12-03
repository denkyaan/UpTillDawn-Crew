type RefreshEnvironment = {
 windowTarget: Pick<Window,"addEventListener"|"removeEventListener"|"setInterval"|"clearInterval">
 documentTarget: Pick<Document,"addEventListener"|"removeEventListener"|"visibilityState">
 isOnline: () => boolean
 now: () => number
}

const WorkplacePollMs=15_000
const MinRefreshGapMs=1_000

// The dashboard is already fetched on entry. Refresh again on the first useful
// foreground/reconnect signal instead of waiting for the next polling tick.
export function installWorkplaceRefresh(refresh:()=>void,environment:RefreshEnvironment={
 windowTarget:window,documentTarget:document,
 isOnline:()=>navigator.onLine,now:()=>performance.now(),
}){
 const {windowTarget,documentTarget,isOnline,now}=environment
 let disposed=false
 let lastAt=Number.NEGATIVE_INFINITY
 const requestRefresh=()=>{
  if(disposed||documentTarget.visibilityState!=="visible"||!isOnline())return
  const at=now()
  if(at-lastAt<MinRefreshGapMs)return
  lastAt=at
  refresh()
 }
 // Focus and visibility can both fire after reopening a tab or a mobile PWA.
 // Restore from the back-forward cache is another foreground entry point.
 const onPageShow=(event:PageTransitionEvent)=>{if(event.persisted)requestRefresh()}
 windowTarget.addEventListener("online",requestRefresh)
 windowTarget.addEventListener("focus",requestRefresh)
 windowTarget.addEventListener("pageshow",onPageShow)
 documentTarget.addEventListener("visibilitychange",requestRefresh)
 const timer=windowTarget.setInterval(requestRefresh,WorkplacePollMs)
 return ()=>{
  disposed=true
  windowTarget.clearInterval(timer)
  windowTarget.removeEventListener("online",requestRefresh)
  windowTarget.removeEventListener("focus",requestRefresh)
  windowTarget.removeEventListener("pageshow",onPageShow)
  documentTarget.removeEventListener("visibilitychange",requestRefresh)
 }
}
