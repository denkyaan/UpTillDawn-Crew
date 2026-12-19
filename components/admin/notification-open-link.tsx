"use client"

import Link from "next/link"
import type { ComponentProps } from "react"
import { adminSelectionFromLocation } from "@/lib/admin-selection"
import { useAdminSelection } from "@/lib/admin-selection-context"
import { useAuth } from "@/lib/providers"
import { usePathname } from "next/navigation"
import { administrationNotificationHref } from "@/lib/administration/navigation"

export function NotificationOpenLink({
  href,
  children,
  ...props
}:Omit<ComponentProps<typeof Link>,"href"> & {href:string}){
  const admin=useAdminSelection()
  const {isAdmin}=useAuth()
  const pathname=usePathname()
  const target=pathname.startsWith("/portals/administration/")?administrationNotificationHref(href):href
  if(!target)return null
  return <Link
    {...props}
    href={target}
    onClick={event=>{
      props.onClick?.(event)
      // Context belongs to the tab that actually follows the notification.
      if(!event.defaultPrevented&&isAdmin&&event.button===0&&!event.metaKey&&!event.ctrlKey&&
        !event.shiftKey&&!event.altKey&&(!props.target||props.target==="_self")&&props.download===undefined){
        const context=adminSelectionFromLocation(new URL(target,window.location.href))
        if(Object.values(context).some(Boolean))admin.setSelection(context)
      }
    }}
  >{children}</Link>
}
