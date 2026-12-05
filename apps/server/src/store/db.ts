import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { env, ensureDirs } from '../env'
import type { ConfirmedSolution, GradeResult, LocateResult, RecognizeResult, TaskState } from '../types'

/* --------------------------------- 记录类型 -------------------------------- */

export interface UserRec {
  user_id: string
  email: string
  display_name: string
  password_hash: string
  password_salt: string
  created_at: string
}

export interface ImageRec {
  image_id: string
  owner_id: string
  file: string
  uri: string
  width: number
  height: number
  bytes: number
  sha256: string
  phash: string | null
  mime: string
  sample_id: string | null
  is_exam_question: boolean
  created_at: string
}

export interface RecognitionRec extends RecognizeResult {
  image_id: string
  owner_id: string
  sample_id: string | null
  created_at: string
}

export interface GradingRec {
  task_id: string
  confirm_id: string
  owner_id: string
  result: GradeResult
  derivation: { text: string; latex: string | null }[]
  created_at: string
}

export interface NoteRec {
  grade_task_id: string
  owner_id: string
  note: string
  updated_at: string
}

export interface LocateRec {
  confirm_id: string
  owner_id: string
  result: LocateResult
  created_at: string
}

export interface RecordSummary {
  task_id: string
  created_at: string
  overall: string
  primary_label: string | null
  first_error_step: number | null
  question_id: string | null
  method: string
  stem_snippet: string
  source_type: string
}

/* ------------------------------ V4 增量记录类型 ----------------------------- */

export interface ReviewScheduleRec {
  grade_task_id: string
  owner_id: string
  question_id: string | null
  stage: number
  due_at: string
  last_reviewed_at: string | null
  review_count: number
  status: string
  created_at: string
}

export interface ReviewAttemptRec {
  attempt_id: string
  owner_id: string
  grade_task_id: string
  image_id: string | null
  confirm_id: string | null
  node_judgement: { node_id: string; verdict: string; evidence: string; judge_mode?: string }[]
  overall: string
  stage_before: number | null
  stage_after: number | null
  created_at: string
}

export interface FeynmanSessionRec {
  session_id: string
  owner_id: string
  grade_task_id: string
  question_id: string | null
  template_version: string
  state: 'pending' | 'reviewing' | 'mastered'
  rounds_planned: number
  rounds_done: number
  mastery_confidence: number | null
  mastery_probability: number | null
  memorized_recitation: boolean
  patched: boolean
  created_at: string
  finished_at: string | null
}

export interface FeynmanRoundRec {
  round_id: string
  session_id: string
  idx: number
  q_text: string
  q_template_id: string | null
  a_text: string | null
  input_mode: 'text' | 'voice' | null
  round_kind: 'ask' | 'reask'
  reask_of: string | null
  probe_type: string | null
  jargon_flag: boolean
  score: { concept: number; condition: number; causality: number; completeness: number } | null
  verdict: string | null
  effective_verdict: string | null
  gap: string | null
  created_at: string
}

export interface ReviewStateRec {
  owner_id: string
  scope: 'question' | 'node'
  target_id: string
  state: 'pending' | 'reviewing' | 'mastered'
  mastery_confidence: number | null
  consecutive_fail: number
  memorized_flag: boolean
  updated_at: string
}

export interface PdfRecordRec {
  pdf_id: string
  owner_id: string
  kind: 'single' | 'bundle'
  scope: string[]
  status: string
  url: string | null
  pages: number | null
  bytes: number | null
  content_hash: string | null
  template_version: string
  render_version: string
  data_version: number
  generated_at: string
  error: string | null
}

export interface BatchRec {
  batch_id: string
  owner_id: string
  source_type: 'pdf' | 'images'
  page_count: number
  status: string
  payload: any
  created_at: string
}

export interface BatchCandidateRec {
  cand_id: string
  batch_id: string
  owner_id: string
  page_idx: number
  bbox: [number, number, number, number]
  question_no: string | null
  stem_text: string
  stem_hash: string
  dup_of: string | null
  ocr_conf: number
  kg: string[]
  state: 'pending' | 'accepted' | 'skipped' | 'merged'
  question_id: string | null
  created_at: string
}

/* --------------------------------- 数据库 --------------------------------- */

class Repo {
  private file: string
  private data: any
  private depth = 0

  constructor() {
    ensureDirs()
    this.file = path.join(env.dataDir, 'db.json')
    this.data = this.load()
  }

  private empty() {
    return {
      version: 1,
      users: [],
      images: [],
      tasks: [],
      recognitions: [],
      confirmations: [],
      locates: [],
      gradings: [],
      notes: [],
      review_schedules: [],
      review_attempts: [],
      feynman_sessions: [],
      feynman_rounds: [],
      review_states: [],
      pdf_records: [],
      batches: [],
      batch_candidates: [],
    }
  }

  private load(): any {
    if (!fs.existsSync(this.file)) return this.empty()
    const raw = fs.readFileSync(this.file, 'utf8')
    try {
      return { ...this.empty(), ...JSON.parse(raw) }
    } catch {
      throw new Error(`数据文件损坏，拒绝覆盖：${this.file}`)
    }
  }

  /** 一次业务操作一个写入批次：嵌套调用只在最外层落盘一次 */
  private tx<T>(fn: () => T): T {
    this.depth++
    try {
      return fn()
    } finally {
      this.depth--
      if (this.depth === 0) this.flush()
    }
  }

  /** 先写临时文件再原子改名，避免半写状态 */
  private flush() {
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.data))
    fs.renameSync(tmp, this.file)
  }

  close() {
    this.flush()
  }

  private byId(list: any[], key: string, id: string) {
    return list.find((r) => r[key] === id)
  }

  /* -------------------------------- 用户 -------------------------------- */

  seedDemoUser(): UserRec {
    const existing = this.findUserByEmail('demo@cuoti.local')
    if (existing) return existing
    return this.createUser({
      email: 'demo@cuoti.local',
      display_name: '演示同学',
      password: 'demo1234',
      user_id: 'u_demo',
    })
  }

  findUserByEmail(email: string): UserRec | undefined {
    return this.data.users.find((u: UserRec) => u.email.toLowerCase() === email.toLowerCase())
  }

  findUserById(id: string): UserRec | undefined {
    return this.byId(this.data.users, 'user_id', id)
  }

  createUser(input: { email: string; display_name: string; password: string; user_id?: string }): UserRec {
    const salt = crypto.randomBytes(16).toString('hex')
    const rec: UserRec = {
      user_id: input.user_id ?? `u_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      email: input.email.trim(),
      display_name: input.display_name.trim() || input.email.split('@')[0],
      password_hash: hashPassword(input.password, salt),
      password_salt: salt,
      created_at: nowIso(),
    }
    this.tx(() => this.data.users.push(rec))
    return rec
  }

  countUsers(): number {
    return this.data.users.length
  }

  /* -------------------------------- 图片 -------------------------------- */

  insertImage(rec: ImageRec) {
    this.tx(() => {
      const i = this.data.images.findIndex((r: ImageRec) => r.image_id === rec.image_id)
      if (i >= 0) this.data.images[i] = { ...rec }
      else this.data.images.push({ ...rec })
    })
  }

  getImage(image_id: string): ImageRec | undefined {
    return this.byId(this.data.images, 'image_id', image_id)
  }

  getImageOwned(image_id: string, owner_id: string): ImageRec | undefined {
    return this.data.images.find((r: ImageRec) => r.image_id === image_id && r.owner_id === owner_id)
  }

  findDuplicate(owner_id: string, sha256: string, phash: string | null, sample_id: string | null): ImageRec | undefined {
    const sampleKey = sample_id ?? ''
    const same = this.data.images
      .filter((r: ImageRec) => r.owner_id === owner_id && (r.sample_id ?? '') === sampleKey)
      .sort((a: ImageRec, b: ImageRec) => b.created_at.localeCompare(a.created_at))
    const exact = same.find((r: ImageRec) => r.sha256 === sha256)
    if (exact) return exact
    if (!phash) return undefined
    for (const row of same.filter((r: ImageRec) => r.phash).slice(0, 50)) {
      if (phashDistance(row.phash!, phash) <= 5) return row
    }
    return undefined
  }

  setImageExamFlag(image_id: string, owner_id: string, flag: boolean) {
    this.tx(() => {
      const rec = this.data.images.find((r: ImageRec) => r.image_id === image_id && r.owner_id === owner_id)
      if (rec) rec.is_exam_question = flag
    })
  }

  /* -------------------------------- 任务 -------------------------------- */

  upsertTask(t: TaskState) {
    this.tx(() => {
      const cur = this.byId(this.data.tasks, 'task_id', t.task_id)
      if (cur) {
        Object.assign(cur, {
          status: t.status,
          stage: t.stage,
          progress: t.progress,
          error: t.error ?? null,
          usage: t.usage,
          updated_at: t.updated_at,
        })
      } else {
        this.data.tasks.push({ ...t, error: t.error ?? null })
      }
    })
  }

  getTask(task_id: string): TaskState | undefined {
    const r = this.byId(this.data.tasks, 'task_id', task_id)
    return r ? ({ ...r } as TaskState) : undefined
  }

  /* ------------------------------- 识别结果 ------------------------------- */

  insertRecognition(rec: RecognitionRec) {
    this.tx(() => {
      const i = this.data.recognitions.findIndex((r: RecognitionRec) => r.task_id === rec.task_id)
      if (i >= 0) this.data.recognitions[i] = { ...rec }
      else this.data.recognitions.push({ ...rec })
    })
  }

  getRecognition(task_id: string): RecognitionRec | undefined {
    return this.byId(this.data.recognitions, 'task_id', task_id)
  }

  /* ------------------------------ ConfirmedSolution ------------------------------ */

  insertConfirmation(sol: ConfirmedSolution) {
    this.tx(() => {
      const i = this.data.confirmations.findIndex((r: ConfirmedSolution) => r.confirm_id === sol.confirm_id)
      if (i >= 0) this.data.confirmations[i] = { ...sol }
      else this.data.confirmations.push({ ...sol })
    })
  }

  getConfirmation(confirm_id: string): ConfirmedSolution | undefined {
    return this.byId(this.data.confirmations, 'confirm_id', confirm_id)
  }

  listConfirmationsByTask(task_id: string): ConfirmedSolution[] {
    return this.data.confirmations
      .filter((r: ConfirmedSolution) => r.task_id === task_id)
      .sort((a: ConfirmedSolution, b: ConfirmedSolution) => a.version - b.version)
  }

  /* --------------------------------- 定位 --------------------------------- */

  insertLocate(rec: LocateRec) {
    this.tx(() => {
      const i = this.data.locates.findIndex((r: LocateRec) => r.confirm_id === rec.confirm_id)
      if (i >= 0) this.data.locates[i] = { ...rec }
      else this.data.locates.push({ ...rec })
    })
  }

  getLocate(confirm_id: string): LocateResult | undefined {
    const r = this.byId(this.data.locates, 'confirm_id', confirm_id)
    return r?.result
  }

  /* --------------------------------- 批改 --------------------------------- */

  insertGrading(rec: GradingRec, stemSnippet: string) {
    const r = rec.result
    const row = {
      task_id: rec.task_id,
      confirm_id: rec.confirm_id,
      owner_id: rec.owner_id,
      overall: r.overall,
      primary_label: r.error_localization.primary_label,
      first_error_step: r.error_localization.first_error_step,
      question_id: r.provenance.question_id,
      method: r.method,
      stem_snippet: stemSnippet,
      source_type: r.provenance.source_type,
      result: r,
      derivation: rec.derivation,
      created_at: rec.created_at,
    }
    this.tx(() => {
      const i = this.data.gradings.findIndex((g: any) => g.task_id === rec.task_id)
      if (i >= 0) this.data.gradings[i] = row
      else this.data.gradings.push(row)
    })
  }

  getGrading(task_id: string): GradingRec | undefined {
    const r = this.byId(this.data.gradings, 'task_id', task_id)
    return r ? { task_id: r.task_id, confirm_id: r.confirm_id, owner_id: r.owner_id, result: r.result, derivation: r.derivation, created_at: r.created_at } : undefined
  }

  findGradingByConfirm(confirm_id: string, owner_id: string): GradingRec | undefined {
    const r = this.data.gradings.find((g: any) => g.confirm_id === confirm_id && g.owner_id === owner_id)
    return r ? { task_id: r.task_id, confirm_id: r.confirm_id, owner_id: r.owner_id, result: r.result, derivation: r.derivation, created_at: r.created_at } : undefined
  }

  listGradings(owner_id: string, opts: { labels?: string[]; overall?: string; limit?: number } = {}): RecordSummary[] {
    const limit = Math.min(10000, opts.limit ?? 50)
    return this.data.gradings
      .filter((r: any) => r.owner_id === owner_id)
      .filter((r: any) => (opts.labels?.length ? opts.labels.includes(r.primary_label) : true))
      .filter((r: any) => (opts.overall ? r.overall === opts.overall : true))
      .sort((a: any, b: any) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit)
      .map((r: any) => ({
        task_id: r.task_id,
        created_at: r.created_at,
        overall: r.overall,
        primary_label: r.primary_label,
        first_error_step: r.first_error_step,
        question_id: r.question_id,
        method: r.method,
        stem_snippet: r.stem_snippet,
        source_type: r.source_type,
      }))
  }

  labelCounts(owner_id: string): { label: string; count: number }[] {
    const map = new Map<string, number>()
    for (const r of this.data.gradings) {
      if (r.owner_id !== owner_id || !r.primary_label) continue
      map.set(r.primary_label, (map.get(r.primary_label) ?? 0) + 1)
    }
    return [...map.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count)
  }

  overallCounts(owner_id: string): { overall: string; count: number }[] {
    const map = new Map<string, number>()
    for (const r of this.data.gradings) {
      if (r.owner_id !== owner_id) continue
      map.set(r.overall, (map.get(r.overall) ?? 0) + 1)
    }
    return [...map.entries()].map(([overall, count]) => ({ overall, count }))
  }

  /* --------------------------------- 备注 --------------------------------- */

  getNote(grade_task_id: string): NoteRec | undefined {
    return this.byId(this.data.notes, 'grade_task_id', grade_task_id)
  }

  upsertNote(grade_task_id: string, owner_id: string, note: string) {
    this.tx(() => {
      const cur = this.byId(this.data.notes, 'grade_task_id', grade_task_id)
      if (cur) Object.assign(cur, { owner_id, note, updated_at: nowIso() })
      else this.data.notes.push({ grade_task_id, owner_id, note, updated_at: nowIso() })
    })
  }

  /* ============================ V4：复习调度 ============================ */

  ensureSchedule(grade_task_id: string, owner_id: string, question_id: string | null, dueAt?: string) {
    const due = dueAt ?? new Date(Date.now() + 24 * 3600 * 1000).toISOString()
    this.tx(() => {
      if (this.byId(this.data.review_schedules, 'grade_task_id', grade_task_id)) return
      this.data.review_schedules.push({
        grade_task_id,
        owner_id,
        question_id,
        stage: 0,
        due_at: due,
        last_reviewed_at: null,
        review_count: 0,
        status: 'pending',
        created_at: nowIso(),
      })
    })
  }

  getSchedule(grade_task_id: string): ReviewScheduleRec | undefined {
    return this.byId(this.data.review_schedules, 'grade_task_id', grade_task_id)
  }

  listDueSchedules(owner_id: string, beforeIso: string): ReviewScheduleRec[] {
    return this.data.review_schedules
      .filter((r: ReviewScheduleRec) => r.owner_id === owner_id && r.due_at <= beforeIso && r.status !== 'paused')
      .sort((a: ReviewScheduleRec, b: ReviewScheduleRec) => a.due_at.localeCompare(b.due_at))
      .slice(0, 200)
  }

  advanceSchedule(grade_task_id: string, passed: boolean, intervals: number[]) {
    const cur = this.getSchedule(grade_task_id)
    if (!cur) return
    const stage = passed ? Math.min(cur.stage + 1, intervals.length - 1) : 0
    const due = new Date(Date.now() + intervals[stage] * 24 * 3600 * 1000).toISOString()
    this.tx(() => {
      Object.assign(cur, { stage, due_at: due, last_reviewed_at: nowIso(), review_count: cur.review_count + 1 })
    })
  }

  insertAttempt(rec: ReviewAttemptRec) {
    this.tx(() => this.data.review_attempts.push({ ...rec }))
  }

  listAttempts(owner_id: string, grade_task_id: string): ReviewAttemptRec[] {
    return this.data.review_attempts
      .filter((r: ReviewAttemptRec) => r.owner_id === owner_id && r.grade_task_id === grade_task_id)
      .sort((a: ReviewAttemptRec, b: ReviewAttemptRec) => b.created_at.localeCompare(a.created_at))
  }

  /* ============================ V4：费曼追问 ============================ */

  insertSession(s: FeynmanSessionRec) {
    this.tx(() => this.data.feynman_sessions.push({ ...s }))
  }

  updateSession(session_id: string, patch: Partial<FeynmanSessionRec>) {
    const cur = this.byId(this.data.feynman_sessions, 'session_id', session_id)
    if (!cur) return
    this.tx(() => Object.assign(cur, patch))
  }

  getSession(session_id: string): FeynmanSessionRec | undefined {
    return this.byId(this.data.feynman_sessions, 'session_id', session_id)
  }

  listSessions(owner_id: string, grade_task_id?: string): FeynmanSessionRec[] {
    const rows = this.data.feynman_sessions
      .filter((r: FeynmanSessionRec) => r.owner_id === owner_id && (grade_task_id ? r.grade_task_id === grade_task_id : true))
      .sort((a: FeynmanSessionRec, b: FeynmanSessionRec) => b.created_at.localeCompare(a.created_at))
    return grade_task_id ? rows : rows.slice(0, 100)
  }

  insertRound(r: FeynmanRoundRec) {
    this.tx(() => this.data.feynman_rounds.push({ ...r }))
  }

  updateRound(round_id: string, patch: Partial<FeynmanRoundRec>) {
    const cur = this.byId(this.data.feynman_rounds, 'round_id', round_id)
    if (!cur) return
    this.tx(() => Object.assign(cur, patch))
  }

  listRounds(session_id: string): FeynmanRoundRec[] {
    return this.data.feynman_rounds
      .filter((r: FeynmanRoundRec) => r.session_id === session_id)
      .sort((a: FeynmanRoundRec, b: FeynmanRoundRec) => a.idx - b.idx)
  }

  /* ============================ V4：掌握状态 ============================ */

  upsertState(rec: ReviewStateRec) {
    this.tx(() => {
      const cur = this.data.review_states.find(
        (r: ReviewStateRec) => r.owner_id === rec.owner_id && r.scope === rec.scope && r.target_id === rec.target_id,
      )
      if (cur) Object.assign(cur, rec)
      else this.data.review_states.push({ ...rec })
    })
  }

  getState(owner_id: string, scope: string, target_id: string): ReviewStateRec | undefined {
    return this.data.review_states.find(
      (r: ReviewStateRec) => r.owner_id === owner_id && r.scope === scope && r.target_id === target_id,
    )
  }

  listStates(owner_id: string): ReviewStateRec[] {
    return this.data.review_states.filter((r: ReviewStateRec) => r.owner_id === owner_id)
  }

  /* ============================== V4：PDF ============================== */

  insertPdf(rec: PdfRecordRec) {
    this.tx(() => {
      const i = this.data.pdf_records.findIndex((r: PdfRecordRec) => r.pdf_id === rec.pdf_id)
      if (i >= 0) this.data.pdf_records[i] = { ...rec }
      else this.data.pdf_records.push({ ...rec })
    })
  }

  getPdf(pdf_id: string, owner_id: string): PdfRecordRec | undefined {
    return this.data.pdf_records.find((r: PdfRecordRec) => r.pdf_id === pdf_id && r.owner_id === owner_id)
  }

  findPdfByHash(owner_id: string, content_hash: string): PdfRecordRec | undefined {
    return this.data.pdf_records
      .filter((r: PdfRecordRec) => r.owner_id === owner_id && r.content_hash === content_hash && r.status === 'ok')
      .sort((a: PdfRecordRec, b: PdfRecordRec) => b.generated_at.localeCompare(a.generated_at))[0]
  }

  listPdfs(owner_id: string): PdfRecordRec[] {
    return this.data.pdf_records
      .filter((r: PdfRecordRec) => r.owner_id === owner_id)
      .sort((a: PdfRecordRec, b: PdfRecordRec) => b.generated_at.localeCompare(a.generated_at))
      .slice(0, 50)
  }

  /* ============================= V4：批量导入 ============================= */

  insertBatch(b: BatchRec) {
    this.tx(() => this.data.batches.push({ ...b }))
  }

  updateBatch(batch_id: string, patch: { status?: string; payload?: any; page_count?: number }) {
    const cur = this.getBatch(batch_id, '')
    if (!cur) return
    this.tx(() => {
      cur.status = patch.status ?? cur.status
      cur.page_count = patch.page_count ?? cur.page_count
      cur.payload = patch.payload ?? cur.payload
    })
  }

  getBatch(batch_id: string, owner_id: string): BatchRec | undefined {
    return this.data.batches.find((r: BatchRec) => r.batch_id === batch_id && (owner_id ? r.owner_id === owner_id : true))
  }

  insertCandidate(c: BatchCandidateRec) {
    this.tx(() => this.data.batch_candidates.push({ ...c }))
  }

  listCandidates(batch_id: string): BatchCandidateRec[] {
    return this.data.batch_candidates
      .filter((r: BatchCandidateRec) => r.batch_id === batch_id)
      .sort((a: BatchCandidateRec, b: BatchCandidateRec) => a.page_idx - b.page_idx || a.created_at.localeCompare(b.created_at))
  }

  updateCandidate(cand_id: string, patch: Partial<BatchCandidateRec>) {
    const cur = this.byId(this.data.batch_candidates, 'cand_id', cand_id)
    if (!cur) return
    this.tx(() => Object.assign(cur, { state: patch.state ?? cur.state, question_id: patch.question_id ?? cur.question_id }))
  }
}

/* --------------------------------- 工具函数 -------------------------------- */

function nowIso(): string {
  return new Date().toISOString()
}

export function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 32).toString('hex')
}

function phashDistance(a: string, b: string): number {
  try {
    const x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`)
    return x.toString(2).replace(/0/g, '').length
  } catch {
    return 64
  }
}

export const repo = new Repo()
export { nowIso, phashDistance }
