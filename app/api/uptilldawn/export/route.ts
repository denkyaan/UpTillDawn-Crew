import {exportReadGroup} from '@/lib/administration/export-read-group'
import {withRequestDeadline} from '@/lib/request-deadline'
import {administrativeExportAccess} from '@/lib/administration/export-access'
import {workHoursExportShifts} from '@/lib/work-hours-export-shifts'
import { NextResponse } from 'next/server'
import ExcelJS from 'exceljs'
import { createClient } from '@/lib/supabase/crew-server'
import { allocateTime } from '@/lib/crew-time'
import type { Tables } from '@/types/crew-database'
import { hoursExportReader } from '@/lib/timesheets/export-pages'

const safeHeaders = {'cache-control':'private, no-store', 'x-content-type-options':'nosniff'}
const fail = (message:string,status:number) => new NextResponse(message,{status,headers:safeHeaders})

// Spreadsheet applications can interpret leading =, +, -, or @ as formulas.
// Prefix untrusted text with an apostrophe so exported domain data always stays text.
function safeSpreadsheetText(value: unknown): string {
  const text = value == null ? '' : String(value)
  return /^[=+\-@]/.test(text) ? `'${text}` : text
}

export async function GET(request?:Request) {
  try{return await withRequestDeadline(27_000,exportHours,request?.signal)}
  catch{return fail('Exportgegevens konden niet volledig worden geladen.',503)}
}

async function exportHours(signal:AbortSignal){
  const s = await createClient()
  signal.throwIfAborted()
  const { data: { user }, error: sessionError } = await s.auth.getUser()
  signal.throwIfAborted()
  if (sessionError || !user) return fail('Aanmelden vereist.', 401)

  const access=await administrativeExportAccess(()=>s.rpc('upt_is_approved'),()=>s.rpc('upt_is_admin',{uid:user.id}),signal)
  if(access==='denied')return fail('Geen toegang.',403)
  if(access==='unavailable')return fail('Toegangscontrole tijdelijk niet beschikbaar.',503)

  let sessions: Tables<'work_sessions'>[]
  let breaks: Tables<'break_sessions'>[]
  let transitions: Tables<'workplace_transitions'>[]
  let events: Tables<'events'>[]
  let people: Pick<Tables<'profiles'>, 'id' | 'full_name'>[]
  let shifts: Tables<'shifts'>[]
  let workplaces: Pick<Tables<'workplaces'>, 'id' | 'name'>[]
  let leads: Tables<'responsible_assignments'>[]
  let checkins: Pick<Tables<'check_ins'>, 'id' | 'user_id' | 'event_id' | 'status'>[]
  let briefings: Tables<'briefings'>[]
  let acks: Tables<'briefing_acknowledgements'>[]
  let tasks: Tables<'tasks'>[]
  let assignments: Tables<'task_assignments'>[]

  try {
    ;[sessions, breaks, transitions, events, people, shifts, workplaces, leads, checkins, briefings, acks, tasks, assignments] = await exportReadGroup(signal,readSignal=>{
      const allPages=hoursExportReader(readSignal)
      return Promise.all([
        allPages<Tables<'work_sessions'>>((from, to) => s.from('work_sessions').select('*',{count:'exact'}).order('started_at').order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Tables<'break_sessions'>>((from, to) => s.from('break_sessions').select('*',{count:'exact'}).order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Tables<'workplace_transitions'>>((from, to) => s.from('workplace_transitions').select('*',{count:'exact'}).order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Tables<'events'>>((from, to) => s.from('events').select('*',{count:'exact'}).order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Pick<Tables<'profiles'>, 'id' | 'full_name'>>((from, to) => s.rpc('upt_visible_operational_profiles',undefined,{get:true,count:'exact'}).select('id,full_name').order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Tables<'shifts'>>((from, to) => s.from('shifts').select('*',{count:'exact'}).order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Pick<Tables<'workplaces'>, 'id' | 'name'>>((from, to) => s.from('workplaces').select('id,name',{count:'exact'}).order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Tables<'responsible_assignments'>>((from, to) => s.from('responsible_assignments').select('*',{count:'exact'}).order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Pick<Tables<'check_ins'>, 'id' | 'user_id' | 'event_id' | 'status'>>((from, to) => s.from('check_ins').select('id,user_id,event_id,status',{count:'exact'}).order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Tables<'briefings'>>((from, to) => s.from('briefings').select('*',{count:'exact'}).order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Tables<'briefing_acknowledgements'>>((from, to) => s.from('briefing_acknowledgements').select('*',{count:'exact'}).order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Tables<'tasks'>>((from, to) => s.from('tasks').select('*',{count:'exact'}).order('id').range(from, to).retry(false).abortSignal(readSignal)),
        allPages<Tables<'task_assignments'>>((from, to) => s.from('task_assignments').select('*',{count:'exact'}).order('id').range(from, to).retry(false).abortSignal(readSignal)),
      ])
    })
  } catch {
    return fail('Exportgegevens konden niet volledig worden geladen.', 503)
  }

  signal.throwIfAborted()
  const exportShifts=workHoursExportShifts(sessions,shifts)
  let rows
  try {
    rows = allocateTime(sessions.map(x => ({ ...x, workplace_id: exportShifts.startingWorkplace(x) })), breaks, transitions, Date.now())
  } catch {
    return fail('Tijdregistraties vereisen correctie voor export.', 409)
  }

  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Werkpleksegmenten')
  const headers = ['Datum','Evenement','Medewerker','Werkplek','Rol','Verantwoordelijke','Dienst start','Dienst einde','Brutoduur','Betaalde pauze','Onbetaalde pauze','Netto-uren','Overwerk','Instructies bevestigd','Taken bevestigd','Inklokstatus']
  ws.columns = headers.map(h => ({ header: h, key: h, width: 24 }))

  try {
    for (const row of rows) {
      const event = events.find(e => e.id === row.eventId)
      const shift = exportShifts.forSegment(row)
      const zone = event?.timezone || 'Europe/Brussels'
      const date = new Intl.DateTimeFormat('nl-BE', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' }).format
      const required = briefings.filter(b => b.event_id === row.eventId && b.required && (!b.workplace_id || b.workplace_id === row.workplaceId))
      const own = assignments.filter(a => a.user_id === row.userId && tasks.some(t => t.id === a.task_id && t.event_id === row.eventId && (!t.workplace_id || t.workplace_id === row.workplaceId)))
      const responsibleNames = leads
        .filter(l => l.event_id === row.eventId && l.workplace_id === row.workplaceId)
        .map(l => people.find(p => p.id === l.user_id)?.full_name || l.user_id)
        .join(', ')

      ws.addRow({
        'Datum': date(row.start),
        'Evenement': safeSpreadsheetText(event?.name),
        'Medewerker': safeSpreadsheetText(people.find(p => p.id === row.userId)?.full_name),
        'Werkplek': safeSpreadsheetText(workplaces.find(w => w.id === row.workplaceId)?.name),
        'Rol': safeSpreadsheetText(shift?.role_name),
        'Verantwoordelijke': safeSpreadsheetText(responsibleNames),
        'Dienst start': shift ? date(Date.parse(shift.scheduled_start)) : '',
        'Dienst einde': shift ? date(Date.parse(shift.scheduled_end)) : '',
        'Brutoduur': row.grossSeconds / 3600,
        'Betaalde pauze': row.regularBreakSeconds / 3600,
        'Onbetaalde pauze': row.excessBreakSeconds / 3600,
        'Netto-uren': row.netSeconds / 3600,
        'Overwerk': 'Niet vastgesteld',
        'Instructies bevestigd': !required.length ? 'N.v.t.' : required.every(b => acks.some(a => a.briefing_id === b.id && a.user_id === row.userId && a.version === b.version)) ? 'Ja' : 'Nee',
        'Taken bevestigd': own.length ? own.every(a => a.status === 'COMPLETED') ? 'Ja' : 'Nee' : 'N.v.t.',
        'Inklokstatus': checkins.some(c => c.user_id === row.userId && c.event_id === row.eventId && c.status === 'approved') ? 'Goedgekeurd' : 'Niet goedgekeurd',
      })
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return fail('Tijdregistraties vereisen correctie voor export.', 409)
  }

  ws.getRow(1).font = { bold: true }
  ws.views = [{ state: 'frozen', ySplit: 1 }]
  ws.autoFilter = { from: 'A1', to: 'P1' }

  const notes = wb.addWorksheet('Toelichting')
  notes.addRow(['Tijden zijn per werkpleksegment; totalen worden niet nogmaals als datarij toegevoegd.'])
  notes.addRow(['Numerieke duurkolommen zijn decimale uren. Eerste 60 minuten pauze per medewerker/event zijn betaald.'])
  notes.addRow(['Overwerk is niet berekend: een goedgekeurde overwerkdefinitie ontbreekt.'])
  notes.addRow(['Actieve sessies zijn een momentopname; controleer registraties voor loonverwerking.'])

  const buffer = await wb.xlsx.writeBuffer()
  try {
    signal.throwIfAborted()
    const { data, error } = await s.rpc('upt_audit_export').retry(false).abortSignal(signal)
    signal.throwIfAborted()
    if (error !== null || data !== null) return fail('Export kon niet worden geaudit.', 503)
  } catch {
    return fail('Export kon niet worden geaudit.', 503)
  }

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      ...safeHeaders,
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': 'attachment; filename="uptilldawn-uren.xlsx"',
    },
  })
}
