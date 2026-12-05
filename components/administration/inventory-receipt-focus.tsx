'use client'

import {useEffect} from 'react'

/** Main renders the signed panel asynchronously following SPA navigation. */
export function InventoryReceiptFocus(){
 useEffect(()=>{
  if(window.location.hash!=='#inventory-receipts')return
  const panel=document.getElementById('inventory-receipts')
  if(!panel)return
  panel.focus({preventScroll:true})
  panel.scrollIntoView({block:'start'})
 },[])
 return null
}
