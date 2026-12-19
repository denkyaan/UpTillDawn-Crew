import { NextResponse, type NextRequest } from 'next/server'
import type { EmailOtpType } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/crew-server'
import { safeAuthReturnPath } from '@/lib/auth-return-path'

const EMAIL_OTP_TYPES = new Set<EmailOtpType>([
  'email',
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
])

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const code = params.get('code')
  const tokenHash = params.get('token_hash')
  const rawType = params.get('type')
  const type = rawType && EMAIL_OTP_TYPES.has(rawType as EmailOtpType)
    ? rawType as EmailOtpType
    : null

  const requested = safeAuthReturnPath(params.get('next'), request.nextUrl.origin)
  const isRecovery = type === 'recovery' || params.get('next') === '/auth/reset-password'
  const invalidLink = () => {
    const target = isRecovery
      ? '/forgot-password?error=invalid_or_expired'
      : '/verify-email?error=De%20link%20is%20ongeldig%20of%20verlopen.'
    return NextResponse.redirect(new URL(target, request.nextUrl.origin))
  }
  // An incomplete link cannot be used; its retry screen does not depend on
  // creating a session client or contacting the authentication service.
  if (params.has('error') || (!code && !(tokenHash && type))) return invalidLink()

  const supabase = await createClient()
  const result = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && type ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type }) : null
  if (result?.error !== null) return invalidLink()

  if (isRecovery) {
    return NextResponse.redirect(new URL('/auth/reset-password', request.nextUrl.origin))
  }

  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError || !user) {
    return NextResponse.redirect(new URL('/verify-email', request.nextUrl.origin))
  }
  // Direct profile reads are intentionally restricted. Use the same signed,
  // user-scoped profile lookup as portal sign-in, even before approval.
  const { data: rows, error: profileError } = await supabase.rpc('upt_current_profile')
  const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null
  const profile = row?.id === user.id ? row : null
  if (profile?.account_blocked === true) {
    return NextResponse.redirect(new URL('/disabled', request.nextUrl.origin))
  }
  if (profileError || profile?.approved !== true) {
    return NextResponse.redirect(new URL('/pending-approval', request.nextUrl.origin))
  }

  return NextResponse.redirect(new URL(requested, request.nextUrl.origin))
}
