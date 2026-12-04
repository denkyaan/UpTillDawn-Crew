"use client"

import {useEffect} from "react"

// React Router may commit the async source after native hash navigation.
export function ResponsibleNotificationFocus({anchor}:{anchor:string}) {
 useEffect(()=>{
  const item=document.getElementById(anchor)
  if(!item)return
  item.focus({preventScroll:true})
  item.scrollIntoView({block:"start"})
 },[anchor])
 return null
}
