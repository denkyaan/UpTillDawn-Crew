'use client'

import {useEffect,useRef,type ReactNode} from 'react'

export function ChatFocusedMessage({id,title,sender,body,close,onClose,children}:{
 id:string;title:string;sender:string;body:string;close:string;onClose:()=>void;children?:ReactNode
}){
 const ref=useRef<HTMLElement>(null)
 useEffect(()=>{ref.current?.focus()},[id])
 return <aside ref={ref} tabIndex={-1} data-chat-focused-message aria-label={title} className="shrink-0 rounded-xl border border-violet-500 bg-card px-4 py-3 outline-none focus-visible:ring-2">
  <div className="flex items-start justify-between gap-2"><h2 className="font-bold">{title}</h2><button type="button" onClick={onClose} className="rounded border px-2 py-1 text-xs">{close}</button></div>
  <p className="text-xs text-muted-foreground">{sender}</p>
  <p data-no-translate className="max-h-44 overflow-y-auto whitespace-pre-wrap break-words py-2 text-sm">{body}</p>
  {children}
 </aside>
}
