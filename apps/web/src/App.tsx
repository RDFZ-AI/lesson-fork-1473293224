import { useEffect, useRef, useState } from 'react'
import { logout, restoreSession, type PublicUser } from './lib/api'
import { useFlow } from './store/useFlow'
import { LoginView } from './pages/LoginView'
import { UploadView } from './pages/UploadView'
import { RecognizeView } from './pages/RecognizeView'
import { ConfirmView } from './pages/ConfirmView'
import { GradeView } from './pages/GradeView'
import { BankView } from './pages/BankView'
import { LedgerView } from './pages/LedgerView'
import { ReviewView } from './pages/ReviewView'
import { FeynmanView } from './pages/FeynmanView'
import { ReviewResultView } from './pages/ReviewResultView'
import { SettingsPanel } from './components/SettingsPanel'
import { useLayoutTier } from './features/responsive/useLayoutTier'
import { Badge, Banner, Spinner, Stepper } from './components/ui'

const STEPS = ['拍照上传', '双通道识别', '回显确认', '首次批改']
type View = 'flow' | 'ledger' | 'review' | 'feynman' | 'bank'

export default function App() {
  useLayoutTier()
  const flow = useFlow()
  const { state } = flow
  const [user, setUser] = useState<PublicUser | null>(null)
  const [ready, setReady] = useState(false)
  const [view, setView] = useState<View>('flow')
  const [feynmanGradeId, setFeynmanGradeId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const booted = useRef(false)

  useEffect(() => {
    if (booted.current) return
    booted.current = true
    restoreSession()
      .then((u) => setUser(u))
      .finally(() => setReady(true))
    void flow.bootstrap()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleLogout() {
    logout()
    flow.reset()
    setUser(null)
    setSettingsOpen(false)
    setView('flow')
  }

  function openFeynman(gradeTaskId: string) {
    setFeynmanGradeId(gradeTaskId)
    setView('feynman')
  }

  function startRedo(gradeTaskId: string) {
    flow.startRedo(gradeTaskId)
    setView('flow')
  }

  const stepIndex =
    state.phase === 'upload'
      ? 0
      : state.phase === 'recognizing'
        ? 1
        : state.phase === 'confirming'
          ? 2
          : state.phase === 'grading' || state.phase === 'graded' || state.phase === 'reviewed'
            ? 3
            : 0

  if (!ready) {
    return (
      <div className="boot-screen">
        <Spinner /> <span className="hint">正在连接服务端…</span>
      </div>
    )
  }

  if (!user) {
    return (
      <>
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark">错</span>
            <div className="brand-text">
              <h1>错题本 · 费曼融合</h1>
              <p>V4 · 诊断 + 掌握度验证</p>
            </div>
          </div>
          <span className={`mode-chip${state.meta?.is_mock ? '' : ' live'}`} style={{ marginLeft: 'auto' }}>
            <i className="dot" />
            {state.meta ? (state.meta.is_mock ? '演示模式' : '真实模型') : '连接中'}
          </span>
        </header>
        <main className="shell">
          <LoginView onAuthed={setUser} />
        </main>
        <footer className="footnote">
          V4：①拍照 → ②双通道识别 → ②b回显确认 → ③定位 → ④首次批改 → ⑤复习判题 → ⑥费曼两轮 → ⑦PDF
        </footer>
      </>
    )
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">错</span>
          <div className="brand-text">
            <h1>错题本 · 费曼融合</h1>
            <p>V4 · 诊断 + 掌握度验证</p>
          </div>
        </div>

        <nav className="tabs" role="tablist">
          <button aria-selected={view === 'flow'} onClick={() => setView('flow')}>
            批改台
          </button>
          <button aria-selected={view === 'ledger'} onClick={() => setView('ledger')}>
            台账
          </button>
          <button aria-selected={view === 'review'} onClick={() => setView('review')}>
            今日复习
          </button>
          <button aria-selected={view === 'bank'} onClick={() => setView('bank')}>
            知识脉络
          </button>
        </nav>

        <span className={`mode-chip${state.meta?.is_mock ? '' : ' live'}`} title={state.meta?.mode.provider}>
          <i className="dot" />
          {state.meta ? (state.meta.is_mock ? '演示模式' : '真实模型') : '连接中'}
        </span>

        <button className="user-chip" onClick={() => setSettingsOpen(true)} title="账号与设置">
          <span className="avatar-sm">{user.display_name.slice(0, 1)}</span>
          <span className="user-name">{user.display_name}</span>
        </button>
      </header>

      <main className="shell">
        {state.sessionError && <Banner tone="err">服务端连接失败：{state.sessionError}</Banner>}

        {view === 'bank' && <BankView />}
        {view === 'ledger' && (
          <LedgerView onFeynman={openFeynman} onRedo={startRedo} onOpenRecord={openFeynman} />
        )}
        {view === 'review' && <ReviewView onRedo={startRedo} onOpenRecord={openFeynman} />}
        {view === 'feynman' && feynmanGradeId && (
          <FeynmanView gradeTaskId={feynmanGradeId} onBack={() => setView('ledger')} />
        )}

        {view === 'flow' && (
          <>
            {state.redoOf && (
              <Banner tone="info">
                <Badge tone="accent">复做模式</Badge> 这次是复习复做：识别确认后按<b>节点逐条判题</b>，不再做首次批改。
                <button className="btn btn-sm" style={{ marginLeft: 10 }} onClick={flow.reset}>
                  退出复做
                </button>
              </Banner>
            )}
            <Stepper steps={STEPS} current={stepIndex} />

            {state.phase === 'boot' && (
              <div className="panel" style={{ textAlign: 'center', padding: 60 }}>
                <Spinner /> <span className="hint">正在加载…</span>
              </div>
            )}

            {state.phase === 'upload' && <UploadView flow={flow} />}
            {state.phase === 'recognizing' && <RecognizeView flow={flow} />}

            {state.phase === 'grading' && (
              <div className="panel progress-wrap" style={{ textAlign: 'center' }}>
                <div className="progress-hero">
                  <div className="eyebrow">{state.redoOf ? 'Review' : 'Grading'}</div>
                  <h2>{state.redoOf ? '复做判题中' : '批改中'}</h2>
                  <p>{state.stageText || '正在处理'}</p>
                </div>
                <div className="bar">
                  <i style={{ width: `${state.task?.progress ?? 20}%` }} />
                </div>
                <div className="hint">
                  <Spinner /> 已确认 v{state.confirm?.version ?? 1}
                </div>
              </div>
            )}

            {state.phase === 'confirming' && <ConfirmView flow={flow} />}
            {state.phase === 'graded' && state.grade && (
              <GradeView flow={flow} onFeynman={openFeynman} onRedo={startRedo} />
            )}
            {state.phase === 'reviewed' && (
              <ReviewResultView flow={flow} onBack={() => setView('review')} />
            )}
          </>
        )}
      </main>

      <footer className="footnote">
        V4 范围：①拍照 → ②双通道识别 → ②b回显确认 → ③定位 → ④首次批改 → ⑤艾宾浩斯复习与分步判题 → ⑥费曼两轮 → ⑦PDF
      </footer>

      <SettingsPanel
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        user={user}
        onLogout={handleLogout}
      />
    </div>
  )
}
