import {authRequestOrigin} from '@/lib/request-origin'
import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { createClient } from '@/lib/supabase/crew-server'
import type { Database } from '@/types/crew-database'
import { sendSecurityLoginEmail } from '@/lib/security-login-email'
import { resolveLoginEmail } from '@/lib/maker-login'
import { readBoundedFormData } from '@/lib/bounded-form-data'
import { requestQueryOnce, withRequestDeadline } from '@/lib/request-deadline'

function loginUrl(request: NextRequest, error?: string) {
  const url = new URL('/login/admin', authRequestOrigin(request,process.env.NEXT_PUBLIC_APP_URL) ?? request.url)
  if (error) url.searchParams.set('error', error)
  return url
}

export async function POST(request: NextRequest) {
  // Keep the full SDK cookie updates, including deletions and attributes,
  // so both response implementations forward the same final session state.
  const sessionCookies = new Map<string,{name:string;value:string;options:CookieOptions}>()
  const discardNewSession = () => {
    // Keep only explicit SDK deletions, never a newly staged session.
    for (const [key,cookie] of sessionCookies) {
      if (cookie.value!==''||cookie.options.maxAge!==0) sessionCookies.delete(key)
    }
  }
  const redirectWithSession = (url: URL) => {
    const response = NextResponse.redirect(url, 303)
    for (const {name,value,options} of sessionCookies.values()) response.cookies.set(name,value,options)
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  }
  let phase = 'form'
  const startedAt = Date.now()
  let phaseStartedAt = startedAt
  const enterPhase = (next: string) => {
    const now = Date.now()
    console.info('[admin-login] phase timing', { phase, durationMs: now - phaseStartedAt })
    phase = next
    phaseStartedAt = now
  }
  const origin=authRequestOrigin(request,process.env.NEXT_PUBLIC_APP_URL)
  if(!origin)
    return redirectWithSession(loginUrl(request,'Ongeldige aanvraag.'))
  let formData:FormData
  try{formData=await withRequestDeadline(8_000,signal=>readBoundedFormData(request,16_384,true,signal),request.signal)}
  catch(error){
    if(request.signal.aborted||error instanceof DOMException&&error.name==='TimeoutError')
      return redirectWithSession(loginUrl(request,'Aanmelden is tijdelijk niet beschikbaar. Probeer opnieuw.'))
    return redirectWithSession(loginUrl(request,error instanceof Error&&error.message==='too_large'?'Aanvraag te groot.':'Ongeldig formulier.'))
  }
  try {
  const submittedLogin = String(formData.get('email') || '').trim().toLowerCase()
  const password = String(formData.get('password') || '')

  if (!submittedLogin || !password) {
    return redirectWithSession(loginUrl(request, 'E-mail en wachtwoord zijn verplicht.'))
  }

  const email = resolveLoginEmail(submittedLogin)
  enterPhase('supabase_client')
  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(updates) {
          for (const { name, value, options } of updates) {
            request.cookies.set(name, value)
            sessionCookies.set(name+'|'+(options.domain??'')+'|'+(options.path??'/'),{name,value,options})
          }
        },
      },
    },
  ) as Awaited<ReturnType<typeof createClient>>
  async function signOutDeniedSession(){
    // The pinned SDK cannot take a signal for sign-out. Do not retain a
    // session on timeout or on a resolved response without cookie deletion.
    try { await withRequestDeadline(2500, () => supabase.auth.signOut(), request.signal) }
    finally { discardNewSession() }
  }
  const ip = request.headers.get('cf-connecting-ip')
    || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || request.headers.get('x-real-ip')
    || null
  const approximateLocation = [
    request.headers.get('cf-ipcity'),
    request.headers.get('cf-region'),
    request.headers.get('cf-ipcountry'),
  ].filter(Boolean).join(', ') || null
  const latitude = request.headers.get('cf-iplatitude')
  const longitude = request.headers.get('cf-iplongitude')
  const userAgent = request.headers.get('user-agent')

  const notify = async (
    outcome: 'success' | 'failure' | 'blocked' | 'denied',
    reason: string,
  ) => {
    const notificationStartedAt = Date.now()
    const delivered = await sendSecurityLoginEmail({
      outcome,
      login: submittedLogin,
      canonicalLogin: email,
      portal: 'admin',
      ip: ip ?? undefined,
      approximateLocation: approximateLocation ?? undefined,
      latitude: latitude ?? undefined,
      longitude: longitude ?? undefined,
      userAgent: userAgent ?? undefined,
      reason,
    }).catch(() => false)
    console.info('[admin-login] security notification timing', {
      outcome,
      durationMs: Date.now() - notificationStartedAt,
      delivered,
    })
  }

  enterPhase('password_auth')
  const { data, error } = await withRequestDeadline(8_000, () => supabase.auth.signInWithPassword({ email, password }), request.signal)
  if (error || !data.user) {
    discardNewSession()
    enterPhase('failure_notification')
    await notify('failure', 'invalid_credentials')
    return redirectWithSession(loginUrl(request, 'Foute logingegevens of u heeft geen toegang tot deze rol.'))
  }

  enterPhase('admin_access')
  const [{ data: profileRows, error: profileError }, { data: isOwner }] = await withRequestDeadline(4_500, signal => Promise.all([
    requestQueryOnce(supabase.rpc('upt_current_profile'), signal),
    requestQueryOnce(supabase.rpc('upt_current_is_owner'), signal),
  ]), request.signal)
  const profile = profileRows?.[0] ?? null

  const hasAdminAccess = Boolean(
    isOwner === true || (!profileError && profile?.approved === true && profile.role === 'admin'),
  )

  if (!hasAdminAccess) {
    enterPhase('denied_notification')
    await notify('denied', 'wrong_portal')
    await signOutDeniedSession()
    return redirectWithSession(loginUrl(request, 'Foute logingegevens of u heeft geen toegang tot deze rol.'))
  }

  enterPhase('role_mode')
  const { data: roleMode, error: roleModeError } = await withRequestDeadline(4_500, signal =>
    requestQueryOnce(supabase.rpc('upt_set_admin_role_mode', { p_role: 'admin' }), signal), request.signal)

  if (roleModeError || roleMode !== 'admin') {
    enterPhase('role_mode_notification')
    await notify('denied', 'role_mode_error')
    await signOutDeniedSession()
    return redirectWithSession(loginUrl(request, 'De beheerdermodus kon niet worden geactiveerd.'))
  }

  enterPhase('success_audit')
  try {
    const { error: auditError } = await withRequestDeadline(2000, signal =>
      supabase.rpc('upt_admin_login_success', {
        p_login: email,
        p_ip: ip ?? undefined,
        p_location: approximateLocation ?? undefined,
        p_user_agent: userAgent ?? undefined,
      }).retry(false).abortSignal(signal), request.signal)
    if (auditError) console.error('[admin-login] success audit rejected')
  } catch {
    // Audit acknowledgement is best-effort after the approved role was confirmed.
    // Log neither login details nor the potentially private backend reply.
    console.error('[admin-login] success audit unavailable')
  }

  enterPhase('success_notification')
  try {
    await notify('success', 'login_success')
  } catch {
    console.error('[admin-login] success notification failed')
  }

  enterPhase('redirect')
  const destination = isOwner === true
    ? new URL('/maker-mode?portal=admin', origin)
    : new URL('/admin', origin)

  console.info('[admin-login] completed', { durationMs: Date.now() - startedAt, destination: isOwner === true ? 'maker' : 'admin' })
  return redirectWithSession(destination)
  } catch {
    discardNewSession()
    // Transport errors may contain credentials, identifiers or raw service replies.
    console.error('[admin-login] unhandled failure', {
      phase,
      durationMs: Date.now() - startedAt,
    })
    return redirectWithSession(loginUrl(request, `Admin-login kon niet worden verwerkt (fase: ${phase}). Probeer opnieuw.`))
  }
}
