import { createClient } from '@/lib/supabase/crew-server'
import { ChatLoadRecovery } from '@/components/crew/chat-load-recovery'
import { translateRuntimeUi } from '@/lib/ui-translation-runtime'
import { LazyChatClient } from '@/components/crew/lazy-chat-client'
import { PromotionPrivateChatStarter } from '@/components/promotion/promotion-private-chat-starter'
import { requestUiLocale } from '@/lib/server-locale'
import { getCurrentUser } from '@/lib/actions/auth'
import { boundedQueries } from '@/lib/administration/bounded-queries'
import { signedDirectoryPhotoUrls } from '@/lib/crew/signed-directory-photo-urls'
import { withRequestDeadline } from '@/lib/request-deadline'

export const dynamic='force-dynamic'

type ChatPageProps={searchParams?:Promise<{event?:string;workplace?:string;private?:string;channel?:string;message?:string;administration?:string}>;promotionOnly?:boolean}

async function chatRecovery(){
  const locale=await requestUiLocale()
  return <main className="mx-auto max-w-4xl p-4 md:p-8">
    <ChatLoadRecovery message={translateRuntimeUi('Gesprekken konden niet worden geladen.',locale)} retry={translateRuntimeUi('Opnieuw proberen',locale)}/>
  </main>
}

export default async function Page(props:ChatPageProps){
  // Bound the whole initial read, even if a session lookup or query never settles after abort.
  return withRequestDeadline(8_500,signal=>readChatPage(props,signal)).catch(error=>{
    if(error?.name==='TimeoutError')return chatRecovery()
    throw error
  })
}

async function readChatPage({searchParams,promotionOnly=false}:ChatPageProps,chatSignal:AbortSignal){
  const params=searchParams?await searchParams:{}
  const s=await createClient();const current=await getCurrentUser()
  if(chatSignal.aborted)return null
  if(!current)return null
  const user={id:current.id}
  const [{data:channels,error},{data:directory},{data:privatePeers},{data:channelSummaries},{data:activeEvents},{data:chatEvents}]=await boundedQueries([
    s.from('chat_channels').select('*').in('kind',['organization','event','workplace','private']).order('created_at').abortSignal(chatSignal),
    s.rpc('upt_crew_directory').abortSignal(chatSignal),
    s.rpc('upt_private_chat_peers').abortSignal(chatSignal),
    s.rpc('upt_chat_channel_summaries').abortSignal(chatSignal),
    s.from('events').select('id,start_at,end_at').neq('status','archived').lte('start_at','now').gte('end_at','now').order('start_at').abortSignal(chatSignal),
    s.from('events').select('id,start_at,end_at,status,image_url').order('start_at').abortSignal(chatSignal),
  ],3)

  if(error)return chatRecovery()

  const promotionDirectory=promotionOnly?await s.rpc('upt_promotion_directory').abortSignal(chatSignal):null
  // The private-chat UI in Promotion shows only peers granted to that portal.
  // The existing chat RPCs and RLS remain the authority for actual messages.
  const eligiblePromotionIds=new Set((promotionDirectory?.data??[]).filter(person=>person.portal_label==='promotion').map(person=>person.id))
  const privatePeerRows=(privatePeers||[]).filter(peer=>!promotionOnly||eligiblePromotionIds.has(peer.user_id))
  const chatDirectory=promotionOnly?(promotionDirectory?.data??[]).filter(person=>person.portal_label==='promotion').map(person=>({id:person.id,full_name:person.full_name,phone_number:'',profile_photo_url:person.profile_photo_url})):directory||[]
  // Batch private signed photo URLs. A separate storage request for every
  // member exhausts the 50-subrequest budget of Cloudflare Workers Free.
  // Storage RLS still approves each path; failed paths remain hidden.
  const profilePhotoUrls=await withRequestDeadline(2_000,signal=>signedDirectoryPhotoUrls(
    chatDirectory,
    (paths,expiresIn)=>s.storage.from('profile-photos').createSignedUrls(paths,expiresIn),
    signal,
  ),chatSignal).catch(():Record<string,string>=>({}))

  // chat_channels is already protected by upt_can_read_channel RLS. Do not apply a
  // second assignment policy in the UI: that can only hide channels the database
  // has explicitly authorized, especially during the three-day post-event window.
  const readable=(channels||[]).filter(channel=>promotionOnly
    ? (channel.kind==='organization'&&channel.name==='Algemene chat promotie')
      ||(channel.kind==='private'&&channel.name===null&&privatePeerRows.some(peer=>peer.channel_id===channel.id))
    : ['organization','event','workplace','private'].includes(channel.kind))
  const ordered=[...readable].sort((a,b)=>{
    const weight=(c:typeof a)=>{
      if(c.kind==='organization'&&c.name==='Algemene chat promotie')return promotionOnly?0:1
      if(c.kind==='organization'&&c.name==='Admin · Administratie')return params.administration==='1'?0:2
      if(c.kind==='organization'&&c.name==='Algemene chat evenementen')return params.administration==='1'?1:0
      if(c.kind==='organization')return 3
      if(c.kind==='workplace')return 4
      if(c.kind==='event')return 5
      return 6
    }
    return weight(a)-weight(b)||(a.name||'').localeCompare(b.name||'','nl')
  })
  const eventImages=new Map((chatEvents||[]).map(event=>[event.id,event.image_url]))
  const privatePeerNames=Object.fromEntries(privatePeerRows.map(peer=>[peer.channel_id,peer.full_name||'Privéchat']))
  const privatePeerIds=Object.fromEntries(privatePeerRows.map(peer=>[peer.channel_id,peer.user_id]))
  const initialChannelStates=Object.fromEntries((channelSummaries||[]).map(summary=>[summary.channel_id,summary]))
  const channelImages:Record<string,string>={}
  for(const channel of ordered){
    if(channel.kind==='organization'||(channel.kind==='private'&&channel.name==='Up Till Dawn · persoonlijk'))channelImages[channel.id]='/up-till-dawn-mark.webp'
    else if(channel.kind==='private'&&privatePeerIds[channel.id]&&profilePhotoUrls[privatePeerIds[channel.id]])channelImages[channel.id]=profilePhotoUrls[privatePeerIds[channel.id]]
    else if(channel.event_id&&eventImages.get(channel.event_id))channelImages[channel.id]=eventImages.get(channel.event_id)!
  }
  const activeIds=new Set((activeEvents||[]).map(event=>event.id))
  const defaultChannelId=
    (params.channel?ordered.find(channel=>channel.id===params.channel)?.id:null)
    ||(promotionOnly?ordered.find(channel=>channel.kind==='organization'&&channel.name==='Algemene chat promotie')?.id:null)
    ||(params.administration==='1'?ordered.find(channel=>channel.kind==='organization'&&channel.name==='Admin · Administratie')?.id:null)
    ||(params.private==='1'?ordered.find(channel=>channel.kind==='private'&&channel.name==='Up Till Dawn · persoonlijk')?.id:null)
    ||(params.workplace?ordered.find(channel=>channel.kind==='workplace'&&channel.workplace_id===params.workplace)?.id:null)
    ||(params.event?ordered.find(channel=>channel.kind==='event'&&channel.event_id===params.event)?.id:null)
    ||ordered.find(channel=>channel.kind==='organization'&&channel.name==='Algemene chat evenementen')?.id
    ||ordered.find(channel=>channel.kind==='event'&&channel.event_id&&activeIds.has(channel.event_id))?.id
    ||ordered.find(channel=>channel.kind==='organization')?.id
    ||ordered[0]?.id
    ||''

  if(promotionOnly&&!ordered.length){
    const locale=await requestUiLocale()
    if(promotionDirectory?.error)return <ChatLoadRecovery message={translateRuntimeUi('Gesprekken konden niet worden geladen.',locale)} retry={translateRuntimeUi('Opnieuw proberen',locale)}/>
    return <PromotionPrivateChatStarter locale={locale} members={promotionDirectory?.data??[]} userId={user.id}/>
  }

  return <main className={promotionOnly?"mx-auto max-w-4xl p-0 pb-2":"mx-auto max-w-4xl p-0 pb-24 md:p-8 md:pb-8"}>
    {promotionOnly&&promotionDirectory?.error&&<p role="alert" className="rounded-xl border border-amber-500/40 p-3 text-sm">{({nl:"De namenlijst kon niet worden geladen. Sommige afzenders worden mogelijk zonder naam weergegeven.",fr:"La liste des noms est indisponible. Certains expéditeurs peuvent apparaître sans nom.",en:"The member directory is unavailable. Some senders may appear without names.",de:"Das Mitgliederverzeichnis ist nicht verfügbar. Einige Absender werden möglicherweise ohne Namen angezeigt."} as const)[await requestUiLocale()]}</p>}
    <LazyChatClient channels={ordered} defaultChannelId={defaultChannelId} userId={user.id} crewDirectory={chatDirectory} isAdmin={current.realIsAdmin||current.isOwner} profilePhotoUrls={profilePhotoUrls} channelImages={channelImages} privatePeerNames={privatePeerNames} privatePeerIds={privatePeerIds} initialChannelStates={initialChannelStates} focusMessageId={params.channel===defaultChannelId?params.message||null:null} chatBasePath={promotionOnly?'/portals/promotion/chats':params.administration==='1'?'/portals/administration/chat':'/chat'}/>
  </main>
}
