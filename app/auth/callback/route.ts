import { NextResponse, type NextRequest } from 'next/server'
import type { EmailOtpType } from '@supabase/supabase-js'
import { createCallbackClient } from '@/lib/supabase/crew-server'
import { safeAuthReturnPath } from '@/lib/auth-return-path'
import { requestQueryOnce, withRequestDeadline } from '@/lib/request-deadline'

const unavailableCopy = 'Aanmelden tijdelijk niet beschikbaar. Probeer opnieuw.'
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
  const redirect = (target: string) => NextResponse.redirect(new URL(target, request.nextUrl.origin), {
    status: 307, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
  })
  const invalidLink = () => {
    const target = isRecovery
      ? '/forgot-password?error=invalid_or_expired'
      : '/verify-email?error=De%20link%20is%20ongeldig%20of%20verlopen.'
    return redirect(target)
  }
  const unavailable = () => redirect(isRecovery
    ? '/forgot-password?error=temporarily_unavailable'
    : '/verify-email?error=' + encodeURIComponent(unavailableCopy))
  // An incomplete link cannot be used; its retry screen does not depend on
  // creating a session client or contacting the authentication service.
  if (params.has('error') || (!code && !(tokenHash && type))) return invalidLink()

  try {
    return await withRequestDeadline(12_000,async signal=>{
      const {supabase,confirm}=await createCallbackClient(signal)
      signal.throwIfAborted()
      const result = code
        ? await supabase.auth.exchangeCodeForSession(code)
        : tokenHash && type ? await supabase.auth.verifyOtp({token_hash:tokenHash,type}) : null
      signal.throwIfAborted()
      if(result?.error!==null){
        const status=result?.error?.status
        return result?.error?.name==='AuthRetryableFetchError'||status===429||(typeof status==='number'&&status>=500)
          ?unavailable():invalidLink()
      }
      if(!result.data.session)return unavailable()
      confirm()

      if(isRecovery)return redirect('/auth/reset-password')

      const {data:{user},error:userError}=await supabase.auth.getUser()
      signal.throwIfAborted()
      if(userError||!user)return redirect('/verify-email')
      confirm()

      // Use only the same signed, user-scoped lookup as portal sign-in.
      const {data:rows,error:profileError}=await requestQueryOnce(supabase.rpc('upt_current_profile'),signal)
      signal.throwIfAborted()
      const row=Array.isArray(rows)&&rows.length===1?rows[0]:null
      const profile=row?.id===user.id?row:null
      if(profile?.account_blocked===true)return redirect('/disabled')
      if(profileError||profile?.approved!==true)return redirect('/pending-approval')
      return redirect(requested)
    },request.signal)
  }catch{return unavailable()}
}
