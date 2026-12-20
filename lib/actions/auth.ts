// ============================================================
// Auth Actions — Server Actions (App Router)
// All domain validation and session logic lives here.
// These run SERVER-SIDE only — never expose to client directly.
// ============================================================

'use server'

import { redirect } from 'next/navigation'
import { cache } from 'react'
import { cookies, headers } from 'next/headers'
import { isChunkLike } from '@supabase/ssr'
import { createClient, createLogoutClient } from '@/lib/supabase/crew-server'
import { requestQueryOnce, withRequestDeadline } from '@/lib/request-deadline'
import { passwordPolicyMessage } from '@/lib/password-policy'
import { sendSecurityLoginEmail } from '@/lib/security-login-email'
import { markSaveSuccess } from '@/lib/save-success'
import { resolveLoginEmail } from '@/lib/maker-login'
import { authCallbackOrigin } from '@/lib/auth-callback-origin'

function extractName(email: string): string {
    const local = email.split('@')[0]
    return local.split('.').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(' ').slice(0, 200)
}

function appOrigin(requested: unknown = null): string | null {
    const alternate = process.env.UPT_MIGRATION_EMAIL_CALLBACK_READY === 'true' ? requested : null
    return authCallbackOrigin(process.env.NEXT_PUBLIC_APP_URL, process.env.NEXT_PUBLIC_SUPABASE_URL, alternate)
}

async function lookupIpLocation(ip: string | null) {
    const apiKey = process.env.GEOAPIFY_API_KEY
    if (!apiKey || !ip) return null

    try {
        return await withRequestDeadline(2000, async signal => {
            const url = new URL('https://api.geoapify.com/v1/ipinfo')
            url.searchParams.set('ip', ip)
            url.searchParams.set('apiKey', apiKey)
            url.searchParams.set('lang', 'nl')

            const response = await fetch(url, { signal, cache: 'no-store' })
            if (!response.ok) return null
            const payload = await response.json() as {
                city?: { name?: unknown }
                state?: { name?: unknown }
                country?: { name?: unknown }
                postcode?: unknown
            } | null
            const parts = [
                payload?.city?.name,
                payload?.postcode,
                payload?.state?.name,
                payload?.country?.name,
            ].flatMap(value => typeof value === 'string' && value.trim() ? [value.trim().slice(0, 100)] : [])
            return parts.join(', ') || null
        })
    } catch {
        return null
    }
}

async function requestSecurityContext() {
    const h = await headers()
    const forwarded = h.get('x-forwarded-for')?.split(',')[0]?.trim()
    const ip = h.get('cf-connecting-ip') || forwarded || h.get('x-real-ip') || null
    const city = h.get('cf-ipcity')
    const region = h.get('cf-region')
    const country = h.get('cf-ipcountry')
    const cloudflareLocation = [city, region, country].filter(Boolean).join(', ') || null
    const approximateLocation = cloudflareLocation || await lookupIpLocation(ip)
    return { ip, approximateLocation, userAgent: h.get('user-agent') }
}

// The admin-login security migration can be newer than a checked-in generated
// Supabase type snapshot. Keep this small compatibility wrapper isolated here;
// regenerate crew-database.ts from the deployed schema when available.
async function adminSecurityRpc<T>(supabase: Awaited<ReturnType<typeof createClient>>, fn: string, args: Record<string, unknown>) {
    const rpc = supabase.rpc.bind(supabase) as unknown as (name: string, params: Record<string, unknown>) => Promise<{ data: T | null; error: { message?: string } | null }>
    return rpc(fn, args)
}


function signUpError(error: { code?: string; status?: number; message?: string }) {
    const code = String(error.code || '').toLowerCase()
    const message = String(error.message || '').toLowerCase()

    if (
        code === 'user_already_exists' ||
        code === 'email_exists' ||
        message.includes('already registered') ||
        message.includes('already been registered')
    ) {
        return {
            error: 'Er bestaat al een account met dit e-mailadres. Log in of gebruik wachtwoord herstellen.',
            code: 'account_exists',
        }
    }

    if (
        code === 'over_email_send_rate_limit' ||
        error.status === 429 ||
        message.includes('rate limit')
    ) {
        return {
            error: 'De verificatiemail kan nu niet worden verzonden omdat de e-maildienst tijdelijk te veel verzoeken ontvangt. Wacht enkele minuten en probeer opnieuw.',
            code: 'email_rate_limit',
        }
    }

    if (
        code === 'unexpected_failure' &&
        (
            message.includes('testing emails') ||
            message.includes('verify a domain')
        )
    ) {
        return {
            error: 'Registratie kan niet worden afgerond omdat de verificatiemail niet kan worden verzonden. De e-maildienst staat momenteel in testmodus en accepteert nog niet alle e-mailadressen. Neem contact op met de beheerder of probeer een toegestaan testadres.',
            code: 'email_delivery_test_mode',
        }
    }

    const technicalFailure = {
        error: 'Registratie is mislukt door een technische fout bij de authenticatieservice. Probeer opnieuw; blijft dit gebeuren, meld foutcode signup_auth_error aan de beheerder.',
        code: code === 'unexpected_failure' ? 'signup_auth_error' : code || 'signup_auth_error',
    }
    // Transport failures don't establish that test-mode or a form field caused the error.
    if (code === 'unexpected_failure') return technicalFailure

    if (
        code === 'email_address_invalid' ||
        code === 'validation_failed' ||
        message.includes('invalid email')
    ) {
        return {
            error: 'Dit e-mailadres is niet geldig. Controleer het adres en probeer opnieuw.',
            code: 'invalid_email',
        }
    }

    if (code === 'weak_password' || message.includes('password')) {
        return {
            error: 'Het wachtwoord voldoet niet aan de beveiligingsvereisten. Kies een sterker wachtwoord en probeer opnieuw.',
            code: 'weak_password',
        }
    }

    if (code === 'signup_disabled' || message.includes('signups not allowed') || message.includes('signup is disabled')) {
        return {
            error: 'Nieuwe registraties zijn momenteel uitgeschakeld. Neem contact op met de beheerder.',
            code: 'signup_disabled',
        }
    }

    if (code === 'captcha_failed' || message.includes('captcha')) {
        return {
            error: 'De beveiligingscontrole is mislukt. Vernieuw de pagina en probeer opnieuw.',
            code: 'captcha_failed',
        }
    }

    return technicalFailure
}

// ── Sign Up ──────────────────────────────────────────────────
export async function signUp(formData: FormData) {
    const email = String(formData.get('email') || '').trim().toLowerCase()
    const password = String(formData.get('password') || '')
    const confirmPassword = String(formData.get('confirm_password') || '')
    const fullName = String(formData.get('full_name') || '').trim() || extractName(email)
    if (!email || !password) return { error: 'E-mail en wachtwoord zijn verplicht.' }
    if (!fullName || fullName.length > 200) return { error: 'Volledige naam moet tussen 1 en 200 tekens bevatten.' }
    const passwordError = passwordPolicyMessage(password)
    if (passwordError) return { error: passwordError }
    if (confirmPassword && password !== confirmPassword) return { error: 'Wachtwoorden komen niet overeen.' }
    const origin = appOrigin(formData.get('_callback_origin'))
    if (!origin) return { error: 'De applicatieconfiguratie is onvolledig. Neem contact op met de beheerder.' }
    const confirmationUnknown = {
        error: 'Registratie kon niet worden bevestigd. Controleer eerst je inbox en spammap op de verificatiemail voordat je opnieuw probeert.',
        code: 'signup_not_confirmed',
    }
    const result = await withRequestDeadline(10000, async signal => {
        const supabase = await createClient()
        signal.throwIfAborted()
        return supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${origin}/auth/callback`, data: { full_name: fullName, pwa_install_prompt_pending: true } } })
    }).catch(() => null)
    if (!result) return confirmationUnknown
    const { data, error } = result
    if (error) return signUpError(error)
    const accountId = data?.user?.id
    if (typeof accountId !== 'string' || !accountId.trim()) return confirmationUnknown
    return {
        success: true,
        redirectTo: data.session ? '/pending-approval' : '/verify-email',
        userId: accountId,
    }
}

// ── Sign In ──────────────────────────────────────────────────
export async function signIn(formData: FormData) {
    const submittedEmail = String(formData.get('email') || '').trim().toLowerCase()
    const email = resolveLoginEmail(submittedEmail)
    const password = String(formData.get('password') || '')
    const requestedPortal = String(formData.get('portal') || 'staff').toLowerCase()
    if (!['staff', 'responsible', 'admin', 'promotion', 'administration'].includes(requestedPortal)) return { error: 'Ongeldig inlogportaal.', code: 'invalid_portal' }
    if (!submittedEmail || !password) return { error: 'E-mail en wachtwoord zijn verplicht.' }

    const unavailable = {
        error: 'De aanmeldservice is tijdelijk niet bereikbaar. Probeer opnieuw zodra de verbinding hersteld is.',
        code: 'auth_temporarily_unavailable',
    }
    const signed = await withRequestDeadline(10000, async signal => {
        const supabase = await createClient()
        signal.throwIfAborted()
        const security = await requestSecurityContext()
        signal.throwIfAborted()
        const result = await supabase.auth.signInWithPassword({ email, password })
        return { supabase, security, result }
    }).catch(() => null)
    if (!signed || signed.result?.error === undefined) return unavailable
    const {supabase, security, result: {data, error}} = signed
    const accountId = data?.user?.id
    if (!error && (typeof accountId !== 'string' || !accountId.trim())) return unavailable

    const notifySecurity = async (outcome: 'success' | 'failure' | 'blocked' | 'denied', reason?: string) => {
        const context = security
        await sendSecurityLoginEmail({
            outcome,
            login: submittedEmail,
            canonicalLogin: email,
            portal: (requestedPortal === 'promotion' ? 'staff' : requestedPortal === 'administration' ? 'admin' : requestedPortal) as 'staff' | 'responsible' | 'admin',
            ip: context.ip,
            approximateLocation: context.approximateLocation,
            userAgent: context.userAgent,
            reason: reason ?? null,
        })
    }
    if (error) {
        // An upstream outage/rate limit is not an invalid password or a denied role.
        // Keep credential and authorization failures indistinguishable, but do
        // not tell a valid user that their role was rejected when Auth is down.
        const status = error?.status ?? 0
        const authCode = String(error?.code || '').toLowerCase()
        if (status === 429 || authCode.includes('rate_limit')) {
            return { error: 'De aanmeldservice ontvangt tijdelijk te veel aanvragen. Probeer over enkele minuten opnieuw.', code: 'auth_rate_limited' }
        }
        const message = typeof error.message === 'string' ? error.message : ''
        if (!message.trim() || status >= 500 || /network|fetch failed|timed? out|connection|context canceled/i.test(message)) {
            return unavailable
        }
        const unverifiedEmail = message.includes('Email not confirmed')
        const invalidCredentials = message.includes('Invalid login credentials')
        await notifySecurity('failure', unverifiedEmail ? 'email_not_confirmed' : invalidCredentials ? 'invalid_credentials' : 'auth_failure')
        if (requestedPortal === 'admin' || requestedPortal === 'responsible') return { error: 'Foute logingegevens of u heeft geen toegang tot deze rol.', code: 'invalid_credentials_or_role' }
        if (unverifiedEmail) return { error: 'Verifieer eerst je e-mailadres.', code: 'email_not_confirmed' }
        if (invalidCredentials) return { error: 'Onjuist e-mailadres of wachtwoord.', code: 'invalid_credentials' }
        return { error: 'Aanmelden mislukt. Probeer opnieuw.' }
    }

    const clearUnconfirmedSession = () => withRequestDeadline(2500, () => supabase.auth.signOut({scope:'local'})).catch(() => null)
    const access = await withRequestDeadline(4500, signal => Promise.all([
        requestQueryOnce(supabase.rpc('upt_current_profile'), signal),
        requestQueryOnce(supabase.rpc('upt_current_is_owner'), signal),
    ])).catch(() => null)
    if (!access?.[0] || !access[1]) {
        await clearUnconfirmedSession()
        return unavailable
    }
    const [{ data: profileRows, error: profileError }, { data: isOwner, error: ownerError }] = access
    const profile = profileRows?.[0] ?? null
    if (ownerError) { await notifySecurity('denied', 'owner_lookup_error'); await clearUnconfirmedSession(); return { error: 'Makerrechten konden niet worden gecontroleerd. Probeer opnieuw.', code: 'owner_lookup_error' } }
    if (profileError || !profile) { await notifySecurity('denied', 'profile_error'); await clearUnconfirmedSession(); return { error: 'Je profiel kon niet worden geladen. Probeer opnieuw.', code: 'profile_error' } }
    if (profile.account_blocked && isOwner !== true) { await notifySecurity('denied', 'account_blocked'); await clearUnconfirmedSession(); return { error: 'ACCOUNT GEBLOKKEERD', code: 'account_blocked' } }
    if (!profile.approved && isOwner !== true) {
        await notifySecurity('denied', 'account_not_approved')
        if (requestedPortal === 'staff') {
            return { success: true, redirectTo: '/pending-approval', code: 'account_not_approved' }
        }
        await clearUnconfirmedSession()
        return { error: 'ACCOUNT NOG NIET GOEDGEKEURD', code: 'account_not_approved' }
    }

    const role = profile.role
    const hasPermanentAdminAccess = isOwner === true || (profile.approved === true && role === 'admin')
    let assignedPortalAccess = false
    if ((requestedPortal === 'promotion' || requestedPortal === 'administration') && !hasPermanentAdminAccess) {
        const lookup = await withRequestDeadline(4000, signal => requestQueryOnce(supabase.rpc('upt_my_portal_assignments'), signal)).catch(() => null)
        const assignments = lookup?.data
        if (!lookup || lookup.error || !Array.isArray(assignments) || assignments.some(entry =>
            !entry || typeof entry !== 'object' || typeof entry.portal !== 'string' ||
            typeof entry.role !== 'string' || typeof entry.approved !== 'boolean' ||
            !(entry.revoked_at === null || typeof entry.revoked_at === 'string'))) {
            await notifySecurity('denied', 'portal_access_unavailable')
            await clearUnconfirmedSession()
            return { error: 'Aanmelden mislukt. Probeer opnieuw.', code: 'portal_access_unavailable' }
        }
        assignedPortalAccess = assignments.some(entry =>
            entry.portal === requestedPortal && entry.approved === true && entry.revoked_at === null &&
            (requestedPortal === 'promotion' ? ['promoter', 'admin'].includes(entry.role) : ['administrative_staff', 'admin'].includes(entry.role)))
    }
    const allowed = requestedPortal === 'promotion' || requestedPortal === 'administration' ? (assignedPortalAccess || hasPermanentAdminAccess) : requestedPortal === 'admin' ? hasPermanentAdminAccess : requestedPortal === 'responsible' ? role === 'responsible_lead' || hasPermanentAdminAccess : role === 'staff' || role === 'responsible_lead' || hasPermanentAdminAccess
    if (!allowed) {
        await notifySecurity('denied', 'wrong_portal')
        await clearUnconfirmedSession()
        return { error: requestedPortal === 'admin' || requestedPortal === 'responsible' ? 'Foute logingegevens of u heeft geen toegang tot deze rol.' : 'Dit account heeft geen toegang tot het gekozen portaal.', code: 'wrong_portal' }
    }

    if (hasPermanentAdminAccess) {
        const requestedRoleMode = requestedPortal === 'admin' || requestedPortal === 'administration' ? 'admin' : requestedPortal === 'responsible' ? 'responsible_lead' : 'staff'
        const roleMode = await withRequestDeadline(4500, signal =>
            requestQueryOnce(supabase.rpc('upt_set_admin_role_mode', { p_role: requestedRoleMode }), signal)).catch(() => null)
        if (!roleMode || roleMode.error || roleMode.data !== requestedRoleMode) { await notifySecurity('denied', 'role_mode_error'); await clearUnconfirmedSession(); return { error: 'De gekozen rolweergave kon niet worden geactiveerd.', code: 'role_mode_error' } }
    }

    if (requestedPortal === 'admin') {
        const context = security
        await adminSecurityRpc(supabase, 'upt_admin_login_success', { p_login: email, p_ip: context.ip ?? null, p_location: context.approximateLocation ?? null, p_user_agent: context.userAgent ?? null })
    }

    await notifySecurity('success', 'login_success')

    // Save the selected portal at the authenticated server action boundary.
    // The PWA can close before client-side route tracking runs; the launch
    // preference is account-bound and re-authorized by the server on reopen.
    const workspace = requestedPortal === 'administration' || requestedPortal === 'promotion'
        ? requestedPortal : requestedPortal === 'admin' ? 'admin' : 'events'
    ;(await cookies()).set('uptilldawn-last-workspace', accountId + ':' + workspace,
        { path: '/', sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 90 })

    const redirectTo = isOwner === true
        ? `/maker-mode?portal=${requestedPortal}`
        : requestedPortal === 'promotion' || requestedPortal === 'administration'
            ? '/portals/' + requestedPortal
            : requestedPortal === 'admin'
                ? '/admin'
                : '/'

    return { success: true, redirectTo }
}

export async function signInAdmin(formData: FormData) {
    const adminForm = new FormData()
    adminForm.set('email', String(formData.get('email') || ''))
    adminForm.set('password', String(formData.get('password') || ''))
    adminForm.set('portal', 'admin')

    const result = await signIn(adminForm)
    if (result?.error) {
        const params = new URLSearchParams({ error: result.error })
        redirect(`/login/admin?${params.toString()}`)
    }

    redirect(result?.redirectTo || '/admin')
}

// ── Sign Out ──────────────────────────────────────────────────
export async function signOut() {
    const cookieStore = await cookies()
    try {
        await withRequestDeadline(3500, async signal => {
            const supabase = await createLogoutClient(signal)
            signal.throwIfAborted()
            await supabase.auth.signOut()
        })
    } catch {
        // Local logout still works. This does not confirm remote revocation.
    }
    const projectUrl = URL.parse(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')
    if (projectUrl && (projectUrl.protocol === 'https:' || projectUrl.protocol === 'http:')) {
        const storageKey = `sb-${projectUrl.hostname.split('.')[0]}-auth-token`
        for (const { name } of cookieStore.getAll()) {
            if (isChunkLike(name, storageKey) || isChunkLike(name, `${storageKey}-code-verifier`)) cookieStore.delete(name)
        }
    }
    cookieStore.delete('uptilldawn-admin-edit-mode')
    cookieStore.delete('uptilldawn-admin-edit-role')
    cookieStore.delete('uptilldawn-last-workspace')
    cookieStore.delete('uptilldawn-last-portal')
    redirect('/login')
}

const mailDeliveryUnconfirmed = {
    error: 'Verzending niet bevestigd. Controleer je inbox en spammap voordat je opnieuw probeert.',
    code: 'mail_delivery_unconfirmed',
} as const

// ── Forgot Password ──────────────────────────────────────────
export async function forgotPassword(formData: FormData) {
    const submittedEmail = String(formData.get('email') || '').trim().toLowerCase(); if (!submittedEmail) return { error: 'Vul je e-mailadres in.' }
    const email = resolveLoginEmail(submittedEmail)
    const origin = appOrigin(formData.get('_callback_origin')); if (!origin) return { error: 'De applicatieconfiguratie is onvolledig. Neem contact op met de beheerder.' }
    const unavailable = { error: 'De herstelmail kon niet worden verstuurd. Probeer het later opnieuw.' }
    try {
        const result = await withRequestDeadline(10000, async signal => {
            const supabase = await createClient()
            signal.throwIfAborted()
            return supabase.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/callback?next=/auth/reset-password` })
        })
        if (result?.error === null) return { success: true, message: 'Als dit account bestaat, is een herstel-link naar het e-mailadres verstuurd.' }
        const error=result?.error
        if(!error)return unavailable
        if (error.status === 429 || error.code === 'over_email_send_rate_limit' || String(error.message??'').toLowerCase().includes('rate limit')) {
            return { error: 'Er is zojuist al een herstelmail verstuurd. Wacht even en gebruik de meest recente herstelmail in je inbox.' }
        }
        return unavailable
    } catch (error) {
        return error instanceof DOMException && error.name === 'TimeoutError' ? mailDeliveryUnconfirmed : unavailable
    }
}

// ── Update Password ──────────────────────────────────────────
export async function updatePassword(formData: FormData) {
    const password = String(formData.get('password') || ''); const confirmPassword = String(formData.get('confirm_password') || '')
    if (password !== confirmPassword) return { error: 'Wachtwoorden komen niet overeen.' }
    const passwordError = passwordPolicyMessage(password)
    if (passwordError) return { error: passwordError }
    const accessUnavailable = { error: 'De herstel-link kon niet worden gecontroleerd. Probeer opnieuw.' }
    const preflight = await withRequestDeadline(2500, async () => {
        const supabase = await createClient()
        return { supabase, verification: await supabase.auth.getUser() }
    }).catch(() => null)
    if (!preflight) return accessUnavailable
    const { supabase, verification } = preflight
    const verificationError = verification?.error
    if (verificationError !== null && verificationError?.status !== 401 && verificationError?.status !== 403) return accessUnavailable
    const user = verification?.data?.user
    if (verificationError !== null || typeof user?.id !== 'string' || !user.id.trim()) return { error: 'De herstel-link is ongeldig of verlopen. Vraag een nieuwe herstel-link aan.' }
    const unconfirmed = { error: 'De wijziging van je wachtwoord kon niet worden bevestigd.', code: 'password_update_unconfirmed' } as const
    // An interrupted response may arrive after the write. Never replay it here.
    const updated = await withRequestDeadline(3500, () => supabase.auth.updateUser({ password })).catch(() => null)
    const error = updated?.error
    if (error && (error.code === 'same_password' || String(error.message??'').toLowerCase().includes('different from the old password'))) {
        return { error: 'Je nieuwe wachtwoord moet verschillen van je huidige wachtwoord.' }
    }
    if (error?.code === 'weak_password') {
        return { error: 'Dit wachtwoord wordt door de beveiligingsregels geweigerd. Kies een sterker en uniek wachtwoord.' }
    }
    if (error !== null || updated?.data?.user?.id !== user.id) return unconfirmed
    // The password update is already confirmed. A failed sign-out must not
    // turn it into a generic failure that encourages resetting it again.
    const confirmSignOut=async(scope:'global'|'local')=>{
        try {
            const result=await withRequestDeadline(2500,()=>supabase.auth.signOut({scope}))
            return result?.error===null
        }
        catch { return false }
    }
    const globalConfirmed=await confirmSignOut('global')
    const localConfirmed=globalConfirmed||await confirmSignOut('local')
    try {
        const cookieStore=await cookies()
        cookieStore.delete('uptilldawn-admin-edit-mode')
        cookieStore.delete('uptilldawn-admin-edit-role')
        if(globalConfirmed) await markSaveSuccess()
    } catch { /* preference cookies and the toast are not evidence of a password change */ }
    if(!globalConfirmed)return {success:true,sessionWarning:localConfirmed?'other_devices':'this_device'} as const
    return { success: true, message: 'Wachtwoord is bijgewerkt. Log opnieuw in.' }
}

// ── Resend Verification Email ────────────────────────────────
export async function resendVerificationEmail(formData: FormData) {
    const submittedEmail = String(formData.get('email') || '').trim().toLowerCase(); if (!submittedEmail) return { error: 'Vul je e-mailadres in.' }
    const email = resolveLoginEmail(submittedEmail)
    const origin = appOrigin(formData.get('_callback_origin')); if (!origin) return { error: 'De applicatieconfiguratie is onvolledig. Neem contact op met de beheerder.' }
    const unavailable = { error: 'De verificatiemail kon niet worden verstuurd. Probeer opnieuw.' }
    try {
        const result = await withRequestDeadline(10000, async signal => {
            const supabase = await createClient()
            signal.throwIfAborted()
            return supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${origin}/auth/callback` } })
        })
        if (result?.error !== null) return unavailable
        return { success: true, message: 'Verificatiemail opnieuw verstuurd.' }
    } catch (error) {
        return error instanceof DOMException && error.name === 'TimeoutError' ? mailDeliveryUnconfirmed : unavailable
    }
}

// ── Get Current User with Profile ────────────────────────────
export async function enterNormalAppFromMakerSession(formData: FormData) {
    const requestedPortal = String(formData.get('portal') || 'admin').toLowerCase()
    const portal = requestedPortal === 'staff' || requestedPortal === 'responsible' || requestedPortal === 'admin' || requestedPortal === 'promotion' || requestedPortal === 'administration'
        ? requestedPortal
        : 'admin'

    const assignedPortal=portal==='administration'||portal==='promotion'
    const roleMode = (portal === 'admin' || portal === 'administration') ? 'admin' : portal === 'responsible' ? 'responsible_lead' : 'staff'
    const transition = await withRequestDeadline(5000, async signal => {
        const supabase = await createClient()
        signal.throwIfAborted()
        const session = await supabase.auth.getUser()
        signal.throwIfAborted()
        const user = session?.data?.user
        if (session?.error || !user) return { status: 'login' } as const

        const owner = await requestQueryOnce(supabase.rpc('upt_current_is_owner'), signal)
        signal.throwIfAborted()
        if (owner?.error || owner?.data !== true) return { status: 'unauthorized' } as const

        const receipt = await requestQueryOnce(supabase.rpc('upt_set_admin_role_mode', { p_role: roleMode }), signal)
        signal.throwIfAborted()
        if (receipt?.error || receipt?.data !== roleMode) return { status: 'unconfirmed' } as const
        return { status: 'confirmed', userId: user.id } as const
    }).catch(() => null)
    if (transition?.status === 'login') redirect(`/login/${portal}`)
    if (transition?.status === 'unauthorized') redirect('/unauthorized')
    if (transition?.status !== 'confirmed') redirect(`/maker-mode?portal=${portal}&error=role-mode`)

    ;(await cookies()).set('uptilldawn-last-workspace',transition.userId+':'+(assignedPortal?portal:portal==='admin'?'admin':'events'),
        {path:'/',sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:60*60*24*90})
    redirect(assignedPortal ? '/portals/'+portal : portal === 'admin' ? '/admin' : '/')
}

// The private Next middleware verifies the signed session before the page
// renders. PostgREST independently validates the same bearer JWT again before
// executing this SQL INVOKER RPC; profile/owner/role all come from DB-backed,
// self-scoped functions. Avoid repeating local JWT crypto in every SSR request
// and replace 2-3 database roundtrips with a single authoritative read.
type VerifiedSessionContextRow = {
    id: string
    full_name: string | null
    phone_number: string | null
    profile_photo_url: string | null
    approved: boolean
    role: string
    account_blocked: boolean
    verified_email: string | null
    is_owner: boolean
    effective_role: string | null
}

export const getCurrentUser = cache(async function getCurrentUser() {
    // API routes are intentionally excluded from middleware auth. Anonymous
    // requests must not each trigger a costly, doomed PostgREST session RPC.
    // This is a NEGATIVE-ONLY check, never authentication by cookie presence:
    // every present/forged session still goes through the signed-JWT,
    // RLS-authorized upt_current_session_context() verification below.
    // Use the same standard/chunked @supabase/ssr cookie name shape as
    // lib/supabase/middleware.ts; do not accept PKCE verifier cookies.
    const hasSessionCookie = (await cookies()).getAll().some(cookie =>
        /^sb-[a-z0-9]+-auth-token(?:\.\d+)?$/i.test(cookie.name) &&
        cookie.value.length > 0,
    )
    if (!hasSessionCookie) return null
    const supabase = await createClient()
    const readContext = supabase.rpc.bind(supabase) as unknown as
        (fn: 'upt_current_session_context') => Promise<{
            data: VerifiedSessionContextRow[] | null
            error: { message?: string } | null
        }>
    const { data: records, error } = await readContext('upt_current_session_context')
    const profile = records?.[0] ?? null
    if (error || !profile || !profile.id ||
        !['staff', 'responsible_lead', 'admin'].includes(profile.role)) return null

    const { verified_email: verifiedEmail, is_owner: ownerFlag,
        effective_role: trustedEffectiveRole, ...publicProfile } = profile
    const realRole = publicProfile.role
    // Keep the Maker separate from the Head Admin: a bad ordinary approval
    // flag must not strand the Owner, and staff preview is not admin access.
    const isOwner = ownerFlag === true
    if (profile.account_blocked && !isOwner) return null
    if (!profile.approved && !isOwner) return null

    const hasPermanentAdminAccess = realRole === 'admin' || isOwner
    const storedRole = hasPermanentAdminAccess ? trustedEffectiveRole : realRole
    const effectiveRole = storedRole === 'responsible_lead'
        ? 'responsible_lead'
        : storedRole === 'staff'
            ? 'staff'
            : storedRole === 'admin'
                ? 'admin'
                : realRole
    const roles = [effectiveRole === 'staff' ? 'employee' : effectiveRole]

    return {
        ...publicProfile,
        approved: profile.approved || isOwner,
        role: effectiveRole,
        realRole,
        roleMode: effectiveRole,
        id: profile.id,
        email: verifiedEmail || '',
        roles,
        isAdmin: effectiveRole === 'admin',
        realIsAdmin: hasPermanentAdminAccess,
        isOwner,
        isEditMode: false,
    }
})
