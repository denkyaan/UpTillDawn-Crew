import { redirect } from 'next/navigation'
import { Clock3, ShieldCheck } from 'lucide-react'
import { createClient } from '@/lib/supabase/crew-server'
import { signOut } from '@/lib/actions/auth'
import { requestUiLocale } from '@/lib/server-locale'
import { requestQueryOnce, withRequestDeadline } from '@/lib/request-deadline'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

const COPY = {
  nl: {
    heading: 'Account wacht op goedkeuring',
    body: 'Je registratie is voltooid. Een beheerder moet je account nog goedkeuren voordat je het crewplatform kunt gebruiken.',
    info: 'Je hoeft geen nieuw account te maken. Zodra je account is goedgekeurd, krijg je bij je volgende bezoek automatisch toegang.',
    logout: 'Uitloggen',
    unavailable: 'De goedkeuringsstatus kon niet worden gecontroleerd.',
    retry: 'Controleer opnieuw',
  },
  fr: {
    heading: 'Compte en attente d’approbation',
    body: 'Votre inscription est terminée. Un administrateur doit encore approuver votre compte avant que vous puissiez utiliser la plateforme crew.',
    info: 'Vous ne devez pas créer un nouveau compte. Dès que votre compte est approuvé, vous aurez automatiquement accès lors de votre prochaine visite.',
    logout: 'Se déconnecter',
    unavailable: 'Le statut d’approbation n’a pas pu être vérifié.',
    retry: 'Vérifier à nouveau',
  },
  en: {
    heading: 'Account awaiting approval',
    body: 'Your registration is complete. An administrator still needs to approve your account before you can use the crew platform.',
    info: 'You do not need to create another account. Once approved, you will automatically get access on your next visit.',
    logout: 'Log out',
    unavailable: 'The approval status could not be checked.',
    retry: 'Check again',
  },
  de: {
    heading: 'Konto wartet auf Freigabe',
    body: 'Deine Registrierung ist abgeschlossen. Ein Administrator muss dein Konto noch freigeben, bevor du die Crew-Plattform verwenden kannst.',
    info: 'Du musst kein neues Konto erstellen. Sobald dein Konto freigegeben wurde, erhältst du beim nächsten Besuch automatisch Zugriff.',
    logout: 'Abmelden',
    unavailable: 'Der Freigabestatus konnte nicht geprüft werden.',
    retry: 'Erneut prüfen',
  },
} as const

function ApprovalRecovery({copy}:{copy:(typeof COPY)[keyof typeof COPY]}){
  return <Card className="w-full max-w-md rounded-2xl border-border shadow-lg">
    <CardHeader><h1 role="alert" className="text-xl font-bold">{copy.unavailable}</h1></CardHeader>
    <CardContent><Button asChild variant="outline" className="w-full rounded-xl">
      <a href="/pending-approval">{copy.retry}</a>
    </Button></CardContent>
  </Card>
}

export default async function PendingApprovalPage() {
  const copy = COPY[await requestUiLocale()]
  const status = await withRequestDeadline(3400, async signal => {
    const supabase = await createClient()
    signal.throwIfAborted()
    const result = await supabase.auth.getUser()
    signal.throwIfAborted()
    const user = result?.data?.user
    if (!user) {
      const confirmedSignedOut = result?.data?.user === null &&
        (result.error === null || result.error?.name === 'AuthSessionMissingError')
      return confirmedSignedOut ? { state: 'signed-out' } as const : null
    }
    if (result.error !== null || !user.id) return null

    const { data: rows, error } = await requestQueryOnce(supabase.rpc('upt_current_session_context'), signal)
    if (error !== null || !Array.isArray(rows)) return null
    const profile = rows.find(row => row?.id === user.id)
    if (!profile || typeof profile.account_blocked !== 'boolean' ||
        typeof profile.approved !== 'boolean' || typeof profile.is_owner !== 'boolean') return null
    return { state: 'verified', profile } as const
  }).catch(() => null)
  if (!status) return <ApprovalRecovery copy={copy}/>
  if (status.state === 'signed-out') redirect('/login')
  const { profile } = status
  if (profile.account_blocked && !profile.is_owner) redirect('/disabled')
  if (profile.approved || profile.is_owner) redirect('/')

  return (
    <Card className="w-full max-w-md rounded-2xl border-border shadow-lg">
      <CardHeader className="items-center space-y-4 text-center">
        <div className="grid h-14 w-14 place-items-center rounded-full border bg-muted">
          <Clock3 className="h-7 w-7" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold">{copy.heading}</h1>
          <p className="text-sm text-muted-foreground">{copy.body}</p>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex gap-3 rounded-xl border bg-muted/40 p-4">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
          <p className="text-sm text-muted-foreground">{copy.info}</p>
        </div>
        <form action={signOut}>
          <Button type="submit" variant="outline" className="w-full rounded-xl">
            {copy.logout}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
