import {featureForNotificationLink,featureForShellPath} from '../lib/app-shell-route-features.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('maker chooser is limited to admin and personal routes bypass role gating', async () => {
  const auth = await readFile(new URL('../lib/actions/auth.ts', import.meta.url), 'utf8')
  const layout = await readFile(new URL('../components/layout/app-layout.tsx', import.meta.url), 'utf8')

  assert.ok(auth.includes("supabase.rpc('upt_current_is_owner')"))
  assert.ok(auth.includes("const redirectTo = isOwner === true"))
  assert.ok(!auth.includes("isMakerLogin(submittedEmail)"))
  assert.ok(auth.includes("`/maker-mode?portal=${requestedPortal}`"))
  assert.ok(auth.includes("return { success: true, redirectTo }"))
  assert.ok(layout.includes('featureForShellPath(pathname)'))
  for(const path of ['/settings/profile','/notifications','/portals/administration','/admin/management/roster','/admin/platform','/control-center'])
    assert.equal(featureForShellPath(path),null,path)
  for(const [path,feature] of [['/','overview'],['/admin','overview'],['/events/fixture','events'],['/operations','operations'],
    ['/workplaces','workplaces'],['/inventory','inventory'],['/guestlist','guestlist'],['/sales','sales'],['/shifts/my','workplaces'],
    ['/briefings','briefings'],['/tasks','tasks'],['/chat','chat'],['/crew','crew'],['/incidents','incidents'],['/exports','exports'],['/personnel','personnel']])
    assert.equal(featureForShellPath(path),feature,path)
  assert.equal(featureForNotificationLink('/control-center'),'platform')
  assert.equal(featureForNotificationLink('/settings/profile'),'settings')
  assert.equal(featureForNotificationLink('/admin/management/roster'),'overview')
  assert.equal(featureForNotificationLink(null),null)
})
