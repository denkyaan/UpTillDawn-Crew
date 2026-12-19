// ============================================================
// Supabase Client — Server (Server Components, Route Handlers, Server Actions)
// Reads cookies for session. NEVER expose service role to client.
// ============================================================

import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { cache } from 'react'
import { cookies } from 'next/headers'
import type { Database } from '@/types/crew-database'

// React cache is scoped to one server-render/request. It must never be a
// process-global client: cookies and authenticated RLS context are per user.
const createRequestClient = cache(async () => {
    const cookieStore = await cookies()

    return createServerClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        cookies: {
            getAll() {
                return cookieStore.getAll()
            },
            setAll(cookiesToSet) {
                try {
                    cookiesToSet.forEach(({ name, value, options }) =>
                        cookieStore.set(name, value, options)
                    )
                } catch {
                    // setAll is called from Server Component — safe to ignore
                }
            },
        },
    }
    )
})

export async function createClient() {
    return createRequestClient()
}

// A one-time email link can be consumed even if the response is lost. Stage
// cookie changes until the callback has confirmed the exchange, and never
// apply changes from a request that has already timed out or disconnected.
export async function createCallbackClient(signal:AbortSignal) {
    const cookieStore = await cookies()
    signal.throwIfAborted()
    const pending = new Map<string,{name:string;value:string;options:CookieOptions}>()
    const supabase = createServerClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        global: { fetch: (input, init) => {
            signal.throwIfAborted()
            const upstream = init?.signal ?? (input instanceof Request ? input.signal : null)
            return fetch(input, { ...init, signal: upstream ? AbortSignal.any([signal,upstream]) : signal })
        } },
        cookies: {
            getAll: () => cookieStore.getAll(),
            setAll(updates) {
                if(signal.aborted)return
                for(const update of updates)pending.set(update.name+'|'+(update.options.domain??'')+'|'+(update.options.path??'/'),update)
            },
        },
    })
    return {supabase,confirm(){
        signal.throwIfAborted()
        for(const {name,value,options} of pending.values())cookieStore.set(name,value,options)
        pending.clear()
    }}
}

// Logout owns cookie removal. Keep its isolated client from restoring cookies
// if a refresh finishes after the local logout deadline.
export async function createLogoutClient(signal: AbortSignal) {
    const cookieStore = await cookies()
    return createServerClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        global: { fetch: (input, init) => fetch(input, { ...init, signal }) },
        cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} },
    })
}
