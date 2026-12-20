import {withRequestDeadline} from '@/lib/request-deadline'
import {confirmedGodProposalPull,confirmedGodProposalRef,godProposalUnconfirmed,godPublicationBranch,godPublicationMainDistance,godPublicationReceipt,godPublicationUnconfirmed} from '@/lib/god-source-proposal-receipt'
import {readGodProviderHistory} from '@/lib/god-studio-history'
import {readGodSourceWorkflowChecks} from '@/lib/god-studio-workflow-checks'
import {godEvidenceReadCredential,godPersonalWriteStatus,godOverviewSavedGitHubRead,godProposalReadCredential,godGitHubConnectionStatus} from '@/lib/god-managed-github-read'
import { z } from 'zod'
import {readGodSourceFile} from '@/lib/god-source-file'
import { authorizeStudio, github, repositoryCredential, StudioError, studioBody, studioFailure, studioManagedGitHubEnv, studioPublicRepositoryReader, studioResponse } from '@/lib/god-studio-server'
import { changeSetSchema, editablePath, MAX_SOURCE_BYTES, shaSchema, sourcePath, STUDIO_REPOSITORY } from '@/lib/god-studio'

type GitTree = {sha: string; truncated?: boolean; tree: {path: string; type: string; mode: string; sha: string; size?: number}[]}
type GitCommit = {sha: string; tree: {sha: string}; message: string}
type Run = {id: number; name: string; path: string; head_sha: string; status: string; conclusion: string | null; html_url: string; run_attempt: number}

async function currentHead(credential?: string) {
  return (await github<{object: {sha: string}}>('/git/ref/heads/main', credential)).object.sha
}

export async function GET(request: Request) {
  try {
    const context = await authorizeStudio(request)
    const env = studioManagedGitHubEnv()
    const params = new URL(request.url).searchParams
    const action = params.get('action') || 'tree'
    const proposalRead=params.get('purpose')==='proposal'&&(action==='tree'||action==='file')
    const database=process.env.NEXT_PUBLIC_SUPABASE_URL
    const personalQuery=()=>context.client.rpc('upt_god_repository_secret',{p_token:context.token})
    const readPersonal=()=>withRequestDeadline(3800,signal=>personalQuery().retry(false).abortSignal(signal),request.signal)
    const personalKey=()=>godOverviewSavedGitHubRead(personalQuery,request.signal)
    if (action === 'connection-status') {
      return studioResponse(await godGitHubConnectionStatus(readPersonal,env,database))
    }
    const sourceReader=async()=>{
      const resolved=proposalRead?await godProposalReadCredential(()=>repositoryCredential(context),env,database):
        await godEvidenceReadCredential(personalKey,env,database)
      return {reader:studioPublicRepositoryReader(resolved.credential,!proposalRead&&!resolved.managed),...resolved}
    }
    if (action === 'tree') {
      const pinned=proposalRead&&params.has('ref')?shaSchema.parse(params.get('ref')):null
      const {reader,managed,credential}=await sourceReader()
      const writeCheck=managed&&!proposalRead?godPersonalWriteStatus(readPersonal,(key,signal)=>github('',key,'GET',undefined,signal)):null
      const head=pinned??shaSchema.parse((await reader.read<{object?:{sha?:string}}>('/git/ref/heads/main')).object?.sha)
      const tree = await reader.read<GitTree>(`/git/trees/${head}?recursive=1`)
      if (tree.truncated) throw new StudioError('De repository is te groot om volledig te laden.', 413)
      const write=await writeCheck
      const legacyKey=!managed&&!proposalRead&&Boolean(credential)
      return studioResponse({head,connected:write?write==='verified':legacyKey&&!reader.degraded,
        credentialStored:write?write==='unavailable'?null:write!=='none':legacyKey,
        ...(write?{personalWriteStatus:write}:{}),managedReadConnected:managed&&!reader.degraded,
        repository:STUDIO_REPOSITORY,files:tree.tree.filter(item=>item.type==='blob'&&editablePath(item.path))})
    }
    if (action === 'file') {
      const path = sourcePath.parse(params.get('path'))
      const ref = shaSchema.parse(params.get('ref'))
      const {reader}=await sourceReader()
      const data = await reader.read<unknown>(`/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${ref}`)
      const file=readGodSourceFile(data,path,MAX_SOURCE_BYTES)
      if(file.status==='unsupported')throw new StudioError('Dit bestand kan niet in de teksteditor worden geopend.',413)
      if(file.status==='unconfirmed')throw new StudioError('Het bronbestand kon niet volledig worden gelezen. Probeer opnieuw.',503)
      return studioResponse({path:file.path,sha:file.sha,content:file.content})
    }
    if (action === 'history') {
      const {reader}=await sourceReader()
      const [commits,pulls]=await Promise.all([
        reader.read<unknown>('/commits?sha=main&per_page=30'),
        reader.read<unknown>('/pulls?state=open&per_page=100'),
      ])
      const history=readGodProviderHistory(commits,pulls,STUDIO_REPOSITORY)
      if(!history)throw new StudioError('De versiegeschiedenis kon niet worden geladen.',503)
      return studioResponse(history)
    }
    if (action === 'checks') {
      const sha = shaSchema.parse(params.get('sha'))
      const {reader}=await sourceReader()
      const {workflow_runs: runs} = await reader.read<{workflow_runs: Run[]}>(`/actions/runs?head_sha=${sha}&per_page=100`)
      if(!readGodSourceWorkflowChecks(runs,sha))throw new StudioError('De CI-resultaten konden niet worden geladen.',503)
      return studioResponse({runs: runs.map(({id,name,path,head_sha,status,conclusion,html_url,run_attempt}) => ({id,name,path,head_sha,status,conclusion,html_url,run_attempt}))})
    }
    throw new StudioError('Onbekende actie.')
  } catch (error) {
    if (error instanceof z.ZodError) return studioResponse({error: 'Ongeldige bestandsaanvraag.'}, 400)
    return studioFailure(error)
  }
}

async function createProposal(key: string, base: string, tree: string, title: string) {
  const commit = await github<{sha?:unknown}>('/git/commits', key, 'POST', {message: title, tree, parents: [base]})
  const committed=shaSchema.safeParse(commit?.sha)
  if(!committed.success)throw new StudioError(godProposalUnconfirmed,503)
  const branch = `god-mode/${Date.now()}-${crypto.randomUUID().slice(0,8)}`
  const ref=await github('/git/refs', key, 'POST', {ref: `refs/heads/${branch}`, sha: committed.data})
  if(!confirmedGodProposalRef(ref,branch,committed.data))throw new StudioError(godProposalUnconfirmed,503)
  const pull = await github('/pulls', key, 'POST', {title, head: branch, base: 'main', body: 'Gemaakt in God Mode. Controleer de gewijzigde code en de CI-resultaten vóór publicatie.'})
  const confirmed=confirmedGodProposalPull(pull,STUDIO_REPOSITORY,branch,committed.data)
  if(!confirmed)throw new StudioError(godProposalUnconfirmed,503)
  return {sha:committed.data,branch,...confirmed}
}

export async function POST(request: Request) {
  try {
    const context = await authorizeStudio(request)
    const key = await repositoryCredential(context)
    const raw = await studioBody(request)
    const action = z.object({action: z.enum(['save','restore','publish'])}).parse(raw).action
    if (action === 'save') {
      const {action: _action, ...input} = raw as Record<string, unknown>
      void _action
      const body = changeSetSchema.parse(input)
      if (await currentHead(key) !== body.base) throw new StudioError('Er staat nieuwere code op main. Bewaar je concept en laad de actuele versie.', 409)
      const base = await github<GitCommit>(`/git/commits/${body.base}`, key)
      const original = await github<GitTree>(`/git/trees/${body.base}?recursive=1`, key)
      if (original.truncated) throw new StudioError('De volledige bestandslijst ontbreekt.', 409)
      const entries = body.changes.map(change => {
        const existing = original.tree.find(item => item.path === change.path)
        if (existing && (existing.type !== 'blob' || !['100644','100755'].includes(existing.mode))) throw new StudioError('Dit bestandstype kan niet worden gewijzigd.')
        if (change.content === null && !existing) throw new StudioError('Het te verwijderen bestand bestaat niet.')
        return {path: change.path, mode: existing?.mode || '100644', type: 'blob', ...(change.content === null ? {sha: null} : {content: change.content})}
      })
      const tree = await github<{sha: string}>('/git/trees', key, 'POST', {base_tree: base.tree.sha, tree: entries})
      const target=shaSchema.safeParse(tree?.sha)
      if(!target.success)throw new StudioError(godProposalUnconfirmed,503)
      const proposal = await createProposal(key, body.base, target.data, body.title)
      return studioResponse({ok: true, proposal})
    }
    if (action === 'restore') {
      const body = z.object({action: z.literal('restore'), target: shaSchema, base: shaSchema}).strict().parse(raw)
      if (await currentHead(key) !== body.base) throw new StudioError('Main is gewijzigd. Vernieuw eerst de versiegeschiedenis.', 409)
      const target = await github<GitCommit>(`/git/commits/${body.target}`, key)
      const restoreTree=shaSchema.safeParse(target?.tree?.sha)
      if(!restoreTree.success)throw new StudioError('Onbekende herstelversie.',409)
      const proposal = await createProposal(key, body.base, restoreTree.data, `Herstel broncode naar ${body.target.slice(0,8)}`)
      return studioResponse({ok: true, proposal, notice: 'Herstelt broncode; bestaande databasegegevens worden niet teruggedraaid.'})
    }
    const body = z.object({action: z.literal('publish'), number: z.number().int().positive(), sha: shaSchema}).strict().parse(raw)
    const pull = godPublicationBranch(await github<unknown>(`/pulls/${body.number}`, key), STUDIO_REPOSITORY, body.number, body.sha)
    if (pull.status === 'unavailable') throw new StudioError('GitHub heeft het voorstelnummer niet bevestigd.', 503)
    if (pull.status !== 'confirmed') throw new StudioError('Het voorstel is gewijzigd of al gesloten.', 409)
    const runs = await github<{workflow_runs: (Run & {event: string; head_branch: string})[]}>(`/actions/workflows/fast-change-validation.yml/runs?head_sha=${body.sha}&per_page=100`, key)
    const latest = runs.workflow_runs
      .filter(run => run.head_sha === body.sha && run.head_branch === pull.branch && run.event === 'pull_request')
      .sort((a,b) => b.id - a.id)[0]
    if (!latest || latest.status !== 'completed' || latest.conclusion !== 'success') throw new StudioError('Publiceren kan pas nadat CI main voor precies deze voorstelversie is geslaagd.', 409)
    const comparison = godPublicationMainDistance(await github<unknown>(`/compare/main...${body.sha}`, key))
    if (comparison === null) throw new StudioError('GitHub heeft de vergelijking met Main niet bevestigd.', 503)
    if (comparison !== 0) throw new StudioError('Main is intussen gewijzigd. Werk het voorstel bij op GitHub en laat de tests opnieuw lopen.', 409)
    const merge = godPublicationReceipt(await github<unknown>(`/pulls/${body.number}/merge`, key, 'PUT', {sha: body.sha, merge_method: 'squash'}))
    if (merge.status === 'refused') throw new StudioError('GitHub heeft de wijziging niet samengevoegd.', 409)
    if (merge.status !== 'confirmed') throw new StudioError(godPublicationUnconfirmed, 503)
    return studioResponse({ok: true, sha: merge.sha, notice: 'Code is samengevoegd naar main-test. Eerst CI main en daarna Deploy main; productie blijft onaangeroerd.'})
  } catch (error) {
    if (error instanceof z.ZodError) return studioResponse({error: error.issues[0]?.message || 'Ongeldige wijziging.'}, 400)
    return studioFailure(error)
  }
}
