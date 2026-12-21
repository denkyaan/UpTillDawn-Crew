export const PWA_INSTALL_PROMPT_PENDING_KEY='upt-pwa-install-prompt-pending'
export const PWA_INSTALL_PROMPT_EVENT='uptilldawn-pwa-install-prompt-requested'

const dismissedKey='upt-pwa-install-dismissed'

export function isPwaInstallStorageChange(key:string|null){
  // localStorage.clear() emits a storage event without a specific key.
  return key===null||key===PWA_INSTALL_PROMPT_PENDING_KEY||key===dismissedKey
}
const fallback=new Map<string,string|null>()
const lastObserved=new Map<string,string|null>()

function storage(key:string,value?:string|null){
  if(typeof window==='undefined')return null
  try{
    if(value===undefined){
      if(fallback.has(key)){
        // Keep the user's choice while storage is blocked, then persist it
        // as soon as storage recovers.
        const buffered=fallback.get(key)??null
        storage(key,buffered)
        return buffered
      }
      const persisted=window.localStorage.getItem(key)
      lastObserved.set(key,persisted)
      return persisted
    }
    lastObserved.set(key,value)
    if(value===null)window.localStorage.removeItem(key)
    else window.localStorage.setItem(key,value)
    fallback.delete(key)
  }catch{
    // Losing storage after a successful read or write must not undo the
    // pending invitation (or the decision to dismiss it) in this tab.
    if(value===undefined)return lastObserved.get(key)??null
    fallback.set(key,value)
  }
  return null
}

export function readPwaInstallPrompt(){
  const pending=storage(PWA_INSTALL_PROMPT_PENDING_KEY)==='1'
  const raw=storage(dismissedKey)
  const remembered=Number(raw)
  // Only accept the exact decimal format written by the prompt. Alternative
  // numeric encodings and future timestamps must not mask a pending invitation.
  const dismissedAt=String(remembered)===raw&&Number.isSafeInteger(remembered)&&remembered>0&&remembered<=Date.now()?remembered:0
  return {pending,dismissedAt}
}

export function queuePwaInstallPrompt(){
  if(typeof window==='undefined')return
  storage(PWA_INSTALL_PROMPT_PENDING_KEY,'1')
  storage(dismissedKey,null)
  window.dispatchEvent(new Event(PWA_INSTALL_PROMPT_EVENT))
}

export function clearQueuedPwaInstallPrompt(installed=false){
  storage(PWA_INSTALL_PROMPT_PENDING_KEY,null)
  if(installed)storage(dismissedKey,null)
}

export function dismissPwaInstallPrompt(now=Date.now()){
  storage(dismissedKey,String(now))
  clearQueuedPwaInstallPrompt()
}

export function isInstalledPwa(){
  if(typeof window==="undefined")return false
  try{
    if(window.matchMedia?.("(display-mode: standalone)")?.matches===true)return true
  }catch{/* An unavailable media query should not mask the iOS signal. */}
  try{
    return (window.navigator as (Navigator&{standalone?:boolean})|undefined)?.standalone===true
  }catch{return false}
}
