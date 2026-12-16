"use client"

import Link from "next/link"
import type { ComponentProps } from "react"
import { useAdminSelection, type AdminSelection } from "@/lib/admin-selection-context"
import { adminSelectionFromLocation } from "@/lib/admin-selection"

export function ContextLink({
  href,
  context,
  children,
  ...props
}:Omit<ComponentProps<typeof Link>,"href"> & {href:string;context?:Partial<AdminSelection>}){
  const admin=useAdminSelection()
  const nextHref=admin.href(href,context||{})
  return <Link {...props} prefetch={props.prefetch ?? false} href={nextHref} onClick={event=>{
    props.onClick?.(event)
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||
       (props.target&&props.target!=="_self")||props.download!==undefined)return
    const destination=new URL(nextHref,window.location.href)
    if(destination.origin===window.location.origin)admin.setSelection(adminSelectionFromLocation(destination))
  }}>{children}</Link>
}
