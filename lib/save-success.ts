import 'server-only'

import { revalidatePath as nextRevalidatePath } from 'next/cache'
import { cookies } from 'next/headers'

const SAVE_SUCCESS_COOKIE='upt-save-success'
export type SaveSuccessKey='saved'|'event_archived'|'event_restored'|'event_closed'|'event_duplicated'|'catalog_sync_incomplete'|'catalog_synced'

export async function markSaveSuccess(key:SaveSuccessKey='saved'){
  const store=await cookies()
  store.set(SAVE_SUCCESS_COOKIE,encodeURIComponent(key),{
    path:'/',
    sameSite:'lax',
    secure:true,
    maxAge:60,
  })
}

const administrationViews:Readonly<Record<string,string>>={
 '/events':'/portals/administration/modules/events',
 '/operations':'/portals/administration/modules/operations',
 '/admin/platform':'/portals/administration/modules/settings',
 '/tasks':'/portals/administration/modules/tasks',
 '/crew':'/portals/administration/personnel',
 '/personnel':'/portals/administration/personnel',
 '/workplaces':'/portals/administration/modules/workplaces',
 '/briefings':'/portals/administration/modules/briefings',
 '/guestlist':'/portals/administration/modules/guestlist',
 '/incidents':'/portals/administration/modules/incidents',
 '/inventory':'/portals/administration/modules/inventory',
 '/sales':'/portals/administration/sales',
 '/timesheets':'/portals/administration/timesheets',
}

export async function revalidatePath(path:string,type?:'layout'|'page'){
  if(type)nextRevalidatePath(path,type)
  else nextRevalidatePath(path)
  const office=administrationViews[path]
  if(office)nextRevalidatePath(office)
  await markSaveSuccess()
}
