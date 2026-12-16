'use client'

import {QR_LOGIN_RETURN,qrLoginReturn} from '@/lib/qr-login-continuity'
import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'

export function ReturnAfterLogin() {
  const pathname = usePathname()
  const router = useRouter()

  useEffect(() => {
    let target:string|null=null
    let qr:string|null=null
    try{
      target=window.sessionStorage.getItem('uptilldawn-return-after-login')
      if(target)window.sessionStorage.removeItem('uptilldawn-return-after-login')
      qr=qrLoginReturn(window.sessionStorage.getItem(QR_LOGIN_RETURN))
      window.sessionStorage.removeItem(QR_LOGIN_RETURN)
    }catch{/* The middleware's separate QR preference can still be available. */}
    try{
      const cookie=document.cookie.split(/;\s*/).find(value=>value.startsWith(QR_LOGIN_RETURN+'='))
      if(cookie){
        document.cookie=QR_LOGIN_RETURN+'=; Path=/; Max-Age=0; SameSite=Lax'
        if(!qr)qr=qrLoginReturn(decodeURIComponent(cookie.slice(QR_LOGIN_RETURN.length+1)))
      }
    }catch{/* Ignore unusable browser preferences. */}
    target=target??qr
    if(!target)return
    const currentPortal=pathname.startsWith('/portals/administration')?'/portals/administration':pathname.startsWith('/portals/promotion')?'/portals/promotion':null
    // Resolve and validate every saved destination, not only administration routes.
    // Reject encoded separators and control characters before client-side routing.
    if (!target.startsWith('/') || target.startsWith('//') || target.includes('\\') ||
        /[\u0000-\u001f\u007f]/.test(target) || /%2f|%5c/i.test(target)) return
    let destination:URL
    try { destination=new URL(target,window.location.origin) } catch { return }
    if(destination.origin!==window.location.origin)return
    const path=destination.pathname
    if(currentPortal && path!==currentPortal && !path.startsWith(currentPortal+'/'))return
    if(pathname!==path || destination.search || destination.hash)router.replace(path+destination.search+destination.hash)
  }, [pathname, router])

  return null
}
