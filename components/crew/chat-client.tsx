'use client'

import {browserTimeoutSignal} from '@/lib/browser-timeout-signal'
import {withRequestDeadline} from '@/lib/request-deadline'
/* eslint-disable @next/next/no-img-element */
// Regression contract: Enter = nieuwe regel · verzenden gebeurt met de knop.
import {useEffect,useMemo,useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
import {Bell,ChevronDown,FileText,MessageCirclePlus,Paperclip,Phone,Pin,Search,Send,Trash2,Users,X} from 'lucide-react'
import {createClient} from '@/lib/supabase/crew-client'
import {enqueueChatText,enqueueChatPhoto} from '@/lib/crew-queue'
import type {Database,Tables} from '@/types/crew-database'
import {liveTranslateText,type LiveTranslationLocale} from '@/lib/browser-live-translation'
import {chatTranslationKey,createChatTranslationQueue,rememberChatTranslation} from '@/lib/chat-translation-queue'
import {translateRuntimeUi,translateSystemMessage} from '@/lib/ui-translation-runtime'
import {ChatReplyPreview} from './chat-reply-preview'
import {ChatFocusedMessage} from './chat-focused-message'
import {usePrivateChatOpening} from './use-private-chat-opening'
import {confirmedChatReaders,type ChatReader} from '@/lib/chat-reader-receipts'
import {compareChatHistory,confirmedFocusedChatMessage,olderChatHistoryFilter} from '@/lib/chat-history-order'

type CrewMember=Database['public']['Functions']['upt_crew_directory']['Returns'][number]
type ChatPerson=Database['public']['Functions']['upt_chat_channel_people']['Returns'][number]
type ChatSummary=Database['public']['Functions']['upt_chat_channel_summaries']['Returns'][number]
type ChatPin=Database['public']['Functions']['upt_chat_pins']['Returns'][number]
type ChatSearchResult=Database['public']['Functions']['upt_search_chat_messages']['Returns'][number]
type PinIntent={messageId:string;pinned:boolean}
type PinRead={phase:'loading'|'ready'|'error';rows:ChatPin[];pending?:PinIntent;notice?:'confirmed'|'unchanged'}
type ChatMuteMode='all'|'mentions'|'muted'
type ChatMuteCheck={wanted:ChatMuteMode;phase:'pending'|'unconfirmed'|'unchanged'|'confirmed'}
const isChatMuteMode=(mode:unknown):mode is ChatMuteMode=>mode==='all'||mode==='mentions'||mode==='muted'
type Attachment={url:string;mimeType:string|null}
type ChannelCache={messages:Tables<'messages'>[];attachments:Record<string,Attachment[]>;replyTargets:Record<string,Tables<'messages'>>;hasMore:boolean}
type MentionState={start:number;end:number;query:string}
type ChatDraft={body?:string;replyId?:string|null;mentionIds?:string[]}
type ChatDraftFallback=Map<string,ChatDraft|null>
const chatDraftKey=(user:string,channel:string)=>`uptilldawn-chat-draft:${user}:${channel}`
function readChatDraft(fallback:ChatDraftFallback,key:string):ChatDraft{
 const remembered=fallback.get(key)
 if(remembered!==undefined)return remembered??{}
 try{return JSON.parse(window.localStorage.getItem(key)||'{}')??{}}
 catch{return {}}
}
function persistChatDraft(fallback:ChatDraftFallback,key:string,draft:ChatDraft|null){
 try{
  if(draft&&(draft.body?.trim()||draft.replyId||draft.mentionIds?.length))window.localStorage.setItem(key,JSON.stringify(draft))
  else window.localStorage.removeItem(key)
  fallback.delete(key)
 }catch{
  // Restrict fallback storage to this mounted session; even a stale
  // persisted draft must not reappear after a successful enqueue or clear.
  fallback.set(key,draft)
 }
}
const EMPTY_PEOPLE:ChatPerson[]=[]
const EMPTY_MESSAGES:Tables<'messages'>[]=[]
const ACCEPT='image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,application/pdf,text/plain,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

function ChannelAvatar({src,size='lg'}:{src?:string;size?:'sm'|'lg'}){
  const classes=size==='lg'?'h-11 w-11':'h-9 w-9'
  return <div className={`flex ${classes} shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted`}>
    {src?<img src={src} alt="" className="h-full w-full object-cover"/>:<Users className={size==='lg'?'h-5 w-5':'h-4 w-4'}/>}
  </div>
}

function AttachmentView({attachment,mine,uiLocale}:{attachment:Attachment;mine:boolean;uiLocale:LiveTranslationLocale}){
  if(!attachment.url)return <span role="status" className="mt-2 flex items-center gap-2 rounded-xl border border-amber-500/30 p-3 text-xs">{translateRuntimeUi('Bijlage wacht op veiligheidscontrole',uiLocale)}</span>
  if(attachment.mimeType?.startsWith('video/'))return <video src={attachment.url} controls playsInline className="mt-2 max-h-80 w-full rounded-xl border border-white/15 bg-black"/>
  if(attachment.mimeType?.startsWith('image/'))return <a href={attachment.url} target="_blank" rel="noreferrer" className="mt-2 block overflow-hidden rounded-xl border border-white/15"><img src={attachment.url} alt="Chatmedia" className="max-h-80 w-full object-contain bg-black/20"/></a>
  return <a href={attachment.url} target="_blank" rel="noreferrer" className={`mt-2 flex items-center gap-2 rounded-xl border p-3 text-sm font-bold ${mine?'border-white/20 bg-white/10':'bg-muted/50'}`}><FileText className="h-5 w-5 shrink-0"/><span>Document openen</span></a>
}

function escapeRegExp(value:string){return value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}
function normalizeText(value:string){return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('nl-BE').trim()}

function MentionedText({text,people,userId}:{text:string;people:CrewMember[];userId:string}){
  const entries=people.map(person=>({id:person.id,name:person.full_name?.trim()||''})).filter(entry=>entry.name).sort((a,b)=>b.name.length-a.name.length)
  if(!entries.length)return <>{text}</>
  const mentionMap=new Map(entries.map(entry=>[`@${entry.name.toLocaleLowerCase('nl-BE')}`,entry.id]))
  const pattern=new RegExp(`(@(?:${entries.map(entry=>escapeRegExp(entry.name)).join('|')}))`,'gi')
  return <>{text.split(pattern).map((part,index)=>{
    const mentionedId=mentionMap.get(part.toLocaleLowerCase('nl-BE'))
    if(!mentionedId)return <span key={index}>{part}</span>
    const mine=mentionedId===userId
    return <span key={index} className={mine?"rounded bg-amber-300 px-1 font-black text-black":"rounded bg-violet-500/15 px-0.5 font-bold text-violet-600 dark:text-violet-300"}>{part}</span>
  })}</>
}

function mentionIdsForText(text:string,people:ChatPerson[],userId:string){
  return people.filter(person=>person.id!==userId&&person.full_name?.trim()).filter(person=>{
    const pattern=new RegExp(`(^|\\s)@${escapeRegExp(person.full_name.trim())}(?=$|[\\s.,!?;:])`,'i')
    return pattern.test(text)
  }).map(person=>person.id)
}

function mergeMessages(...sets:Tables<'messages'>[][]){
  const byId=new Map<string,Tables<'messages'>>()
  for(const set of sets)for(const message of set)byId.set(message.id,message)
  return [...byId.values()].sort(compareChatHistory)
}

function detectMention(value:string,cursor:number):MentionState|null{
  const before=value.slice(0,cursor)
  const at=before.lastIndexOf('@')
  if(at<0)return null
  if(at>0&&/[A-Za-zÀ-ÿ0-9_]/.test(before[at-1]))return null
  const query=before.slice(at+1)
  if(query.includes('\n')||query.length>80||/[,:;!?()[\]{}]/.test(query))return null
  return {start:at,end:cursor,query}
}

export function ChatClient({channels,defaultChannelId,userId,crewDirectory,isAdmin,profilePhotoUrls,channelImages,privatePeerNames,privatePeerIds,initialChannelStates,focusMessageId,chatBasePath="/chat"}:{channels:Tables<'chat_channels'>[];defaultChannelId:string;userId:string;crewDirectory:CrewMember[];isAdmin:boolean;profilePhotoUrls:Record<string,string>;channelImages:Record<string,string>;privatePeerNames:Record<string,string>;privatePeerIds:Record<string,string>;initialChannelStates:Record<string,ChatSummary>;focusMessageId:string|null;chatBasePath?:string}){
  const router=useRouter()
  const [selected,setSelected]=useState(defaultChannelId||channels[0]?.id||'')
  const [cache,setCache]=useState<Record<string,ChannelCache>>({})
  const [body,setBody]=useState('')
  const [file,setFile]=useState<File|null>(null)
  const [fileKey,setFileKey]=useState(0)
  const [status,setStatus]=useState('')
  const [activityBusy,setBusy]=useState(false)
  const privateOpening=usePrivateChatOpening(userId+':'+chatBasePath)
  const busy=activityBusy||privateOpening.pending
  const sendInFlight=useRef(false)
  const [pickerOpen,setPickerOpen]=useState(false)
  const [privatePickerOpen,setPrivatePickerOpen]=useState(false)
  const [privateSearch,setPrivateSearch]=useState('')
  const [uiLocale,setUiLocale]=useState<LiveTranslationLocale>('nl')
  const [translations,setTranslations]=useState<Record<string,string>>({})
  const [translating,setTranslating]=useState<string|null>(null)
  const [originalMessages,setOriginalMessages]=useState<Record<string,boolean>>({})
  const translatedScopeRef=useRef("")
  const [replyTo,setReplyTo]=useState<Tables<'messages'>|null>(null)
  const [pendingDraftReplyId,setPendingDraftReplyId]=useState<string|null>(null)
  const [peopleByChannel,setPeopleByChannel]=useState<Record<string,ChatPerson[]>>({})
  const [mentionState,setMentionState]=useState<MentionState|null>(null)
  const [selectedMentionIds,setSelectedMentionIds]=useState<string[]>([])
  const [channelStates,setChannelStates]=useState<Record<string,ChatSummary>>(initialChannelStates)
  const [muteChecks,setMuteChecks]=useState<Record<string,ChatMuteCheck>>({})
  const [verifiedMuteModes,setVerifiedMuteModes]=useState<Record<string,ChatMuteMode>>({})
  const muteRequests=useRef(new Map<string,AbortController>())
  const muteRevision=useRef(0)
  useEffect(()=>{
    const requests=muteRequests.current
    return()=>{for(const request of requests.values())request.abort();requests.clear()}
  },[userId])
  const [pinReads,setPinReads]=useState<Record<string,PinRead>>({})
  const pinRequests=useRef(new Map<string,AbortController>())
  useEffect(()=>{
    const requests=pinRequests.current
    return()=>{for(const request of requests.values())request.abort();requests.clear()}
  },[userId])
  const [typingUsers,setTypingUsers]=useState<string[]>([])
  const [olderRead,setOlderRead]=useState<{scope:string;phase:"loading"|"failed"}|null>(null)
  const olderRequest=useRef<AbortController|null>(null)
  const searchToggle=useRef<HTMLButtonElement>(null)
  const pinsToggle=useRef<HTMLButtonElement>(null)
  const [searchOpen,setSearchOpen]=useState(false)
  const [searchQuery,setSearchQuery]=useState('')
  const [searchSender,setSearchSender]=useState('')
  const [searchAttachment,setSearchAttachment]=useState('')
  const [searchFrom,setSearchFrom]=useState('')
  const [searchTo,setSearchTo]=useState('')
  const [searchState,setSearchState]=useState<{scope:string;phase:'loading'|'ready'|'error';results:ChatSearchResult[]}|null>(null)
  const searchRequest=useRef<AbortController|null>(null)
  function clearSearch(){
    searchRequest.current?.abort()
    searchRequest.current=null
    setSearchState(null)
  }
  function toggleSearch(open:boolean){
    clearSearch()
    setSearchOpen(open)
  }
  const [pinsOpen,setPinsOpen]=useState(false)
  const [profileOpen,setProfileOpen]=useState(false)
  const [readerState,setReaderState]=useState<{scope:string;messageId:string;phase:'loading'|'ready'|'error';people:ChatReader[]}|null>(null)
  const readerRequest=useRef<AbortController|null>(null)
  const readerDialog=useRef<HTMLDialogElement|null>(null)
  function closeReaders(){
    readerDialog.current?.close()
    readerRequest.current?.abort()
    readerRequest.current=null
    setReaderState(null)
  }
  async function showReaders(messageId:string){
    readerRequest.current?.abort()
    const request=new AbortController()
    readerRequest.current=request
    const scope=translationScope
    setReaderState({scope,messageId,phase:'loading',people:[]})
    try{
      const {data,error}=await withRequestDeadline(8000,signal=>createClient()
        .rpc('upt_chat_message_readers' as never,{p_message:messageId} as never).abortSignal(signal),request.signal)
      const people=confirmedChatReaders(data,error)
      if(readerRequest.current===request)setReaderState({scope,messageId,phase:'ready',people})
    }catch{
      if(readerRequest.current===request)setReaderState({scope,messageId,phase:'error',people:[]})
    }finally{
      if(readerRequest.current===request)readerRequest.current=null
    }
  }
  const [highlightedMessageId,setHighlightedMessageId]=useState<string|null>(null)
  const [messageFocus,setMessageFocus]=useState<{scope:string;row:NonNullable<ReturnType<typeof confirmedFocusedChatMessage>>;attachments:Attachment[];returnTo:HTMLButtonElement|null}|null>(null)
  const [messageFocusRetry,setMessageFocusRetry]=useState<{scope:string;id:string;returnTo:HTMLButtonElement|null}|null>(null)
  const focusRequest=useRef<AbortController|null>(null)
  const unreadCutoffs=useRef<Record<string,string|null>>(Object.fromEntries(Object.entries(initialChannelStates).map(([id,state])=>[id,state.last_read_at||null])))
  const endRef=useRef<HTMLDivElement>(null)
  const messageListRef=useRef<HTMLDivElement>(null)
  const textareaRef=useRef<HTMLTextAreaElement>(null)
  const typingStopTimerRef=useRef<number|null>(null)
  const typingThrottleRef=useRef(0)
  const typingPresenceRef=useRef(new Map<string,{name:string;expires:number}>())
  const typingExpiryTimerRef=useRef<number|null>(null)
  const stateInFlightRef=useRef(false)
  const stateLastAttemptRef=useRef(0)
  const stateFailureRef=useRef(0)
  const readLastAttemptRef=useRef<Record<string,number>>({})
  const draftFilesRef=useRef(new Map<string,File|null>())
  const initialDraftLoadedRef=useRef(false)
  const draftFallbackRef=useRef<ChatDraftFallback>(new Map())
  const draftRevision=useRef({body:0,file:0,reply:0})


  const effectiveSelected=selected&&channels.some(channel=>channel.id===selected)?selected:defaultChannelId||channels[0]?.id||''
  const current=cache[effectiveSelected]||{messages:EMPTY_MESSAGES,attachments:{},replyTargets:{},hasMore:false}
  const translationScope=JSON.stringify([userId,effectiveSelected])
  const activeSearch=searchState?.scope===translationScope?searchState:null
  const searchBusy=activeSearch?.phase==='loading'
  const searchResults=activeSearch?.results??[]
  useEffect(()=>()=>{searchRequest.current?.abort();searchRequest.current=null},[translationScope])
  const loadingOlder=olderRead?.scope===translationScope&&olderRead.phase==="loading"
  const olderFailed=olderRead?.scope===translationScope&&olderRead.phase==="failed"
  useEffect(()=>()=>{olderRequest.current?.abort();olderRequest.current=null},[translationScope])
  const currentReaders=readerState?.scope===translationScope?readerState:null
  useEffect(()=>{
    return()=>{
      readerRequest.current?.abort()
      readerRequest.current=null
    }
  },[translationScope])
  const activeMessageFocus=messageFocus?.scope===translationScope?messageFocus:null
  const activeFocusRetry=messageFocusRetry?.scope===translationScope?messageFocusRetry:null
  useEffect(()=>()=>{focusRequest.current?.abort();focusRequest.current=null},[translationScope])
  const [translationQueue]=useState(()=>createChatTranslationQueue())
  const selectedChannel=channels.find(channel=>channel.id===effectiveSelected)
  const currentPeople=peopleByChannel[effectiveSelected]||EMPTY_PEOPLE

  useEffect(()=>{
    const read=()=>{
      const lang=document.documentElement.lang.split('-')[0] as LiveTranslationLocale
      if(['nl','fr','en','de'].includes(lang))setUiLocale(lang)
    }
    read()
    const listener=(event:Event)=>{
      const lang=(event as CustomEvent<string>).detail?.split('-')[0] as LiveTranslationLocale
      if(['nl','fr','en','de'].includes(lang)){setUiLocale(lang);setTranslations({})}
    }
    window.addEventListener('uptilldawn-language-applied',listener)
    return()=>window.removeEventListener('uptilldawn-language-applied',listener)
  },[])

  useEffect(()=>{
    if(!effectiveSelected)return
    const supabase=createClient()
    const channelId=effectiveSelected
    let alive=true,live=false,typingInFlight=false,typingLastAttempt=0,typingRetryAfter=0
    const visible=()=>document.visibilityState==='visible'&&navigator.onLine
    const showTyping=()=>{
      if(!alive)return
      const now=Date.now()
      for(const [id,entry] of typingPresenceRef.current){
        if(entry.expires<=now)typingPresenceRef.current.delete(id)
      }
      setTypingUsers([...typingPresenceRef.current.values()].map(entry=>entry.name))
      if(typingExpiryTimerRef.current!==null)window.clearTimeout(typingExpiryTimerRef.current)
      const next=[...typingPresenceRef.current.values()].map(entry=>entry.expires).sort((a,b)=>a-b)[0]
      typingExpiryTimerRef.current=next?window.setTimeout(showTyping,Math.max(50,next-now+50)):null
    }
    const loadTyping=async()=>{
      if(!alive||!visible()||typingInFlight||Date.now()<typingRetryAfter)return
      typingInFlight=true
      typingLastAttempt=Date.now()
      try{
        const {data,error}=await supabase.rpc('upt_chat_typing_users',{p_channel:channelId})
          .abortSignal(browserTimeoutSignal(7000))
        if(!alive)return
        if(error){typingRetryAfter=Date.now()+15_000;return}
        const entries=new Map<string,{name:string;expires:number}>()
        for(const entry of data||[]){
          if(entry.user_id!==userId&&entry.full_name)
            entries.set(entry.user_id,{name:entry.full_name,expires:Date.now()+4500})
        }
        typingPresenceRef.current=entries
        showTyping()
      }catch{typingRetryAfter=Date.now()+15_000}
      finally{typingInFlight=false}
    }
    const signal=supabase.channel('upt-chat-signal:'+channelId,{config:{private:true,broadcast:{self:false}}})
      .on('broadcast',{event:'typing'},({payload})=>{
        if(!alive||!visible())return
        const id=typeof payload?.user_id==='string'?payload.user_id:''
        if(!id||id===userId)return
        const person=crewDirectory.find(x=>x.id===id)
        const name=person?.full_name?.trim()||''
        if(payload.active===true&&name)typingPresenceRef.current.set(id,{name,expires:Date.now()+4500})
        else typingPresenceRef.current.delete(id)
        showTyping()
      })
      .on('broadcast',{event:'read'},()=>void refreshChannelStates(true))
      .subscribe(status=>{
        live=status==='SUBSCRIBED'
        if(live){void refreshChannelStates(true);void loadTyping()}
      })
    const summaries=supabase.channel('upt-chat-summary:'+userId)
      .on('postgres_changes',{event:'*',schema:'public',table:'messages'},
        ()=>void refreshChannelStates(true)).subscribe()
    void refreshChannelStates(true)
    void loadPins(channelId)
    void loadTyping()
    const fallback=window.setInterval(()=>{
      if(!visible())return
      void refreshChannelStates()
      if(Date.now()-typingLastAttempt>=(live?90_000:15_000))void loadTyping()
    },5000)
    const onVisibility=()=>{
      if(visible()){void refreshChannelStates(true);void loadTyping()}
      else{typingPresenceRef.current.clear();showTyping()}
    }
    document.addEventListener('visibilitychange',onVisibility)
    const readTimer=window.setTimeout(()=>void markCurrentRead(),450)
    return()=>{
      alive=false
      window.clearInterval(fallback)
      window.clearTimeout(readTimer)
      document.removeEventListener('visibilitychange',onVisibility)
      if(typingExpiryTimerRef.current!==null)window.clearTimeout(typingExpiryTimerRef.current)
      if(typingStopTimerRef.current!==null)window.clearTimeout(typingStopTimerRef.current)
      typingPresenceRef.current.clear()
      setTypingUsers([])
      void supabase.removeChannel(signal)
      void supabase.removeChannel(summaries)
      if(navigator.onLine)
        void supabase.rpc('upt_set_chat_typing',{p_channel:channelId,p_active:false}).abortSignal(browserTimeoutSignal(5000))
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[effectiveSelected])

  useEffect(()=>{
    if(initialDraftLoadedRef.current||!effectiveSelected)return
    initialDraftLoadedRef.current=true
    try{
      const stored=readChatDraft(draftFallbackRef.current,chatDraftKey(userId,effectiveSelected))
      const nextBody=stored.body||''
      const nextReplyId=stored.replyId||null
      const nextMentionIds=Array.isArray(stored.mentionIds)?stored.mentionIds.filter(id=>typeof id==='string'):[]
      queueMicrotask(()=>{
        setBody(nextBody)
        setSelectedMentionIds(nextMentionIds)
        if(nextReplyId)setPendingDraftReplyId(nextReplyId)
      })
    }catch{}
  },[effectiveSelected,userId])

  useEffect(()=>{
    if(!focusMessageId||!effectiveSelected||effectiveSelected!==defaultChannelId)return
    void ensureMessageVisible(focusMessageId)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[focusMessageId,effectiveSelected,defaultChannelId])

  useEffect(()=>{
    if(!effectiveSelected)return
    const s=createClient()
    let alive=true
    void s.rpc('upt_chat_channel_people',{p_channel:effectiveSelected}).then(({data})=>{
      if(alive)setPeopleByChannel(previous=>({...previous,[effectiveSelected]:(data||[]) as ChatPerson[]}))
    })
    return()=>{alive=false}
  },[effectiveSelected])

  useEffect(()=>{
    if(!effectiveSelected)return
    const db=createClient()
    const channelId=effectiveSelected
    const attachmentScope=new AbortController()
    let alive=true,inFlight=false,pending=false,live=false,lastAttempt=0
    let retryTimer:number|null=null
    const signedCache=new Map<string,{url:string;expires:number}>()
    const visible=()=>document.visibilityState==='visible'&&navigator.onLine
    function queueReload(delay:number){
      if(retryTimer!==null)return
      retryTimer=window.setTimeout(()=>{retryTimer=null;void load(true)},delay)
    }
    async function load(force=false){
      if(!alive||!visible())return
      if(inFlight){pending=true;return}
      const elapsed=Date.now()-lastAttempt
      if(elapsed<1200){queueReload(1200-elapsed);return}
      if(!force&&live&&elapsed<60_000)return
      inFlight=true;lastAttempt=Date.now()
      try{
        const {data,error}=await db.from('messages').select('*').eq('channel_id',channelId)
          .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100).abortSignal(browserTimeoutSignal(9000))
        if(!alive)return
        if(error||!Array.isArray(data)){setStatus('Berichten konden niet worden geladen.');return}
        const ordered=(data as Tables<'messages'>[]).reverse()
        const ids=ordered.map(message=>message.id)
        const idSet=new Set(ids)
        const missingReplyIds=[...new Set(ordered.map(message=>message.reply_to_message_id).filter((id):id is string=>Boolean(id)&&!idSet.has(id!)))]
        // Signed attachment URLs and optional replies cannot block confirmed text.
        setCache(previous=>{
          const prior=previous[channelId]
          const olderHistoryLoaded=Boolean(prior?.messages[0]&&ordered[0]&&compareChatHistory(prior.messages[0],ordered[0])<0)
          return {...previous,[channelId]:{
            messages:mergeMessages(prior?.messages||[],ordered),
            attachments:prior?.attachments||{},
            replyTargets:prior?.replyTargets||{},
            hasMore:olderHistoryLoaded&&prior?prior.hasMore:ordered.length===100,
          }}
        })
        if(!alive||(!ids.length&&!missingReplyIds.length))return
        const updateDetails=(details:Partial<Pick<ChannelCache,'attachments'|'replyTargets'>>)=>{
          if(!alive||attachmentScope.signal.aborted)return
          setCache(previous=>{
            const prior=previous[channelId]
            if(!prior)return previous
            return {...previous,[channelId]:{...prior,
              attachments:{...prior.attachments,...details.attachments},
              replyTargets:{...prior.replyTargets,...details.replyTargets},
            }}
          })
        }
        await Promise.all([
          missingReplyIds.length?withRequestDeadline(6000,async signal=>{
            const {data:replyRows,error}=await db.from('messages').select('*').in('id',missingReplyIds)
              .retry(false).abortSignal(signal)
            signal.throwIfAborted()
            if(error||!Array.isArray(replyRows))return
            const wanted=new Set(missingReplyIds)
            const replyTargets:Record<string,Tables<'messages'>>={}
            for(const row of replyRows)if(wanted.has(row.id))replyTargets[row.id]=row
            updateDetails({replyTargets})
          },attachmentScope.signal).catch(()=>undefined):undefined,
          ids.length?withRequestDeadline(6000,async signal=>{
            const {data:rows,error}=await db.from('message_attachments')
              .select('message_id,storage_path,mime_type').in('message_id',ids)
              .retry(false).abortSignal(signal)
            signal.throwIfAborted()
            if(error||!Array.isArray(rows))return
            const scopedRows=rows.filter(row=>idSet.has(row.message_id))
            const now=Date.now()
            for(const [path,entry] of signedCache)if(entry.expires<=now)signedCache.delete(path)
            const paths=[...new Set(scopedRows.map(row=>row.storage_path).filter((path):path is string=>Boolean(path)))]
            const unsigned=paths.filter(path=>!signedCache.has(path))
            for(let i=0;i<unsigned.length;i+=80){
              const paths=unsigned.slice(i,i+80)
              const wanted=new Set(paths)
              const {data:batch}=await db.storage.from('chat-attachments').createSignedUrls(paths,300)
              signal.throwIfAborted()
              for(const item of batch||[])
                if(!item.error&&item.path&&wanted.has(item.path)&&item.signedUrl)
                  signedCache.set(item.path,{url:item.signedUrl,expires:Date.now()+240_000})
            }
            const grouped:Record<string,Attachment[]>={}
            for(const row of scopedRows){
              const item=row.storage_path?signedCache.get(row.storage_path):null
              if(item)(grouped[row.message_id]||=[]).push({url:item.url,mimeType:row.mime_type})
            }
            updateDetails({attachments:grouped})
          },attachmentScope.signal).catch(()=>undefined):undefined,
        ])
      }catch{if(alive)setStatus('Berichten konden niet worden geladen.')}
      finally{
        inFlight=false
        if(alive&&pending){pending=false;queueReload(400)}
      }
    }
    void load(true)
    const channel=db.channel('crew-chat-'+channelId)
      .on('postgres_changes',{event:'*',schema:'public',table:'messages',filter:'channel_id=eq.'+channelId},
        ()=>{void load(true);void refreshChannelStates(true)})
      .subscribe(status=>{live=status==='SUBSCRIBED'})
    const timer=window.setInterval(()=>{
      if(visible()&&(!live||Date.now()-lastAttempt>=60_000))void load(true)
    },15_000)
    const onVisibility=()=>{if(visible())void load(true)}
    document.addEventListener('visibilitychange',onVisibility)
    return()=>{
      alive=false
      attachmentScope.abort()
      window.clearInterval(timer)
      if(retryTimer!==null)window.clearTimeout(retryTimer)
      document.removeEventListener('visibilitychange',onVisibility)
      void db.removeChannel(channel)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[effectiveSelected])

  useEffect(()=>{
    if(!effectiveSelected||!current.messages.length)return
    const timer=window.setTimeout(()=>void markCurrentRead(),350)
    return()=>window.clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[effectiveSelected,current.messages.length])

  useEffect(()=>{endRef.current?.scrollIntoView({block:'end'})},[effectiveSelected])

  const directory=useMemo(()=>new Map(crewDirectory.map(member=>[member.id,member])),[crewDirectory])
  const displayedMessageIds=useMemo(()=>new Set(current.messages.map(message=>message.id)),[current.messages])
  const messageLookup=useMemo(()=>{
    const map=new Map<string,Tables<'messages'>>()
    for(const message of current.messages)map.set(message.id,message)
    for(const message of Object.values(current.replyTargets))map.set(message.id,message)
    return map
  },[current.messages,current.replyTargets])

  useEffect(()=>{
    if(!initialDraftLoadedRef.current||!effectiveSelected)return
    const payload={body,replyId:replyTo?.id||pendingDraftReplyId||null,mentionIds:selectedMentionIds}
    persistChatDraft(draftFallbackRef.current,chatDraftKey(userId,effectiveSelected),payload)
  },[body,replyTo?.id,pendingDraftReplyId,selectedMentionIds,effectiveSelected,userId])

  useEffect(()=>{
    if(!pendingDraftReplyId)return
    const target=messageLookup.get(pendingDraftReplyId)
    if(target)queueMicrotask(()=>{setReplyTo(target);setPendingDraftReplyId(null)})
  },[messageLookup,pendingDraftReplyId])

  useEffect(()=>{
    if(!replyTo)return
    const refreshed=messageLookup.get(replyTo.id)
    if(refreshed&&refreshed!==replyTo)queueMicrotask(()=>setReplyTo(refreshed))
  },[messageLookup,replyTo])

  const mentionCandidates=useMemo(()=>{
    if(!mentionState)return []
    const query=normalizeText(mentionState.query)
    return currentPeople.filter(person=>{
      if(!query)return true
      const full=normalizeText(person.full_name||'')
      if(full.startsWith(query))return true
      if(!query.includes(' '))return full.split(/\s+/).some(part=>part.startsWith(query))
      return false
    })
  },[currentPeople,mentionState])

  const privateCandidates=useMemo(()=>{
    const query=normalizeText(privateSearch)
    return crewDirectory.filter(member=>member.id!==userId&&member.full_name?.trim()).filter(member=>{
      if(!query)return true
      const full=normalizeText(member.full_name||'')
      return full.startsWith(query)||full.split(/\s+/).some(part=>part.startsWith(query))
    })
  },[crewDirectory,privateSearch,userId])

  const channelName=(channel:Tables<'chat_channels'>)=>channel.kind==='private'
    ?(channel.name==='Up Till Dawn · persoonlijk'?'Up Till Dawn':privatePeerNames[channel.id]||translateRuntimeUi('Privéchat',uiLocale))
    :channel.kind==='organization'
      ?(channel.name==='Admin · Administratie'?(chatBasePath.startsWith('/portals/administration')?'Admin':'Administratie'):channel.name||'Algemene chat evenementen')
      :channel.kind==='workplace'?(channel.name||'Werkplekchat'):(channel.name||'Eventchat')
  const privateChannels=channels.filter(channel=>channel.kind==='private')
  const eventChannels=channels.filter(channel=>channel.kind==='event')
  const workplaceChannels=channels.filter(channel=>channel.kind==='workplace')
  const organizationChannels=channels.filter(channel=>channel.kind==='organization')

  function saveDraft(channelId:string){
    if(!channelId)return
    const payload={body,replyId:replyTo?.id||pendingDraftReplyId||null,mentionIds:selectedMentionIds}
    persistChatDraft(draftFallbackRef.current,chatDraftKey(userId,channelId),payload)
    draftFilesRef.current.set(channelId,file)
  }

  function restoreDraft(channelId:string){
    try{
      const stored=readChatDraft(draftFallbackRef.current,chatDraftKey(userId,channelId))
      setBody(stored.body||'')
      setSelectedMentionIds(Array.isArray(stored.mentionIds)?stored.mentionIds.filter(id=>typeof id==='string'):[])
      const restored=stored.replyId?messageLookup.get(stored.replyId)||null:null
      setReplyTo(restored)
      setPendingDraftReplyId(stored.replyId&&!restored?stored.replyId:null)
    }catch{setBody('');setReplyTo(null);setPendingDraftReplyId(null);setSelectedMentionIds([])}
    setFile(draftFilesRef.current.get(channelId)||null)
    setFileKey(key=>key+1)
  }

  function chooseChannel(id:string){
    if(sendInFlight.current)return
    saveDraft(effectiveSelected)
    focusRequest.current?.abort()
    setMessageFocus(null)
    setSelected(id)
    restoreDraft(id)
    setPickerOpen(false)
    privateOpening.cancel()
    setPrivatePickerOpen(false)
    setStatus('')
    setMentionState(null)
    toggleSearch(false)
    setPinsOpen(false)
    setProfileOpen(false)
  }

  function senderName(message:Pick<Tables<'messages'>,'sender_id'>){
    if(message.sender_id===null)return 'Up Till Dawn'
    if(message.sender_id===userId)return translateRuntimeUi('Jij',uiLocale)
    return directory.get(message.sender_id)?.full_name||translateRuntimeUi('Personeelslid',uiLocale)
  }

  function refreshMentionState(value:string,cursor:number){
    const next=detectMention(value,cursor)
    if(!next){setMentionState(null);return}
    const query=normalizeText(next.query)
    if(!query){setMentionState(next);return}
    const possible=currentPeople.some(person=>{
      const full=normalizeText(person.full_name||'')
      return full.startsWith(query)||(!query.includes(' ')&&full.split(/\s+/).some(part=>part.startsWith(query)))
    })
    setMentionState(possible?next:null)
  }

  function selectMention(person:ChatPerson){
    if(!mentionState)return
    const replacement=`@${person.full_name} `
    const next=body.slice(0,mentionState.start)+replacement+body.slice(mentionState.end)
    const cursor=mentionState.start+replacement.length
    draftRevision.current.body+=1
    setBody(next)
    setSelectedMentionIds(previous=>previous.includes(person.id)?previous:[...previous,person.id])
    setMentionState(null)
    requestAnimationFrame(()=>{
      textareaRef.current?.focus()
      textareaRef.current?.setSelectionRange(cursor,cursor)
    })
  }

  function scrollToMessage(id:string){
    document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)?.scrollIntoView({behavior:'smooth',block:'center'})
  }

  async function refreshChannelStates(force=false){
    if(stateInFlightRef.current||!navigator.onLine||document.visibilityState!=='visible')return
    const now=Date.now()
    const minDelay=stateFailureRef.current
      ?Math.min(60_000,5000*2**Math.min(4,stateFailureRef.current))
      :force?1200:45_000
    if(now-stateLastAttemptRef.current<minDelay)return
    stateInFlightRef.current=true
    stateLastAttemptRef.current=now
    const revision=muteRevision.current
    try{
      const {data,error}=await createClient().rpc('upt_chat_channel_summaries')
        .abortSignal(browserTimeoutSignal(8000))
      if(error||!data){stateFailureRef.current++;return}
      stateFailureRef.current=0
      setChannelStates(Object.fromEntries((data as ChatSummary[]).map(item=>[item.channel_id,item])))
      if(revision===muteRevision.current&&!muteRequests.current.size){
        setVerifiedMuteModes(previous=>{
          const next={...previous}
          for(const row of data)if(isChatMuteMode(row.mute_mode))delete next[JSON.stringify([userId,row.channel_id])]
          return next
        })
      }
    }catch{stateFailureRef.current++}
    finally{stateInFlightRef.current=false}
  }

  async function loadPins(channelId:string,intent?:PinIntent,submit=false){
    if(!channelId)return
    const scope=JSON.stringify([userId,channelId])
    if(pinRequests.current.has(scope))return
    const request=new AbortController()
    pinRequests.current.set(scope,request)
    setPinReads(previous=>({...previous,[scope]:{phase:'loading',rows:previous[scope]?.rows??[],pending:intent}}))
    try{
      const rows=await withRequestDeadline(8000,async signal=>{
        const s=createClient()
        if(intent&&submit)await Promise.resolve().then(()=>s.rpc('upt_toggle_chat_pin',{p_message:intent.messageId,p_pinned:intent.pinned})
          .retry(false).abortSignal(signal)).catch(()=>null)
        signal.throwIfAborted()
        const {data,error}=await s.rpc('upt_chat_pins',{p_channel:channelId}).retry(false).abortSignal(signal)
        if(error||!Array.isArray(data)||data.length>5||data.some(row=>!row||typeof row.message_id!=='string'||!row.message_id||
          (row.body!==null&&typeof row.body!=='string')||typeof row.pinned_at!=='string'||!Number.isFinite(Date.parse(row.pinned_at)))||
          new Set(data.map(row=>row.message_id)).size!==data.length)throw Error('CHAT_PINS_UNCONFIRMED')
        return data
      },request.signal)
      if(!request.signal.aborted){
        const notice=intent?(rows.some(row=>row.message_id===intent.messageId)===intent.pinned?'confirmed':'unchanged'):undefined
        setPinReads(previous=>({...previous,[scope]:{phase:'ready',rows,notice,pending:intent}}))
      }
    }catch{
      if(!request.signal.aborted)setPinReads(previous=>({...previous,[scope]:{phase:'error',rows:previous[scope]?.rows??[],pending:intent}}))
    }finally{if(pinRequests.current.get(scope)===request)pinRequests.current.delete(scope)}
  }

  function togglePin(messageId:string,pinned:boolean){
    if(activePins?.phase!=='ready')return
    void loadPins(effectiveSelected,{messageId,pinned},true)
  }

  async function markCurrentRead(){
    if(!effectiveSelected||!navigator.onLine||document.visibilityState!=='visible')return
    const nowMs=Date.now()
    if(nowMs-(readLastAttemptRef.current[effectiveSelected]||0)<1000)return
    readLastAttemptRef.current[effectiveSelected]=nowMs
    const s=createClient()
    const {error}=await s.rpc('upt_mark_chat_read',{p_channel:effectiveSelected})
      .abortSignal(browserTimeoutSignal(7000))
    if(error)return
    const now=new Date().toISOString()
    setChannelStates(previous=>{
      const currentState=previous[effectiveSelected]
      if(!currentState)return previous
      return {...previous,[effectiveSelected]:{...currentState,unread_count:0,mention_count:0,last_read_at:now}}
    })
    window.dispatchEvent(new Event('uptilldawn-chat-read'))
  }

  async function setTyping(active:boolean){
    if(!effectiveSelected||selectedChannel?.name==='Up Till Dawn · persoonlijk')return
    const now=Date.now()
    if(active&&now-typingThrottleRef.current<1200)return
    if(active)typingThrottleRef.current=now
    const s=createClient()
    void s.rpc('upt_set_chat_typing',{p_channel:effectiveSelected,p_active:active}).abortSignal(browserTimeoutSignal(6000))
    if(typingStopTimerRef.current)window.clearTimeout(typingStopTimerRef.current)
    if(active)typingStopTimerRef.current=window.setTimeout(()=>void setTyping(false),2500)
  }

  async function loadOlder(){
    if(!effectiveSelected||olderRequest.current||!current.hasMore||!current.messages.length)return
    const request=new AbortController()
    olderRequest.current=request
    setOlderRead({scope:translationScope,phase:"loading"})
    const list=messageListRef.current
    const previousHeight=list?.scrollHeight||0
    const oldest=current.messages[0]
    try{
      const {older,olderAttachments,olderReplies}=await withRequestDeadline(8500,async signal=>{
      const s=createClient()
      const {data,error}=await s.from('messages').select('*').eq('channel_id',effectiveSelected).or(olderChatHistoryFilter(oldest)).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100).abortSignal(signal)
      if(error||!Array.isArray(data))throw error||Error('CHAT_HISTORY_UNAVAILABLE')
      if(signal.aborted)throw signal.reason
      const older=(data as Tables<'messages'>[]).reverse()
      const ids=older.map(message=>message.id)
      const olderAttachments:Record<string,Attachment[]>={}
      const olderReplies:Record<string,Tables<'messages'>>={}
      if(ids.length){
        const {data:attachmentRows}=await s.from('message_attachments').select('message_id,storage_path,mime_type').in('message_id',ids).abortSignal(signal)
        if(signal.aborted)throw signal.reason
        const paths=[...new Set((attachmentRows||[]).map(row=>row.storage_path).filter((path):path is string=>Boolean(path)))]
        const byPath=new Map<string,string>()
        for(let i=0;i<paths.length;i+=80){
          const {data:batch}=await s.storage.from('chat-attachments').createSignedUrls(paths.slice(i,i+80),300)
          if(signal.aborted)throw signal.reason
          for(const item of batch||[])if(!item.error&&item.path&&item.signedUrl)byPath.set(item.path,item.signedUrl)
        }
        for(const row of attachmentRows||[]){
          const signedUrl=row.storage_path?byPath.get(row.storage_path):null
          if(signedUrl)(olderAttachments[row.message_id]||=[]).push({url:signedUrl,mimeType:row.mime_type})
        }
        const inBatch=new Set(ids)
        const replyIds=[...new Set(older.map(message=>message.reply_to_message_id).filter((id):id is string=>Boolean(id)&&!inBatch.has(id!)))]
        if(replyIds.length){
          const {data:replyRows}=await s.from('messages').select('*').in('id',replyIds).abortSignal(signal)
          if(signal.aborted)throw signal.reason
          for(const row of (replyRows||[]) as Tables<'messages'>[])olderReplies[row.id]=row
        }
      }
      return {older,olderAttachments,olderReplies}
      },request.signal)
      if(olderRequest.current!==request)return
      setOlderRead(null)
      setCache(previous=>{
        const existing=previous[effectiveSelected]||current
        return {...previous,[effectiveSelected]:{
          ...existing,
          messages:mergeMessages(older,existing.messages),
          attachments:{...olderAttachments,...existing.attachments},
          replyTargets:{...olderReplies,...existing.replyTargets},
          hasMore:older.length===100,
        }}
      })
      requestAnimationFrame(()=>{
        if(list===messageListRef.current&&list?.dataset.chatHistoryChannel===effectiveSelected)list.scrollTop=Math.max(0,list.scrollHeight-previousHeight)
      })
    }catch{
      if(olderRequest.current===request)setOlderRead({scope:translationScope,phase:"failed"})
    }finally{
      if(olderRequest.current===request)olderRequest.current=null
    }
  }

  async function ensureMessageVisible(messageId:string,returnTo:HTMLButtonElement|null=null){
    focusRequest.current?.abort()
    const request=new AbortController()
    focusRequest.current=request
    // Search results and pinned lists close after selection. Keep the
    // initiating control reachable while the original message is fetched.
    returnTo?.focus({preventScroll:true})
    setMessageFocus(null)
    setMessageFocusRetry(null)
    setStatus('')
    if(displayedMessageIds.has(messageId)){
      setHighlightedMessageId(messageId)
      requestAnimationFrame(()=>{if(!request.signal.aborted)scrollToMessage(messageId)})
      window.setTimeout(()=>setHighlightedMessageId(value=>value===messageId?null:value),2500)
      return
    }
    try{
      const focus=await withRequestDeadline(9000,async signal=>{
        const s=createClient()
        const {data,error}=await s.from('messages').select('id,channel_id,body,content,sender_id,moderated_at').eq('id',messageId).eq('channel_id',effectiveSelected).retry(false).abortSignal(signal).maybeSingle()
        if(signal.aborted)return null
        if(error)throw error
        const row=confirmedFocusedChatMessage(data,messageId,effectiveSelected)
        if(!row)return null
        const attachments:Attachment[]=[]
        if(!row.moderated_at){
          const {data:rows}=await s.from('message_attachments').select('storage_path,mime_type').eq('message_id',messageId).abortSignal(signal)
          const files=(rows||[]).filter((file):file is typeof file & {storage_path:string}=>Boolean(file.storage_path)).slice(0,20)
          if(files.length&&!signal.aborted){
            const {data:signed}=await s.storage.from('chat-attachments').createSignedUrls(files.map(file=>file.storage_path),300)
            const byPath=new Map((signed||[]).filter(file=>!file.error&&file.path&&file.signedUrl).map(file=>[file.path,file.signedUrl]))
            for(const file of files){
              const url=byPath.get(file.storage_path)
              if(url)attachments.push({url,mimeType:file.mime_type})
            }
          }
        }
        return {row,attachments}
      },request.signal)
      if(request.signal.aborted)return
      if(!focus){setStatus(translateRuntimeUi('Dit bericht is niet meer beschikbaar.',uiLocale));return}
      const {row,attachments}=focus
      setMessageFocus({scope:translationScope,row,attachments,returnTo})
    }catch{
      if(!request.signal.aborted)setMessageFocusRetry({scope:translationScope,id:messageId,returnTo})
    }finally{
      if(focusRequest.current===request)focusRequest.current=null
    }
  }

  async function runSearch(){
    if(!effectiveSelected||searchRequest.current)return
    const request=new AbortController()
    searchRequest.current=request
    const scope=translationScope
    setSearchState({scope,phase:'loading',results:[]})
    try{
      const {data,error}=await withRequestDeadline(8000,signal=>createClient().rpc('upt_search_chat_messages',{
        p_channel:effectiveSelected,
        p_query:searchQuery.trim()||undefined,
        p_sender:searchSender||undefined,
        p_attachment_kind:searchAttachment||undefined,
        p_from:searchFrom?new Date(`${searchFrom}T00:00:00`).toISOString():undefined,
        p_to:searchTo?new Date(`${searchTo}T23:59:59.999`).toISOString():undefined,
        p_limit:50,
      }).retry(false).abortSignal(signal),request.signal)
      if(error||!Array.isArray(data)||data.some(row=>!row||typeof row.id!=='string'||!row.id||
        (row.body!==null&&typeof row.body!=='string')||
        typeof row.created_at!=='string'||!Number.isFinite(Date.parse(row.created_at))||
        (row.sender_id!==null&&typeof row.sender_id!=='string'))||
        new Set(data.map(row=>row.id)).size!==data.length)throw Error('CHAT_SEARCH_UNCONFIRMED')
      if(searchRequest.current===request)setSearchState({scope,phase:'ready',results:data})
    }catch{
      if(searchRequest.current===request)setSearchState({scope,phase:'error',results:[]})
    }finally{
      if(searchRequest.current===request)searchRequest.current=null
    }
  }


  async function checkMuteMode(wanted:string,submit:boolean){
    const channelId=effectiveSelected,scope=translationScope
    if(!channelId||!isChatMuteMode(wanted)||muteRequests.current.has(scope))return
    const request=new AbortController()
    muteRequests.current.set(scope,request)
    muteRevision.current++
    const setCheck=(phase:ChatMuteCheck['phase'])=>setMuteChecks(previous=>({...previous,[scope]:{wanted,phase}}))
    setCheck('pending')
    try{
      const confirmed=await withRequestDeadline(8000,async signal=>{
        const s=createClient()
        if(submit)await Promise.resolve().then(()=>s.rpc('upt_set_chat_mute',{p_channel:channelId,p_mode:wanted}).retry(false).abortSignal(signal)).catch(()=>null)
        signal.throwIfAborted()
        const {data,error}=await s.rpc('upt_chat_channel_summaries').select('channel_id,mute_mode')
          .eq('channel_id',channelId).retry(false).abortSignal(signal)
        if(error||!Array.isArray(data)||data.length!==1||data[0]?.channel_id!==channelId||!isChatMuteMode(data[0].mute_mode))
          throw Error('CHAT_NOTIFICATION_SETTING_UNCONFIRMED')
        return data[0].mute_mode
      },request.signal)
      if(!request.signal.aborted){
        setVerifiedMuteModes(previous=>({...previous,[scope]:confirmed}))
        setCheck(confirmed===wanted?'confirmed':'unchanged')
      }
    }catch{if(!request.signal.aborted)setCheck('unconfirmed')}
    finally{if(muteRequests.current.get(scope)===request){muteRevision.current++;muteRequests.current.delete(scope)}}
  }

  const scopedLocale=JSON.stringify([translationScope,uiLocale])
  useEffect(()=>{
    translatedScopeRef.current=scopedLocale
    return()=>{
      translatedScopeRef.current=''
      translationQueue.resetScope()
    }
  },[scopedLocale,translationQueue])

  async function translateMessage(messageId:string,text:string,cached:string|undefined){
    const originalKey=JSON.stringify([translationScope,messageId])
    setOriginalMessages(previous=>rememberChatTranslation(previous,originalKey,false))
    if(cached!==undefined||!text.trim()||translating)return
    const key=chatTranslationKey(translationScope,uiLocale,messageId,text)
    setTranslating(key)
    setStatus('')
    try{
      const translated=await translationQueue.manual({key,run:signal=>liveTranslateText(text,uiLocale,signal),done:()=>{}})
      if(translatedScopeRef.current===scopedLocale)setTranslations(previous=>rememberChatTranslation(previous,key,translated))
    }catch(error){
      if(translatedScopeRef.current===scopedLocale)setStatus(translateRuntimeUi(
        error instanceof Error&&error.message==='LIVE_TRANSLATION_UNAVAILABLE'
          ?'Live chatvertaling is niet beschikbaar op dit toestel.':'Bericht kon niet worden vertaald.',uiLocale))
    }finally{setTranslating(currentKey=>currentKey===key?null:currentKey)}
  }

  useEffect(()=>{
    translationQueue.replaceAutomatic(current.messages.slice(-20).flatMap(message=>{
      const text=message.body
      if(message.sender_id===null||message.sender_id===userId||message.moderated_at||!text?.trim()
        ||originalMessages[JSON.stringify([translationScope,message.id])])return []
      const key=chatTranslationKey(translationScope,uiLocale,message.id,text)
      return [{key,run:signal=>liveTranslateText(text,uiLocale,signal),done:(translated:string)=>{
        if(translatedScopeRef.current===scopedLocale)setTranslations(previous=>
          previous[key]===translated?previous:rememberChatTranslation(previous,key,translated))
      }}]
    }))
  },[current.messages,originalMessages,scopedLocale,translationQueue,translationScope,uiLocale,userId])

  async function sendMessage(){
    const trimmed=body.trim()
    if(sendInFlight.current||busy||!effectiveSelected||(!trimmed&&!file))return
    const submitted={...draftRevision.current}
    sendInFlight.current=true
    setBusy(true)
    setStatus(translateRuntimeUi('Verzenden…',uiLocale))
    try{
      const replyId=replyTo?.id||null
      const presentMentionIds=new Set(mentionIdsForText(trimmed,currentPeople,userId))
      const mentionIds=selectedMentionIds.filter(id=>presentMentionIds.has(id))
      const confirmed=file
        ?(await enqueueChatPhoto(userId,effectiveSelected,trimmed,file,replyId,mentionIds)).confirmed
        :await enqueueChatText(userId,{channel_id:effectiveSelected,body:trimmed,reply_to_message_id:replyId,mention_ids:mentionIds})
      setStatus(translateRuntimeUi(confirmed?(file?'Bestand verzonden.':'Verzonden.'):'Bericht staat in de wachtrij.',uiLocale))
      // Only clear the submitted values. Edits made while the queue was
      // saving belong to the next message, even if they repeat the same text.
      const current=draftRevision.current
      const sameText=submitted.body===current.body
      const sameFile=submitted.file===current.file
      const sameReply=submitted.reply===current.reply
      if(sameText){
        setBody('')
        setMentionState(null)
        setSelectedMentionIds([])
        void setTyping(false)
      }
      if(sameFile){
        if(file){setFile(null);setFileKey(key=>key+1)}
        draftFilesRef.current.delete(effectiveSelected)
      }
      if(sameReply){
        setReplyTo(null)
        setPendingDraftReplyId(null)
      }
      if(sameText&&sameFile&&sameReply)persistChatDraft(draftFallbackRef.current,chatDraftKey(userId,effectiveSelected),null)
      window.setTimeout(()=>void markCurrentRead(),250)
    }catch(error){
      const message=error instanceof Error?error.message:String(error||'')
      setStatus(message.includes('UPLOAD_LOCAL_FILE_EMPTY')
        ?'Het lokaal bewaarde bestand bevat geen leesbare gegevens meer. Verwijder deze wachtrij-upload en selecteer het originele bestand opnieuw.'
        :message.startsWith('UPLOAD_SYNC_FAILED:')
          ?`Bestand kon niet naar de server worden verzonden: ${message.slice('UPLOAD_SYNC_FAILED:'.length)}`
          :message==='UPLOAD_SESSION_MISMATCH'
            ?'Je sessie is gewijzigd. Meld opnieuw aan voordat je het bestand opnieuw verzendt.'
            :message.startsWith('OFFLINE_QUEUE_DATABASE_')
              ?translateRuntimeUi('Bericht kon niet worden bewaard.',uiLocale)
              :message||'Bericht kon niet worden bewaard.')
      console.error('[chat-upload]',error)
    }finally{sendInFlight.current=false;setBusy(false)}
  }

  async function startPrivateChat(peerId:string){
    if(busy)return
    await privateOpening.open(signal=>createClient().rpc('upt_create_private_chat',{p_user:peerId}).abortSignal(signal),{
      start:()=>setStatus(''),
      opened:channel=>{
        setPrivatePickerOpen(false)
        setPrivateSearch('')
        router.push(`${chatBasePath}${chatBasePath.includes("?")?"&":"?"}channel=${encodeURIComponent(channel)}`)
        router.refresh()
      },
      failed:()=>setStatus(translateRuntimeUi('Privéchat kon niet worden gestart.',uiLocale)),
    })
  }

  async function deletePrivateChat(){
    if(busy||!selectedChannel||selectedChannel.kind!=='private'||selectedChannel.name==='Up Till Dawn · persoonlijk')return
    const confirmed=window.confirm(translateRuntimeUi('Deze privéchat verwijderen? Het volledige gesprek wordt voor beide deelnemers verwijderd. Berichten kunnen niet afzonderlijk worden verwijderd.',uiLocale))
    if(!confirmed)return
    setBusy(true)
    setStatus('')
    try{
      const s=createClient()
      const {error}=await s.rpc('upt_delete_private_chat',{p_channel:selectedChannel.id})
      if(error)throw error
      router.push(chatBasePath)
      router.refresh()
    }catch{
      setStatus('Privéchat kon niet worden verwijderd.')
    }finally{setBusy(false)}
  }

  async function moderate(messageId:string){
    const reason=window.prompt('Reden voor moderatie (wordt geaudit):')?.trim()
    if(!reason||busy)return
    setBusy(true)
    try{
      const s=createClient()
      const {error}=await s.rpc('upt_moderate_message',{p_message:messageId,p_reason:reason})
      if(error)throw error
      setStatus('Bericht gemodereerd.')
    }catch{setStatus('Moderatie mislukt.')}
    finally{setBusy(false)}
  }

  const currentState=channelStates[effectiveSelected]
  const muteCheck=muteChecks[translationScope]
  const verifiedMuteMode=verifiedMuteModes[translationScope]??currentState?.mute_mode??'mentions'
  const activePins=pinReads[translationScope]
  const currentPins=activePins?.rows??[]
  const pinnedIds=new Set(currentPins.map(pin=>pin.message_id))
  const privatePeerId=selectedChannel?.kind==='private'&&selectedChannel.name!=='Up Till Dawn · persoonlijk'?privatePeerIds[selectedChannel.id]:undefined
  const privatePeer=privatePeerId?directory.get(privatePeerId):undefined
  const unreadCutoff=unreadCutoffs.current[effectiveSelected]
  const firstUnreadId=unreadCutoff?current.messages.find(message=>message.sender_id!==userId&&Date.parse(message.created_at)>Date.parse(unreadCutoff))?.id:null

  if(!selectedChannel)return <section className="rounded-2xl border p-6"><h1 className="text-2xl font-black">Chat</h1><p className="mt-2 text-muted-foreground">Er zijn momenteel geen beschikbare chats.</p></section>

  const receiptLabel=translateRuntimeUi('Gelezen door',uiLocale)
  const receiptCopy={
    nl:{empty:'Nog niet gelezen',failed:'Leesbevestigingen konden niet worden geladen.',retry:'Opnieuw proberen'},
    fr:{empty:'Pas encore lu',failed:'Impossible de charger les confirmations de lecture.',retry:'Réessayer'},
    en:{empty:'Not read yet',failed:'Could not load read receipts.',retry:'Try again'},
    de:{empty:'Noch nicht gelesen',failed:'Lesebestätigungen konnten nicht geladen werden.',retry:'Erneut versuchen'},
  }[uiLocale]
  const pinCopy={
    nl:{load:'Vastgepinde berichten konden niet worden geladen.',check:'Pinwijziging niet bevestigd.',unchanged:'Pin niet gewijzigd.'},
    fr:{load:'Impossible de charger les messages épinglés.',check:'Modification de l’épinglage non confirmée.',unchanged:'Épinglage inchangé.'},
    en:{load:'Pinned messages could not be loaded.',check:'Pin change not confirmed.',unchanged:'Pin unchanged.'},
    de:{load:'Angeheftete Nachrichten konnten nicht geladen werden.',check:'Änderung der Anheftung nicht bestätigt.',unchanged:'Anheftung unverändert.'},
  }[uiLocale]
  return <>{currentReaders&&<dialog ref={node=>{readerDialog.current=node;if(node&&!node.open)node.showModal()}} onCancel={event=>{event.preventDefault();closeReaders()}} aria-label={receiptLabel} className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none items-end justify-center bg-black/60 p-4 text-foreground open:flex backdrop:bg-transparent sm:items-center"><div className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl border bg-background p-5 shadow-xl"><div className="mb-4 flex items-center justify-between"><h2 className="font-bold">{receiptLabel}</h2><button type="button" onClick={closeReaders} aria-label={translateRuntimeUi("Sluiten",uiLocale)}><X className="h-5 w-5"/></button></div>{currentReaders.phase==='loading'?<p role="status" className="text-sm text-muted-foreground">…</p>:currentReaders.phase==='error'?<div data-no-translate className="space-y-2"><p role="alert" className="text-sm text-muted-foreground">{receiptCopy.failed}</p><button type="button" className="rounded-xl border px-3 py-2 text-sm" onClick={()=>{readerDialog.current?.querySelector("button")?.focus();void showReaders(currentReaders.messageId)}}>{receiptCopy.retry}</button></div>:currentReaders.people.length?currentReaders.people.map(person=><div key={person.user_id} className="flex items-center gap-3 border-t py-3"><ChannelAvatar src={profilePhotoUrls[person.user_id]} size="sm"/><span className="font-medium">{person.full_name}</span></div>):<p className="text-sm text-muted-foreground">{receiptCopy.empty}</p>}</div></dialog>}<section className="relative flex min-h-[calc(100dvh-9rem)] flex-col overflow-hidden bg-background md:min-h-[70vh] md:rounded-3xl md:border">
    <header className="sticky top-0 z-30 border-b bg-background/95 px-3 py-3 backdrop-blur md:px-4">
      <div className="flex items-center gap-2">
        <button type="button" onClick={()=>setPickerOpen(open=>!open)} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-1 text-left hover:bg-muted/60">
          <ChannelAvatar src={channelImages[selectedChannel.id]}/>
          <div className="min-w-0 flex-1"><p className="truncate text-base font-black">{channelName(selectedChannel)}</p><p className="text-xs text-muted-foreground">{translateRuntimeUi('Tik om van chat te wisselen',uiLocale)}</p></div>
          <ChevronDown className={`h-5 w-5 shrink-0 ${pickerOpen?'rotate-180':''}`}/>
        </button>
        <button type="button" onClick={()=>{if(privatePickerOpen)privateOpening.cancel();setPrivatePickerOpen(!privatePickerOpen);setPickerOpen(false)}} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border bg-card" aria-label={translateRuntimeUi('Nieuwe privéchat',uiLocale)} title={translateRuntimeUi('Nieuwe privéchat',uiLocale)}><MessageCirclePlus className="h-5 w-5"/></button>
        {selectedChannel.kind==='private'&&selectedChannel.name!=='Up Till Dawn · persoonlijk'&&<button type="button" disabled={busy} onClick={()=>void deletePrivateChat()} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border bg-card" aria-label={translateRuntimeUi('Privéchat verwijderen',uiLocale)} title={translateRuntimeUi('Privéchat verwijderen',uiLocale)}><Trash2 className="h-5 w-5"/></button>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        {typingUsers.length>0&&<span className="mr-auto min-w-0 truncate font-semibold text-violet-600 dark:text-violet-300">{typingUsers.length===1?`${typingUsers[0]} ${translateRuntimeUi('typt…',uiLocale)}`:`${typingUsers.slice(0,2).join(', ')} ${translateRuntimeUi('typen…',uiLocale)}`}</span>}
        {!typingUsers.length&&<span className="mr-auto"/>}
        <label className="flex items-center gap-1 rounded-lg border bg-card px-2 py-1.5" title={translateRuntimeUi('Meldingen voor deze chat',uiLocale)}>
          <Bell className="h-3.5 w-3.5"/>
          <select aria-label={translateRuntimeUi('Meldingen voor deze chat',uiLocale)} disabled={selectedChannel.name==='Up Till Dawn · persoonlijk'||muteCheck?.phase==='pending'||muteCheck?.phase==='unconfirmed'} value={selectedChannel.name==='Up Till Dawn · persoonlijk'?'all':verifiedMuteMode} onChange={event=>void checkMuteMode(event.target.value,true)} className="max-w-[11rem] bg-transparent text-[11px] outline-none">
            <option value="all">{translateRuntimeUi('Alle berichten',uiLocale)}</option>
            <option value="mentions">{translateRuntimeUi('Alleen @mentions en antwoorden',uiLocale)}</option>
            <option value="muted">{translateRuntimeUi('Gedempt',uiLocale)}</option>
          </select>
        </label>
        <button ref={searchToggle} type="button" onClick={()=>{toggleSearch(!searchOpen);setPinsOpen(false);setProfileOpen(false)}} className="rounded-lg border bg-card p-2" aria-label={translateRuntimeUi('Zoeken in chat',uiLocale)} title={translateRuntimeUi('Zoeken in chat',uiLocale)}><Search className="h-4 w-4"/></button>
        <button ref={pinsToggle} type="button" onClick={()=>{setPinsOpen(open=>!open);toggleSearch(false);setProfileOpen(false);if(!pinsOpen&&activePins?.phase!=='error')void loadPins(effectiveSelected)}} className="relative rounded-lg border bg-card p-2" aria-label={translateRuntimeUi('Vastgepind',uiLocale)} title={translateRuntimeUi('Vastgepind',uiLocale)}><Pin className="h-4 w-4"/>{currentPins.length>0&&<span className="absolute -right-1.5 -top-1.5 rounded-full bg-violet-600 px-1 text-[9px] font-black text-white">{currentPins.length}</span>}</button>
        {privatePeer&&<button type="button" onClick={()=>{setProfileOpen(open=>!open);toggleSearch(false);setPinsOpen(false)}} className="rounded-lg border bg-card p-2" aria-label={translateRuntimeUi('Contact',uiLocale)} title={translateRuntimeUi('Contact',uiLocale)}><Phone className="h-4 w-4"/></button>}
      </div>
      {profileOpen&&privatePeer&&<div className="mt-3 rounded-2xl border bg-card p-3 shadow-sm">
        <div className="flex items-center gap-3"><ChannelAvatar src={profilePhotoUrls[privatePeer.id]}/><div className="min-w-0"><p className="truncate font-black">{privatePeer.full_name}</p><p className="text-xs text-muted-foreground">{privatePeer.phone_number||translateRuntimeUi('Geen telefoonnummer beschikbaar.',uiLocale)}</p></div></div>
      </div>}
      {muteCheck?.phase==='unconfirmed'&&<div className="mt-2 flex flex-wrap items-center gap-2 text-xs"><p role="alert">{translateRuntimeUi('Meldingsinstelling niet bevestigd.',uiLocale)}</p><button type="button" className="rounded-lg border px-2 py-1" onClick={()=>void checkMuteMode(muteCheck.wanted,false)}>{translateRuntimeUi('Opnieuw controleren',uiLocale)}</button></div>}
      {muteCheck&&muteCheck.phase!=='unconfirmed'&&<p role="status" className="mt-2 text-xs text-muted-foreground">{translateRuntimeUi(muteCheck.phase==='confirmed'?'Meldingen bijgewerkt.':muteCheck.phase==='unchanged'?'Meldingsinstelling niet gewijzigd.':'Meldingsinstelling controleren…',uiLocale)}</p>}
      {activePins?.phase==='error'&&(pinsOpen||activePins.pending||currentState?.can_pin)&&<div className="mt-2 flex flex-wrap items-center gap-2 text-xs"><p role="alert">{activePins.pending?pinCopy.check:pinCopy.load}</p><button type="button" className="rounded-lg border px-2 py-1" onClick={()=>void loadPins(effectiveSelected,activePins.pending)}>{translateRuntimeUi('Opnieuw controleren',uiLocale)}</button></div>}
      {activePins?.notice&&<p role="status" className="mt-2 text-xs text-muted-foreground">{activePins.notice==='unchanged'?pinCopy.unchanged:translateRuntimeUi(activePins.pending?.pinned?'Bericht vastgepind.':'Pin verwijderd.',uiLocale)}</p>}
      {pinsOpen&&<div className="mt-3 max-h-56 overflow-y-auto rounded-2xl border bg-card p-2 shadow-sm">
        <p className="px-2 py-1 text-xs font-black">{translateRuntimeUi('Vastgepind',uiLocale)}{activePins?.phase==='ready'?` · ${currentPins.length}/5`:''}</p>
        {currentPins.length?currentPins.map(pin=><button key={pin.message_id} type="button" onClick={()=>{void ensureMessageVisible(pin.message_id,pinsToggle.current);setPinsOpen(false)}} className="block w-full rounded-xl px-3 py-2 text-left hover:bg-muted">
          <span className="block truncate text-sm font-semibold">{pin.body||translateRuntimeUi('Bestand',uiLocale)}</span>
          <span className="text-[10px] text-muted-foreground">{new Date(pin.pinned_at).toLocaleString()}</span>
        </button>):activePins?.phase==='ready'?<p className="px-3 py-4 text-sm text-muted-foreground">{translateRuntimeUi('Geen vastgepinde berichten.',uiLocale)}</p>:activePins?.phase==='loading'?<p role="status" className="px-3 py-4 text-sm text-muted-foreground">…</p>:null}
      </div>}
      {searchOpen&&<div className="mt-3 rounded-2xl border bg-card p-3 shadow-sm">
        <div className="grid gap-2 sm:grid-cols-2">
          <input value={searchQuery} onChange={event=>{clearSearch();setSearchQuery(event.target.value)}} placeholder={translateRuntimeUi('Zoek in chat…',uiLocale)} className="rounded-xl border bg-background px-3 py-2 text-sm sm:col-span-2"/>
          <select value={searchSender} onChange={event=>{clearSearch();setSearchSender(event.target.value)}} className="rounded-xl border bg-background px-3 py-2 text-sm"><option value="">{translateRuntimeUi('Iedereen',uiLocale)}</option>{currentPeople.map(person=><option key={person.id} value={person.id}>{person.full_name}</option>)}</select>
          <select value={searchAttachment} onChange={event=>{clearSearch();setSearchAttachment(event.target.value)}} className="rounded-xl border bg-background px-3 py-2 text-sm"><option value="">{translateRuntimeUi('Alle berichten',uiLocale)}</option><option value="any">{translateRuntimeUi('Elke bijlage',uiLocale)}</option><option value="media">{translateRuntimeUi('Afbeeldingen/video',uiLocale)}</option><option value="file">{translateRuntimeUi('Documenten',uiLocale)}</option></select>
          <label className="text-[11px] text-muted-foreground">{translateRuntimeUi('Van datum',uiLocale)}<input type="date" value={searchFrom} onChange={event=>{clearSearch();setSearchFrom(event.target.value)}} className="mt-1 block w-full rounded-xl border bg-background px-3 py-2 text-sm text-foreground"/></label>
          <label className="text-[11px] text-muted-foreground">{translateRuntimeUi('Tot datum',uiLocale)}<input type="date" value={searchTo} onChange={event=>{clearSearch();setSearchTo(event.target.value)}} className="mt-1 block w-full rounded-xl border bg-background px-3 py-2 text-sm text-foreground"/></label>
        </div>
        <button type="button" disabled={searchBusy} onClick={()=>void runSearch()} className="mt-2 w-full rounded-xl bg-violet-600 px-3 py-2 text-sm font-black text-white disabled:opacity-50">{searchBusy?translateRuntimeUi('Zoeken…',uiLocale):translateRuntimeUi('Zoek',uiLocale)}</button>
        {activeSearch?.phase==='error'&&<p role="alert" className="px-3 py-3 text-sm text-destructive">{translateRuntimeUi('Zoeken mislukt.',uiLocale)}</p>}
        <div className="mt-2 max-h-52 overflow-y-auto">{searchResults.length?searchResults.map(result=><button key={result.id} type="button" onClick={()=>{void ensureMessageVisible(result.id,searchToggle.current);toggleSearch(false)}} className="block w-full rounded-xl px-3 py-2 text-left hover:bg-muted"><span className="block truncate text-sm font-semibold">{result.body||translateRuntimeUi('Bestand',uiLocale)}</span><span className="text-[10px] text-muted-foreground">{result.sender_id?directory.get(result.sender_id)?.full_name||translateRuntimeUi('Personeelslid',uiLocale):'Up Till Dawn'} · {new Date(result.created_at).toLocaleString()}</span></button>):activeSearch?.phase==='ready'?<p className="px-3 py-3 text-sm text-muted-foreground">{translateRuntimeUi('Geen zoekresultaten.',uiLocale)}</p>:null}</div>
      </div>}
      {pickerOpen&&<div className="absolute left-3 right-3 top-[4.5rem] z-40 max-h-[65vh] overflow-y-auto rounded-2xl border bg-card p-2 shadow-2xl">
        <div className="flex items-center justify-between px-2 py-1"><p className="text-sm font-black">{translateRuntimeUi('Gesprekken',uiLocale)}</p><button type="button" onClick={()=>setPickerOpen(false)} aria-label={translateRuntimeUi('Sluiten',uiLocale)} className="rounded-full p-2"><X className="h-4 w-4"/></button></div>
        {[[privateChannels,'Privégesprekken'],[organizationChannels,'Algemeen'],[eventChannels,'Evenementen'],[workplaceChannels,'Werkplekken']]
          .filter(([group])=>(group as Tables<'chat_channels'>[]).length>0)
          .map(([group,label])=><div key={label as string} className="mt-2">
            <p className="px-2 py-1 text-[11px] font-bold uppercase tracking-[.16em] text-muted-foreground">{translateRuntimeUi(label as string,uiLocale)}</p>
            {(group as Tables<'chat_channels'>[]).map(channel=><ChannelButton key={channel.id} channel={channel} selected={effectiveSelected} onChoose={chooseChannel} disabled={busy&&sendInFlight.current} name={channelName(channel)} image={channelImages[channel.id]} unread={Number(channelStates[channel.id]?.unread_count||0)} mentions={Number(channelStates[channel.id]?.mention_count||0)}/>)}
          </div>)}
      </div>}
      {privatePickerOpen&&<div className="absolute left-3 right-3 top-[4.5rem] z-50 rounded-2xl border bg-card p-3 shadow-2xl">
        <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-black">{translateRuntimeUi('Nieuwe privéchat',uiLocale)}</p><p className="text-xs text-muted-foreground">{translateRuntimeUi('Kies iemand om een privéchat te starten.',uiLocale)}</p></div><button type="button" onClick={()=>{privateOpening.cancel();setPrivatePickerOpen(false)}} aria-label={translateRuntimeUi('Sluiten',uiLocale)} className="rounded-full p-2"><X aria-hidden="true" className="h-4 w-4"/></button></div>
        <input value={privateSearch} onChange={event=>setPrivateSearch(event.target.value)} aria-label={translateRuntimeUi('Zoek persoon…',uiLocale)} placeholder={translateRuntimeUi('Zoek persoon…',uiLocale)} className="mt-3 w-full rounded-xl border bg-background px-3 py-2 text-sm"/>
        <div className="mt-2 max-h-64 overflow-y-auto">
          {privateCandidates.length?privateCandidates.map(member=><button key={member.id} type="button" disabled={busy} onClick={()=>void startPrivateChat(member.id)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-muted disabled:opacity-50">
            <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border bg-muted">{profilePhotoUrls[member.id]?<img src={profilePhotoUrls[member.id]} alt="" className="h-full w-full object-cover"/>:<div className="flex h-full w-full items-center justify-center text-[10px] font-black">{(member.full_name||'').split(/\s+/).map(part=>part[0]).join('').slice(0,2).toUpperCase()}</div>}</div>
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{member.full_name}</span>
          </button>):<p className="px-3 py-4 text-sm text-muted-foreground">{translateRuntimeUi('Geen personen gevonden.',uiLocale)}</p>}
        </div>
      </div>}
    </header>

    {activeFocusRetry&&<div role="alert" data-chat-focused-retry className="shrink-0 rounded-xl border p-3">
      <p>{translateRuntimeUi('Bericht kon niet worden geopend. Probeer opnieuw.',uiLocale)}</p>
      <button type="button" className="rounded border px-2 py-1 text-sm" onClick={()=>void ensureMessageVisible(activeFocusRetry.id,activeFocusRetry.returnTo)}>{translateRuntimeUi('Opnieuw proberen',uiLocale)}</button>
    </div>}
    {activeMessageFocus&&<ChatFocusedMessage id={activeMessageFocus.row.id} title={translateRuntimeUi('Gevonden bericht',uiLocale)} sender={senderName(activeMessageFocus.row)}
      body={activeMessageFocus.row.moderated_at?translateRuntimeUi('Bericht verwijderd door beheerder',uiLocale):
        activeMessageFocus.row.sender_id===null?translateSystemMessage(activeMessageFocus.row.body||'',activeMessageFocus.row.content,uiLocale):activeMessageFocus.row.body||translateRuntimeUi('Bestand',uiLocale)}
      close={translateRuntimeUi('Sluiten',uiLocale)} onClose={()=>{
        (activeMessageFocus.returnTo??searchToggle.current)?.focus({preventScroll:true})
        setMessageFocus(null)
      }}>
      {activeMessageFocus.attachments.map((file,index)=><AttachmentView key={index} attachment={file} mine={false} uiLocale={uiLocale}/>)}
    </ChatFocusedMessage>}
    <div ref={messageListRef} data-chat-history-channel={effectiveSelected} onScroll={event=>{if(event.currentTarget.scrollTop<80&&current.hasMore&&!loadingOlder&&!olderFailed)void loadOlder()}} className="flex-1 space-y-3 overflow-y-auto px-3 py-4 md:px-5">
      {current.hasMore&&<div className="text-center">{olderFailed&&<p role="status" data-chat-older-error className="mb-1 text-xs text-muted-foreground">{translateRuntimeUi('Oudere berichten konden niet worden geladen.',uiLocale)}</p>}<button type="button" disabled={loadingOlder} onClick={()=>void loadOlder()} className="rounded-full border bg-card px-3 py-1.5 text-xs font-semibold">{loadingOlder?translateRuntimeUi('Oudere berichten laden…',uiLocale):translateRuntimeUi('Oudere berichten laden',uiLocale)}</button></div>}
      {!current.messages.length&&<p className="py-10 text-center text-sm text-muted-foreground">Nog geen berichten in deze chat.</p>}
      {current.messages.map(message=>{
        const isSystem=message.sender_id===null
        const sender=message.sender_id?directory.get(message.sender_id):undefined
        const mine=!isSystem&&message.sender_id===userId
        const moderated=Boolean(message.moderated_at)
        const displaySender=isSystem?'Up Till Dawn':mine?translateRuntimeUi('Jij',uiLocale):sender?.full_name||translateRuntimeUi('Personeelslid',uiLocale)
        const initials=(mine?(directory.get(userId)?.full_name||translateRuntimeUi('Jij',uiLocale)):displaySender).split(/\s+/).map(part=>part[0]).join('').slice(0,2).toUpperCase()
        const photoUrl=isSystem?'/up-till-dawn-mark.webp':message.sender_id?profilePhotoUrls[message.sender_id]:undefined
        const timestampLocale=uiLocale==='fr'?'fr-BE':uiLocale==='en'?'en-GB':uiLocale==='de'?'de-DE':'nl-BE'
        const timestamp=selectedChannel.kind==='organization'?new Date(message.created_at).toLocaleString(timestampLocale):new Date(message.created_at).toLocaleTimeString(timestampLocale,{hour:'2-digit',minute:'2-digit'})
        const originalKey=JSON.stringify([translationScope,message.id])
        const translationKey=chatTranslationKey(translationScope,uiLocale,message.id,message.body||'')
        const cachedTranslation=translations[translationKey]
        const translated=originalMessages[originalKey]?undefined:cachedTranslation
        const displayBody=isSystem?translateSystemMessage(message.body||'',message.content,uiLocale):translated||message.body||''
        const replyTarget=message.reply_to_message_id?messageLookup.get(message.reply_to_message_id):undefined
        const replyText=replyTarget?.moderated_at
          ?translateRuntimeUi('Bericht verwijderd door beheerder',uiLocale)
          :replyTarget?.sender_id===null
            ?translateSystemMessage(replyTarget.body||'',replyTarget.content,uiLocale)
            :replyTarget?.body||''
        const isPinned=pinnedIds.has(message.id)
        const mentionsMe=message.mentioned_user_ids?.includes(userId)
        const peerRead=Boolean(mine&&selectedChannel.kind==='private'&&selectedChannel.name!=='Up Till Dawn · persoonlijk'&&currentState?.peer_last_read_at&&Date.parse(currentState.peer_last_read_at)>=Date.parse(message.created_at))
        return <div key={message.id} className="contents">
          {firstUnreadId===message.id&&<div className="my-3 flex items-center gap-3"><span className="h-px flex-1 bg-violet-500/40"/><span className="text-[10px] font-black uppercase tracking-[.16em] text-violet-500">{translateRuntimeUi('Nieuwe berichten',uiLocale)}</span><span className="h-px flex-1 bg-violet-500/40"/></div>}
          <article data-message-id={message.id} className={`flex items-end gap-2 rounded-xl transition ${mine?'justify-end':'justify-start'} ${mentionsMe?'ring-2 ring-amber-300/70':''} ${highlightedMessageId===message.id?'bg-violet-500/15 ring-2 ring-violet-500':''}`}>
          {!mine&&<div className="h-8 w-8 shrink-0 overflow-hidden rounded-full border bg-muted">{photoUrl?<img src={photoUrl} alt="" className="h-full w-full object-cover"/>:<div className="flex h-full w-full items-center justify-center text-[10px] font-black">{initials}</div>}</div>}
          <div className={`max-w-[82%] ${mine?'items-end':'items-start'} flex flex-col`}>
            {!mine&&<p className="mb-1 px-1 text-xs font-bold text-muted-foreground">{displaySender}</p>}
            <div className={`rounded-2xl px-3.5 py-2.5 shadow-sm ${mine?'rounded-br-md bg-violet-600 text-white':'rounded-bl-md border bg-card'}`}>
              {replyTarget&&<ChatReplyPreview title={translateRuntimeUi('Antwoord op',uiLocale)+' '+senderName(replyTarget)} text={replyText||translateRuntimeUi('Bestand',uiLocale)} mine={mine}
                onJump={displayedMessageIds.has(replyTarget.id)?()=>scrollToMessage(replyTarget.id):undefined}/>}
              {moderated
                ?<p className="whitespace-pre-wrap break-words text-sm leading-relaxed">Bericht verwijderd door beheerder</p>
                :<p data-no-translate className="whitespace-pre-wrap break-words text-sm leading-relaxed"><MentionedText text={displayBody} people={crewDirectory} userId={userId}/></p>}
              {!moderated&&current.attachments[message.id]?.map((attachment,index)=><AttachmentView key={index} attachment={attachment} mine={mine} uiLocale={uiLocale}/>)}
              <div className={`mt-1.5 flex flex-wrap items-center justify-end gap-2 text-[10px] ${mine?'text-white/75':'text-muted-foreground'}`}>
                <time>{timestamp}</time>
                {isPinned&&<span className="inline-flex items-center gap-0.5 font-semibold"><Pin className="h-3 w-3"/>{translateRuntimeUi('Vastgepind',uiLocale)}</span>}
                {mine&&selectedChannel.kind==='private'&&selectedChannel.name!=='Up Till Dawn · persoonlijk'&&<span className="inline-flex items-center gap-1 font-semibold">{peerRead&&privatePeerIds[selectedChannel.id]&&profilePhotoUrls[privatePeerIds[selectedChannel.id]]?<img src={profilePhotoUrls[privatePeerIds[selectedChannel.id]]} alt={privatePeerNames[selectedChannel.id]||''} className="h-5 w-5 rounded-full border object-cover"/>:null}{translateRuntimeUi(peerRead?'Gelezen':'Afgeleverd',uiLocale)}</span>}
                {mine&&!moderated&&<button type="button" onClick={event=>{event.currentTarget.focus();void showReaders(message.id)}} className="font-semibold underline">{receiptLabel}</button>}
                {!moderated&&!isSystem&&message.body&&<button type="button" disabled={translating===translationKey} onClick={()=>translated!==undefined
                  ?setOriginalMessages(previous=>rememberChatTranslation(previous,originalKey,true))
                  :void translateMessage(message.id,message.body||'',cachedTranslation)} className="underline">{translateRuntimeUi(translated!==undefined?'Origineel':translating===translationKey?'Vertalen…':'Vertaal',uiLocale)}</button>}
                {!moderated&&selectedChannel.name!=='Up Till Dawn · persoonlijk'&&<button type="button" onClick={()=>{draftRevision.current.reply+=1;setReplyTo(message);setPendingDraftReplyId(null);requestAnimationFrame(()=>textareaRef.current?.focus())}} className="font-semibold underline">{translateRuntimeUi('Antwoorden',uiLocale)}</button>}
                {!moderated&&currentState?.can_pin&&<button type="button" disabled={activePins?.phase!=='ready'} onClick={()=>togglePin(message.id,!isPinned)} className="font-semibold underline">{translateRuntimeUi(isPinned?'Pin verwijderen':'Vastpinnen',uiLocale)}</button>}
                {isAdmin&&!moderated&&<button type="button" disabled={busy} onClick={()=>moderate(message.id)} className="underline">Modereer</button>}
              </div>
            </div>
          </div>
        </article></div>
      })}
      <div ref={endRef}/>
    </div>

    {selectedChannel.name!=='Up Till Dawn · persoonlijk'&&<div className={`relative sticky bottom-0 z-20 border-t bg-background/95 p-3 backdrop-blur${isAdmin?' pb-20':''}`}>
      {mentionState&&<div className="absolute bottom-full left-3 right-3 z-30 mb-2 max-h-56 overflow-y-auto rounded-2xl border bg-card p-1 shadow-2xl">
        {mentionCandidates.length
          ?mentionCandidates.map(person=><button key={person.id} type="button" onMouseDown={event=>event.preventDefault()} onClick={()=>selectMention(person)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-muted">
            <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full border bg-muted">{profilePhotoUrls[person.id]?<img src={profilePhotoUrls[person.id]} alt="" className="h-full w-full object-cover"/>:<div className="flex h-full w-full items-center justify-center text-[10px] font-black">{person.full_name.split(/\s+/).map(part=>part[0]).join('').slice(0,2).toUpperCase()}</div>}</div>
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{person.full_name}</span>
          </button>)
          :<p className="px-3 py-3 text-sm text-muted-foreground">{translateRuntimeUi('Geen personen gevonden.',uiLocale)}</p>}
      </div>}

      {replyTo&&<div className="mb-2 flex items-start gap-3 rounded-xl border bg-card px-3 py-2 text-xs">
        <div className="min-w-0 flex-1">
          <p className="font-bold">{translateRuntimeUi('Antwoord op',uiLocale)} {senderName(replyTo)}</p>
          <p className="mt-0.5 truncate text-muted-foreground">{replyTo.moderated_at?translateRuntimeUi('Bericht verwijderd door beheerder',uiLocale):(replyTo.body||'')}</p>
        </div>
        <button type="button" onClick={()=>{draftRevision.current.reply+=1;setReplyTo(null);setPendingDraftReplyId(null)}} className="rounded-full p-1" aria-label={translateRuntimeUi('Antwoord verwijderen',uiLocale)}><X className="h-4 w-4"/></button>
      </div>}

      {file&&<div className="mb-2 flex items-center justify-between rounded-xl border bg-card px-3 py-2 text-xs"><span className="truncate">{file.name}</span><button type="button" aria-label={translateRuntimeUi('Bestand verwijderen',uiLocale)} onClick={()=>{draftRevision.current.file+=1;setFile(null);draftFilesRef.current.delete(effectiveSelected);setFileKey(key=>key+1)}}><X aria-hidden="true" className="h-4 w-4"/></button></div>}
      <form className="flex items-end gap-2" onSubmit={event=>{event.preventDefault();void sendMessage()}}>
        <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border bg-card"><Paperclip aria-hidden="true" className="h-5 w-5"/><input key={fileKey} type="file" aria-label={translateRuntimeUi('Bestand toevoegen',uiLocale)} accept={ACCEPT} onChange={event=>{const nextFile=event.target.files?.[0]||null;draftRevision.current.file+=1;setFile(nextFile);draftFilesRef.current.set(effectiveSelected,nextFile)}} className="sr-only"/></label>
        <textarea
          ref={textareaRef}
          maxLength={4000}
          rows={2}
          value={body}
          onChange={event=>{const value=event.target.value;draftRevision.current.body+=1;setBody(value);const present=new Set(mentionIdsForText(value,currentPeople,userId));setSelectedMentionIds(previous=>previous.filter(id=>present.has(id)));refreshMentionState(value,event.target.selectionStart);void setTyping(Boolean(value.trim()))}}
          onSelect={event=>refreshMentionState(body,event.currentTarget.selectionStart)}
          aria-label={translateRuntimeUi('Typ een bericht…',uiLocale)}
          placeholder={translateRuntimeUi('Typ een bericht…',uiLocale)}
          className="max-h-32 min-h-11 min-w-0 flex-1 resize-none rounded-2xl border bg-card px-4 py-3 text-sm"
        />
        <button data-action="chat-send" type="submit" aria-label={translateRuntimeUi('Versturen',uiLocale)} disabled={busy||(!body.trim()&&!file)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white disabled:opacity-40"><Send aria-hidden="true" className="h-5 w-5"/></button>
      </form>
      <p className="mt-1 text-center text-[10px] text-muted-foreground">Enter = nieuwe regel · verzenden gebeurt met de knop.</p>
      {status&&<p role="status" className="mt-2 text-center text-xs text-muted-foreground">{status}</p>}
    </div>}
  </section></>
}

function ChannelButton({channel,selected,onChoose,disabled,name,image,unread,mentions}:{channel:Tables<'chat_channels'>;selected:string;onChoose:(id:string)=>void;disabled:boolean;name:string;image?:string;unread:number;mentions:number}){
  return <button type="button" disabled={disabled} onClick={()=>onChoose(channel.id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${channel.id===selected?'bg-violet-600 text-white':'hover:bg-muted'}`}>
    <ChannelAvatar src={image} size="sm"/>
    <span className="min-w-0 flex-1 truncate text-sm font-bold">{name}</span>
    {mentions>0&&<span className="rounded-full bg-amber-300 px-1.5 py-0.5 text-[10px] font-black text-black">@ {mentions>99?'99+':mentions}</span>}
    {unread>0&&<span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${channel.id===selected?'bg-white text-violet-700':'bg-violet-600 text-white'}`}>{unread>99?'99+':unread}</span>}
  </button>
}
