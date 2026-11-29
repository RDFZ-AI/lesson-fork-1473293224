import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import Database from 'better-sqlite3'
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

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  user_id       TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS images (
  image_id         TEXT PRIMARY KEY,
  owner_id         TEXT NOT NULL,
  file             TEXT NOT NULL,
  uri              TEXT NOT NULL,
  width            INTEGER NOT NULL DEFAULT 0,
  height           INTEGER NOT NULL DEFAULT 0,
  bytes            INTEGER NOT NULL DEFAULT 0,
  sha256           TEXT NOT NULL,
  phash            TEXT,
  mime             TEXT NOT NULL,
  sample_id        TEXT,
  is_exam_question INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_images_owner ON images(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_images_sha ON images(owner_id, sha256);

CREATE TABLE IF NOT EXISTS tasks (
  task_id     TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  owner_id    TEXT NOT NULL,
  status      TEXT NOT NULL,
  stage       TEXT NOT NULL,
  progress    INTEGER NOT NULL DEFAULT 0,
  error_json  TEXT,
  usage_json  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_owner ON tasks(owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS recognitions (
  task_id      TEXT PRIMARY KEY,
  image_id     TEXT NOT NULL,
  owner_id     TEXT NOT NULL,
  sample_id    TEXT,
  payload_json TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rec_owner ON recognitions(owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS confirmations (
  confirm_id   TEXT PRIMARY KEY,
  task_id      TEXT NOT NULL,
  owner_id     TEXT NOT NULL,
  version      INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  confirmed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conf_task ON confirmations(task_id, version);

CREATE TABLE IF NOT EXISTS locates (
  confirm_id   TEXT PRIMARY KEY,
  owner_id     TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS gradings (
  task_id          TEXT PRIMARY KEY,
  confirm_id       TEXT NOT NULL,
  owner_id         TEXT NOT NULL,
  overall          TEXT NOT NULL,
  primary_label    TEXT,
  first_error_step INTEGER,
  question_id      TEXT,
  method           TEXT NOT NULL,
  stem_snippet     TEXT NOT NULL,
  source_type      TEXT NOT NULL,
  payload_json     TEXT NOT NULL,
  derivation_json  TEXT NOT NULL,
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gradings_owner ON gradings(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gradings_label ON gradings(owner_id, primary_label);

CREATE TABLE IF NOT EXISTS notes (
  grade_task_id TEXT PRIMARY KEY,
  owner_id      TEXT NOT NULL,
  note          TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

/* ===================== V4 增量表（只加不删，旧库可直接升级） ===================== */

CREATE TABLE IF NOT EXISTS review_schedules (
  grade_task_id    TEXT PRIMARY KEY,
  owner_id         TEXT NOT NULL,
  question_id      TEXT,
  stage            INTEGER NOT NULL DEFAULT 0,
  due_at           TEXT NOT NULL,
  last_reviewed_at TEXT,
  review_count     INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'pending',
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_review_due ON review_schedules(owner_id, due_at);

CREATE TABLE IF NOT EXISTS review_attempts (
  attempt_id          TEXT PRIMARY KEY,
  owner_id            TEXT NOT NULL,
  grade_task_id       TEXT NOT NULL,
  image_id            TEXT,
  confirm_id          TEXT,
  node_judgement_json TEXT NOT NULL,
  overall             TEXT NOT NULL,
  stage_before        INTEGER,
  stage_after         INTEGER,
  created_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempts ON review_attempts(owner_id, grade_task_id, created_at);

CREATE TABLE IF NOT EXISTS feynman_sessions (
  session_id          TEXT PRIMARY KEY,
  owner_id            TEXT NOT NULL,
  grade_task_id       TEXT NOT NULL,
  question_id         TEXT,
  template_version    TEXT NOT NULL,
  state               TEXT NOT NULL DEFAULT 'pending',
  rounds_planned      INTEGER NOT NULL DEFAULT 2,
  rounds_done         INTEGER NOT NULL DEFAULT 0,
  mastery_confidence  REAL,
  mastery_probability REAL,
  memorized_recitation INTEGER NOT NULL DEFAULT 0,
  patched             INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL,
  finished_at         TEXT
);
CREATE INDEX IF NOT EXISTS idx_feynman ON feynman_sessions(owner_id, grade_task_id, created_at);

CREATE TABLE IF NOT EXISTS feynman_rounds (
  round_id          TEXT PRIMARY KEY,
  session_id        TEXT NOT NULL,
  idx               INTEGER NOT NULL,
  q_text            TEXT NOT NULL,
  q_template_id     TEXT,
  a_text            TEXT,
  input_mode        TEXT,
  round_kind        TEXT NOT NULL,
  reask_of          TEXT,
  probe_type        TEXT,
  jargon_flag       INTEGER NOT NULL DEFAULT 0,
  score_json        TEXT,
  verdict           TEXT,
  effective_verdict TEXT,
  gap               TEXT,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rounds ON feynman_rounds(session_id, idx);

CREATE TABLE IF NOT EXISTS review_states (
  owner_id           TEXT NOT NULL,
  scope              TEXT NOT NULL,
  target_id          TEXT NOT NULL,
  state              TEXT NOT NULL DEFAULT 'pending',
  mastery_confidence REAL,
  consecutive_fail   INTEGER NOT NULL DEFAULT 0,
  memorized_flag     INTEGER NOT NULL DEFAULT 0,
  updated_at         TEXT NOT NULL,
  PRIMARY KEY (owner_id, scope, target_id)
);

CREATE TABLE IF NOT EXISTS pdf_records (
  pdf_id           TEXT PRIMARY KEY,
  owner_id         TEXT NOT NULL,
  kind             TEXT NOT NULL,
  scope_json       TEXT NOT NULL,
  status           TEXT NOT NULL,
  url              TEXT,
  pages            INTEGER,
  bytes            INTEGER,
  content_hash     TEXT,
  template_version TEXT,
  render_version   TEXT,
  data_version     INTEGER,
  generated_at     TEXT NOT NULL,
  error            TEXT
);
CREATE INDEX IF NOT EXISTS idx_pdf ON pdf_records(owner_id, generated_at DESC);

CREATE TABLE IF NOT EXISTS batches (
  batch_id     TEXT PRIMARY KEY,
  owner_id     TEXT NOT NULL,
  source_type  TEXT NOT NULL,
  page_count   INTEGER NOT NULL,
  status       TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS batch_candidates (
  cand_id     TEXT PRIMARY KEY,
  batch_id    TEXT NOT NULL,
  owner_id    TEXT NOT NULL,
  page_idx    INTEGER,
  bbox_json   TEXT,
  question_no TEXT,
  stem_text   TEXT,
  stem_hash   TEXT,
  dup_of      TEXT,
  ocr_conf    REAL,
  kg_json     TEXT,
  state       TEXT NOT NULL DEFAULT 'pending',
  question_id TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cands ON batch_candidates(batch_id, page_idx);
`

function nowIso() {
  return new Date().toISOString()
}

class Repo {
  readonly db: Database.Database

  constructor() {
    ensureDirs()
    this.db = new Database(path.join(env.dataDir, 'app.db'))
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    this.db.exec(SCHEMA)
  }

  close() {
    this.db.close()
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
    return this.db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(email) as UserRec | undefined
  }

  findUserById(id: string): UserRec | undefined {
    return this.db.prepare('SELECT * FROM users WHERE user_id = ?').get(id) as UserRec | undefined
  }

  createUser(input: {
    email: string
    display_name: string
    password: string
    user_id?: string
  }): UserRec {
    const salt = crypto.randomBytes(16).toString('hex')
    const rec: UserRec = {
      user_id: input.user_id ?? `u_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      email: input.email.trim(),
      display_name: input.display_name.trim() || input.email.split('@')[0],
      password_hash: hashPassword(input.password, salt),
      password_salt: salt,
      created_at: nowIso(),
    }
    this.db
      .prepare(
        'INSERT INTO users (user_id,email,display_name,password_hash,password_salt,created_at) VALUES (?,?,?,?,?,?)',
      )
      .run(rec.user_id, rec.email, rec.display_name, rec.password_hash, rec.password_salt, rec.created_at)
    return rec
  }

  countUsers(): number {
    return (this.db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c
  }

  /* -------------------------------- 图片 -------------------------------- */

  insertImage(rec: ImageRec) {
    this.db
      .prepare(
        `INSERT INTO images (image_id,owner_id,file,uri,width,height,bytes,sha256,phash,mime,sample_id,is_exam_question,created_at)
         VALUES (@image_id,@owner_id,@file,@uri,@width,@height,@bytes,@sha256,@phash,@mime,@sample_id,@is_exam_question,@created_at)`,
      )
      .run({ ...rec, is_exam_question: rec.is_exam_question ? 1 : 0 })
  }

  private mapImage(row: any): ImageRec | undefined {
    if (!row) return undefined
    return { ...row, is_exam_question: Boolean(row.is_exam_question) } as ImageRec
  }

  getImage(image_id: string): ImageRec | undefined {
    return this.mapImage(this.db.prepare('SELECT * FROM images WHERE image_id = ?').get(image_id))
  }

  getImageOwned(image_id: string, owner_id: string): ImageRec | undefined {
    return this.mapImage(
      this.db.prepare('SELECT * FROM images WHERE image_id = ? AND owner_id = ?').get(image_id, owner_id),
    )
  }

  /** 去重：同 owner、同样本归属下，sha256 相同或感知哈希汉明距离 ≤ 阈值 */
  findDuplicate(owner_id: string, sha256: string, phash: string | null, sample_id: string | null): ImageRec | undefined {
    const sampleKey = sample_id ?? ''
    const exact = this.db
      .prepare(
        `SELECT * FROM images WHERE owner_id = ? AND sha256 = ? AND IFNULL(sample_id,'') = ? ORDER BY created_at DESC LIMIT 1`,
      )
      .get(owner_id, sha256, sampleKey)
    if (exact) return this.mapImage(exact)

    if (!phash) return undefined
    const rows = this.db
      .prepare(
        `SELECT * FROM images WHERE owner_id = ? AND phash IS NOT NULL AND IFNULL(sample_id,'') = ? ORDER BY created_at DESC LIMIT 50`,
      )
      .all(owner_id, sampleKey) as any[]
    for (const row of rows) {
      if (phashDistance(row.phash, phash) <= 5) return this.mapImage(row)
    }
    return undefined
  }

  setImageExamFlag(image_id: string, owner_id: string, flag: boolean) {
    this.db
      .prepare('UPDATE images SET is_exam_question = ? WHERE image_id = ? AND owner_id = ?')
      .run(flag ? 1 : 0, image_id, owner_id)
  }

  /* -------------------------------- 任务 -------------------------------- */

  upsertTask(t: TaskState) {
    this.db
      .prepare(
        `INSERT INTO tasks (task_id,kind,owner_id,status,stage,progress,error_json,usage_json,created_at,updated_at)
         VALUES (@task_id,@kind,@owner_id,@status,@stage,@progress,@error_json,@usage_json,@created_at,@updated_at)
         ON CONFLICT(task_id) DO UPDATE SET
           status=excluded.status, stage=excluded.stage, progress=excluded.progress,
           error_json=excluded.error_json, usage_json=excluded.usage_json, updated_at=excluded.updated_at`,
      )
      .run({
        task_id: t.task_id,
        kind: t.kind,
        owner_id: t.owner_id,
        status: t.status,
        stage: t.stage,
        progress: t.progress,
        error_json: t.error ? JSON.stringify(t.error) : null,
        usage_json: JSON.stringify(t.usage),
        created_at: t.created_at,
        updated_at: t.updated_at,
      })
  }

  getTask(task_id: string): TaskState | undefined {
    const row = this.db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(task_id) as any
    if (!row) return undefined
    return {
      task_id: row.task_id,
      kind: row.kind,
      owner_id: row.owner_id,
      status: row.status,
      stage: row.stage,
      progress: row.progress,
      error: row.error_json ? JSON.parse(row.error_json) : null,
      created_at: row.created_at,
      updated_at: row.updated_at,
      usage: JSON.parse(row.usage_json),
    }
  }

  /* ------------------------------- 识别结果 ------------------------------- */

  insertRecognition(rec: RecognitionRec) {
    const { owner_id, image_id, sample_id, created_at, ...payload } = rec
    this.db
      .prepare(
        'INSERT OR REPLACE INTO recognitions (task_id,image_id,owner_id,sample_id,payload_json,created_at) VALUES (?,?,?,?,?,?)',
      )
      .run(rec.task_id, image_id, owner_id, sample_id, JSON.stringify(payload), created_at)
  }

  getRecognition(task_id: string): RecognitionRec | undefined {
    const row = this.db.prepare('SELECT * FROM recognitions WHERE task_id = ?').get(task_id) as any
    if (!row) return undefined
    return {
      ...JSON.parse(row.payload_json),
      image_id: row.image_id,
      owner_id: row.owner_id,
      sample_id: row.sample_id,
      created_at: row.created_at,
    }
  }

  /* ------------------------------ ConfirmedSolution ------------------------------ */

  insertConfirmation(sol: ConfirmedSolution) {
    this.db
      .prepare(
        'INSERT INTO confirmations (confirm_id,task_id,owner_id,version,payload_json,confirmed_at) VALUES (?,?,?,?,?,?)',
      )
      .run(sol.confirm_id, sol.task_id, sol.confirmed_by, sol.version, JSON.stringify(sol), sol.confirmed_at)
  }

  getConfirmation(confirm_id: string): ConfirmedSolution | undefined {
    const row = this.db.prepare('SELECT payload_json FROM confirmations WHERE confirm_id = ?').get(confirm_id) as any
    return row ? (JSON.parse(row.payload_json) as ConfirmedSolution) : undefined
  }

  listConfirmationsByTask(task_id: string): ConfirmedSolution[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM confirmations WHERE task_id = ? ORDER BY version ASC')
      .all(task_id) as any[]
    return rows.map((r) => JSON.parse(r.payload_json) as ConfirmedSolution)
  }

  /* --------------------------------- 定位 --------------------------------- */

  insertLocate(rec: LocateRec) {
    this.db
      .prepare('INSERT OR REPLACE INTO locates (confirm_id,owner_id,payload_json,created_at) VALUES (?,?,?,?)')
      .run(rec.confirm_id, rec.owner_id, JSON.stringify(rec.result), rec.created_at)
  }

  getLocate(confirm_id: string): LocateResult | undefined {
    const row = this.db.prepare('SELECT payload_json FROM locates WHERE confirm_id = ?').get(confirm_id) as any
    return row ? (JSON.parse(row.payload_json) as LocateResult) : undefined
  }

  /* --------------------------------- 批改 --------------------------------- */

  insertGrading(rec: GradingRec, stemSnippet: string) {
    const r = rec.result
    this.db
      .prepare(
        `INSERT OR REPLACE INTO gradings
         (task_id,confirm_id,owner_id,overall,primary_label,first_error_step,question_id,method,stem_snippet,source_type,payload_json,derivation_json,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        rec.task_id,
        rec.confirm_id,
        rec.owner_id,
        r.overall,
        r.error_localization.primary_label,
        r.error_localization.first_error_step,
        r.provenance.question_id,
        r.method,
        stemSnippet,
        r.provenance.source_type,
        JSON.stringify(r),
        JSON.stringify(rec.derivation),
        rec.created_at,
      )
  }

  getGrading(task_id: string): GradingRec | undefined {
    const row = this.db.prepare('SELECT * FROM gradings WHERE task_id = ?').get(task_id) as any
    if (!row) return undefined
    return {
      task_id: row.task_id,
      confirm_id: row.confirm_id,
      owner_id: row.owner_id,
      result: JSON.parse(row.payload_json) as GradeResult,
      derivation: JSON.parse(row.derivation_json),
      created_at: row.created_at,
    }
  }

  listGradings(owner_id: string, opts: { labels?: string[]; overall?: string; limit?: number } = {}): RecordSummary[] {
    const where: string[] = ['owner_id = ?']
    const params: any[] = [owner_id]
    if (opts.labels?.length) {
      where.push(`primary_label IN (${opts.labels.map(() => '?').join(',')})`)
      params.push(...opts.labels)
    }
    if (opts.overall) {
      where.push('overall = ?')
      params.push(opts.overall)
    }
    const limit = Math.min(100, opts.limit ?? 50)
    const rows = this.db
      .prepare(
        `SELECT task_id,created_at,overall,primary_label,first_error_step,question_id,method,stem_snippet,source_type
         FROM gradings WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ${limit}`,
      )
      .all(...params) as RecordSummary[]
    return rows
  }

  labelCounts(owner_id: string): { label: string; count: number }[] {
    return this.db
      .prepare(
        `SELECT primary_label AS label, COUNT(*) AS count FROM gradings
         WHERE owner_id = ? AND primary_label IS NOT NULL GROUP BY primary_label ORDER BY count DESC`,
      )
      .all(owner_id) as { label: string; count: number }[]
  }

  overallCounts(owner_id: string): { overall: string; count: number }[] {
    return this.db
      .prepare('SELECT overall, COUNT(*) AS count FROM gradings WHERE owner_id = ? GROUP BY overall')
      .all(owner_id) as { overall: string; count: number }[]
  }

  /* --------------------------------- 备注 --------------------------------- */

  getNote(grade_task_id: string): NoteRec | undefined {
    return this.db.prepare('SELECT * FROM notes WHERE grade_task_id = ?').get(grade_task_id) as NoteRec | undefined
  }

  upsertNote(grade_task_id: string, owner_id: string, note: string) {
    this.db
      .prepare(
        `INSERT INTO notes (grade_task_id,owner_id,note,updated_at) VALUES (?,?,?,?)
         ON CONFLICT(grade_task_id) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`,
      )
      .run(grade_task_id, owner_id, note, nowIso())
  }

  /* ============================ V4：复习调度 ============================ */

  ensureSchedule(grade_task_id: string, owner_id: string, question_id: string | null, dueAt?: string) {
    const due = dueAt ?? new Date(Date.now() + 24 * 3600 * 1000).toISOString()
    this.db
      .prepare(
        `INSERT OR IGNORE INTO review_schedules
         (grade_task_id,owner_id,question_id,stage,due_at,last_reviewed_at,review_count,status,created_at)
         VALUES (?,?,?,0,?,NULL,0,'pending',?)`,
      )
      .run(grade_task_id, owner_id, question_id, due, nowIso())
  }

  getSchedule(grade_task_id: string): ReviewScheduleRec | undefined {
    return this.db.prepare('SELECT * FROM review_schedules WHERE grade_task_id = ?').get(grade_task_id) as
      | ReviewScheduleRec
      | undefined
  }

  listDueSchedules(owner_id: string, beforeIso: string): ReviewScheduleRec[] {
    return this.db
      .prepare(
        `SELECT * FROM review_schedules WHERE owner_id = ? AND due_at <= ? AND status != 'paused'
         ORDER BY due_at ASC LIMIT 200`,
      )
      .all(owner_id, beforeIso) as ReviewScheduleRec[]
  }

  advanceSchedule(grade_task_id: string, passed: boolean, intervals: number[]) {
    const cur = this.getSchedule(grade_task_id)
    if (!cur) return
    const stage = passed ? Math.min(cur.stage + 1, intervals.length - 1) : 0
    const days = intervals[stage]
    const due = new Date(Date.now() + days * 24 * 3600 * 1000).toISOString()
    this.db
      .prepare(
        `UPDATE review_schedules SET stage=?, due_at=?, last_reviewed_at=?, review_count=review_count+1 WHERE grade_task_id=?`,
      )
      .run(stage, due, nowIso(), grade_task_id)
  }

  insertAttempt(rec: ReviewAttemptRec) {
    this.db
      .prepare(
        `INSERT INTO review_attempts
         (attempt_id,owner_id,grade_task_id,image_id,confirm_id,node_judgement_json,overall,stage_before,stage_after,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        rec.attempt_id,
        rec.owner_id,
        rec.grade_task_id,
        rec.image_id,
        rec.confirm_id,
        JSON.stringify(rec.node_judgement),
        rec.overall,
        rec.stage_before,
        rec.stage_after,
        rec.created_at,
      )
  }

  listAttempts(owner_id: string, grade_task_id: string): ReviewAttemptRec[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM review_attempts WHERE owner_id=? AND grade_task_id=? ORDER BY created_at DESC',
      )
      .all(owner_id, grade_task_id) as any[]
    return rows.map((r) => ({ ...r, node_judgement: JSON.parse(r.node_judgement_json) }))
  }

  /* ============================ V4：费曼追问 ============================ */

  insertSession(s: FeynmanSessionRec) {
    this.db
      .prepare(
        `INSERT INTO feynman_sessions
         (session_id,owner_id,grade_task_id,question_id,template_version,state,rounds_planned,rounds_done,
          mastery_confidence,mastery_probability,memorized_recitation,patched,created_at,finished_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        s.session_id,
        s.owner_id,
        s.grade_task_id,
        s.question_id,
        s.template_version,
        s.state,
        s.rounds_planned,
        s.rounds_done,
        s.mastery_confidence,
        s.mastery_probability,
        s.memorized_recitation ? 1 : 0,
        s.patched ? 1 : 0,
        s.created_at,
        s.finished_at,
      )
  }

  updateSession(session_id: string, patch: Partial<FeynmanSessionRec>) {
    const cur = this.getSession(session_id)
    if (!cur) return
    const next = { ...cur, ...patch }
    this.db
      .prepare(
        `UPDATE feynman_sessions SET state=?, rounds_done=?, mastery_confidence=?, mastery_probability=?,
         memorized_recitation=?, patched=?, finished_at=? WHERE session_id=?`,
      )
      .run(
        next.state,
        next.rounds_done,
        next.mastery_confidence,
        next.mastery_probability,
        next.memorized_recitation ? 1 : 0,
        next.patched ? 1 : 0,
        next.finished_at,
        session_id,
      )
  }

  getSession(session_id: string): FeynmanSessionRec | undefined {
    const r = this.db.prepare('SELECT * FROM feynman_sessions WHERE session_id=?').get(session_id) as any
    return r ? { ...r, memorized_recitation: Boolean(r.memorized_recitation), patched: Boolean(r.patched) } : undefined
  }

  listSessions(owner_id: string, grade_task_id?: string): FeynmanSessionRec[] {
    const rows = grade_task_id
      ? this.db
          .prepare('SELECT * FROM feynman_sessions WHERE owner_id=? AND grade_task_id=? ORDER BY created_at DESC')
          .all(owner_id, grade_task_id)
      : this.db
          .prepare('SELECT * FROM feynman_sessions WHERE owner_id=? ORDER BY created_at DESC LIMIT 100')
          .all(owner_id)
    return (rows as any[]).map((r) => ({
      ...r,
      memorized_recitation: Boolean(r.memorized_recitation),
      patched: Boolean(r.patched),
    }))
  }

  insertRound(r: FeynmanRoundRec) {
    this.db
      .prepare(
        `INSERT INTO feynman_rounds
         (round_id,session_id,idx,q_text,q_template_id,a_text,input_mode,round_kind,reask_of,probe_type,
          jargon_flag,score_json,verdict,effective_verdict,gap,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        r.round_id,
        r.session_id,
        r.idx,
        r.q_text,
        r.q_template_id,
        r.a_text,
        r.input_mode,
        r.round_kind,
        r.reask_of,
        r.probe_type,
        r.jargon_flag ? 1 : 0,
        r.score ? JSON.stringify(r.score) : null,
        r.verdict,
        r.effective_verdict,
        r.gap,
        r.created_at,
      )
  }

  updateRound(round_id: string, patch: Partial<FeynmanRoundRec>) {
    const cur = this.db.prepare('SELECT * FROM feynman_rounds WHERE round_id=?').get(round_id) as any
    if (!cur) return
    const next = { ...cur, ...patch, score: patch.score ?? (cur.score_json ? JSON.parse(cur.score_json) : null) }
    this.db
      .prepare(
        `UPDATE feynman_rounds SET a_text=?, input_mode=?, jargon_flag=?, score_json=?, verdict=?,
         effective_verdict=?, gap=? WHERE round_id=?`,
      )
      .run(
        next.a_text,
        next.input_mode,
        next.jargon_flag ? 1 : 0,
        next.score ? JSON.stringify(next.score) : null,
        next.verdict,
        next.effective_verdict,
        next.gap,
        round_id,
      )
  }

  listRounds(session_id: string): FeynmanRoundRec[] {
    const rows = this.db
      .prepare('SELECT * FROM feynman_rounds WHERE session_id=? ORDER BY idx ASC')
      .all(session_id) as any[]
    return rows.map((r) => ({
      ...r,
      jargon_flag: Boolean(r.jargon_flag),
      score: r.score_json ? JSON.parse(r.score_json) : null,
    }))
  }

  /* ============================ V4：掌握状态 ============================ */

  upsertState(rec: ReviewStateRec) {
    this.db
      .prepare(
        `INSERT INTO review_states (owner_id,scope,target_id,state,mastery_confidence,consecutive_fail,memorized_flag,updated_at)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(owner_id,scope,target_id) DO UPDATE SET
           state=excluded.state, mastery_confidence=excluded.mastery_confidence,
           consecutive_fail=excluded.consecutive_fail, memorized_flag=excluded.memorized_flag,
           updated_at=excluded.updated_at`,
      )
      .run(
        rec.owner_id,
        rec.scope,
        rec.target_id,
        rec.state,
        rec.mastery_confidence,
        rec.consecutive_fail,
        rec.memorized_flag ? 1 : 0,
        rec.updated_at,
      )
  }

  getState(owner_id: string, scope: string, target_id: string): ReviewStateRec | undefined {
    return this.db
      .prepare('SELECT * FROM review_states WHERE owner_id=? AND scope=? AND target_id=?')
      .get(owner_id, scope, target_id) as ReviewStateRec | undefined
  }

  listStates(owner_id: string): ReviewStateRec[] {
    return this.db.prepare('SELECT * FROM review_states WHERE owner_id=?').all(owner_id) as ReviewStateRec[]
  }

  /* ============================== V4：PDF ============================== */

  insertPdf(rec: PdfRecordRec) {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO pdf_records
         (pdf_id,owner_id,kind,scope_json,status,url,pages,bytes,content_hash,template_version,render_version,data_version,generated_at,error)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        rec.pdf_id,
        rec.owner_id,
        rec.kind,
        JSON.stringify(rec.scope),
        rec.status,
        rec.url,
        rec.pages,
        rec.bytes,
        rec.content_hash,
        rec.template_version,
        rec.render_version,
        rec.data_version,
        rec.generated_at,
        rec.error,
      )
  }

  getPdf(pdf_id: string, owner_id: string): PdfRecordRec | undefined {
    const r = this.db.prepare('SELECT * FROM pdf_records WHERE pdf_id=? AND owner_id=?').get(pdf_id, owner_id) as any
    if (!r) return undefined
    return { ...r, scope: JSON.parse(r.scope_json) }
  }

  findPdfByHash(owner_id: string, content_hash: string): PdfRecordRec | undefined {
    const r = this.db
      .prepare('SELECT * FROM pdf_records WHERE owner_id=? AND content_hash=? AND status=? ORDER BY generated_at DESC LIMIT 1')
      .get(owner_id, content_hash, 'ok') as any
    return r ? { ...r, scope: JSON.parse(r.scope_json) } : undefined
  }

  listPdfs(owner_id: string): PdfRecordRec[] {
    const rows = this.db
      .prepare('SELECT * FROM pdf_records WHERE owner_id=? ORDER BY generated_at DESC LIMIT 50')
      .all(owner_id) as any[]
    return rows.map((r) => ({ ...r, scope: JSON.parse(r.scope_json) }))
  }

  /* ============================= V4：批量导入 ============================= */

  insertBatch(b: BatchRec) {
    this.db
      .prepare(
        'INSERT INTO batches (batch_id,owner_id,source_type,page_count,status,payload_json,created_at) VALUES (?,?,?,?,?,?,?)',
      )
      .run(b.batch_id, b.owner_id, b.source_type, b.page_count, b.status, JSON.stringify(b.payload), b.created_at)
  }

  updateBatch(batch_id: string, patch: { status?: string; payload?: any; page_count?: number }) {
    const cur = this.getBatch(batch_id, '')
    if (!cur) return
    this.db
      .prepare('UPDATE batches SET status=?, page_count=?, payload_json=? WHERE batch_id=?')
      .run(patch.status ?? cur.status, patch.page_count ?? cur.page_count, JSON.stringify(patch.payload ?? cur.payload), batch_id)
  }

  getBatch(batch_id: string, owner_id: string): BatchRec | undefined {
    const r = owner_id
      ? (this.db.prepare('SELECT * FROM batches WHERE batch_id=? AND owner_id=?').get(batch_id, owner_id) as any)
      : (this.db.prepare('SELECT * FROM batches WHERE batch_id=?').get(batch_id) as any)
    return r ? { ...r, payload: JSON.parse(r.payload_json) } : undefined
  }

  insertCandidate(c: BatchCandidateRec) {
    this.db
      .prepare(
        `INSERT INTO batch_candidates
         (cand_id,batch_id,owner_id,page_idx,bbox_json,question_no,stem_text,stem_hash,dup_of,ocr_conf,kg_json,state,question_id,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        c.cand_id,
        c.batch_id,
        c.owner_id,
        c.page_idx,
        JSON.stringify(c.bbox),
        c.question_no,
        c.stem_text,
        c.stem_hash,
        c.dup_of,
        c.ocr_conf,
        JSON.stringify(c.kg),
        c.state,
        c.question_id,
        c.created_at,
      )
  }

  listCandidates(batch_id: string): BatchCandidateRec[] {
    const rows = this.db
      .prepare('SELECT * FROM batch_candidates WHERE batch_id=? ORDER BY page_idx ASC, created_at ASC')
      .all(batch_id) as any[]
    return rows.map((r) => ({ ...r, bbox: JSON.parse(r.bbox_json), kg: JSON.parse(r.kg_json) }))
  }

  updateCandidate(cand_id: string, patch: Partial<BatchCandidateRec>) {
    const cur = this.db.prepare('SELECT * FROM batch_candidates WHERE cand_id=?').get(cand_id) as any
    if (!cur) return
    this.db
      .prepare('UPDATE batch_candidates SET state=?, question_id=? WHERE cand_id=?')
      .run(patch.state ?? cur.state, patch.question_id ?? cur.question_id, cand_id)
  }
}

/* --------------------------------- 工具函数 -------------------------------- */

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
