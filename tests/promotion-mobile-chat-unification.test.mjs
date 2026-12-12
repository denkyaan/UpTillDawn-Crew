import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')

test('Promotion has a single notifications entry in the shared topbar',()=>{
 const nav=read('components/promotion/promotion-bottom-nav.tsx')
 const topbar=read('components/layout/topbar.tsx')
 assert.match(nav,/grid grid-cols-4 gap-0\.5/)
 assert.doesNotMatch(nav,/href:"\/portals\/promotion\/notifications"/)
 assert.doesNotMatch(nav,/icon:Bell/)
 assert.match(topbar,/promotion\?"\/portals\/promotion\/notifications"/)
 for(const path of ['/portals/promotion','/portals/promotion/tasks','/portals/promotion/chats','/portals/promotion/staff'])
  assert.ok(nav.includes('href:"'+path+'"'),path)
})
test('Promotion retains a draggable floating chat button without duplicating it inside chat',()=>{
 const layout=read('app/(app)/portals/promotion/layout.tsx')
 const wrapper=read('components/promotion/promotion-floating-chat-button.tsx')
 const shared=read('components/layout/floating-chat-button.tsx')
 assert.match(layout,/<PromotionFloatingChatButton\/>/)
 assert.match(wrapper,/usePathname\(\)/)
 assert.match(wrapper,/pathname==="\/portals\/promotion\/chats"/)
 assert.match(wrapper,/<FloatingChatButton href="\/portals\/promotion\/chats"\/>/)
 assert.match(shared,/touch-none select-none/)
 assert.match(shared,/env\(safe-area-inset-bottom\)/)
})
test('Promotion chat uses the shared conversation layout with accessible mobile composer',()=>{
 const chat=read('components/crew/chat-client.tsx')
 const page=read('app/(app)/portals/promotion/chats/page.tsx')
 const shared=read('app/(app)/chat/page.tsx')
 assert.match(page,/<SharedChatPage promotionOnly/)
 assert.match(shared,/<LazyChatClient/)
 assert.match(shared,/chatBasePath=\{promotionOnly\?/)
 assert.match(chat,/ref=\{messageListRef\}/)
 assert.match(chat,/<textarea/)
 assert.match(chat,/data-action="chat-send"/)
 assert.match(chat,/min-h-\[calc\(100dvh-9rem\)\]/)
 assert.doesNotMatch(chat,/h-\[55vh\]/)
})
