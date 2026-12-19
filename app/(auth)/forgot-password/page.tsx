import ForgotPasswordForm from '@/components/auth/forgot-password-form'
import { requestUiLocale } from '@/lib/server-locale'
import { translateActionUi } from '@/lib/ui-translation-catalog-actions'

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ForgotPasswordPage({ searchParams }: Props) {
  const params = await searchParams
  const initialError = params.error === 'invalid_or_expired'
    ? translateActionUi('De herstel-link is ongeldig of verlopen. Vraag een nieuwe herstel-link aan.', await requestUiLocale())
    : params.error === 'temporarily_unavailable'
      ? translateActionUi('Aanmelden tijdelijk niet beschikbaar. Probeer opnieuw.', await requestUiLocale())
      : null

  return <ForgotPasswordForm initialError={initialError} />
}
