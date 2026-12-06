import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { useAuth } from './hooks/useAuth'
import { useTodos } from './hooks/useTodos'
import { useGoals } from './hooks/useGoals'
import { useAlarm, playOguSound, unlockAudio } from './hooks/useAlarm'
import { useAutoCheckin } from './hooks/useAutoCheckin'
import { useCustomAlarms } from './hooks/useCustomAlarms'
import { useNotes } from './hooks/useNotes'
import { loadSettings, saveSettings, pickSettings } from './lib/settings'
import { pullSync, pushSync } from './lib/syncPrefs'
import { allDays, replaceAll, mergeDayLog } from './lib/dayLog'
import { loadLocalCheckins, updateCheckinCategory } from './lib/checkinStore'
import { labelOf } from './data/appCategories'
import { alarmMood, todayTotals as sumToday, pickNextTodo, pickUpcomingEvent } from './lib/alarmContext'
import { getEvents } from './lib/calendar'
import { oguScore } from './lib/oguScore'
import { todayLog, logTodoDone, logAlarmAction, saveDayScore, claimFirstAlarm } from './lib/dayLog'
import { todayMissions, nextUndoneMission, completeMission } from './lib/missionStore'
import { logEvent } from './lib/firebase'
import { IS_NATIVE } from './lib/capacitor'
import { initAdMob, showBanner, hideBanner, removeBanner, resumeBanner, isAdFree, BANNER_HEIGHT_PX } from './lib/admob'
import Layout from './components/layout/Layout'
import AlarmPopup from './components/alarm/AlarmPopup'
import { buildContext, pickPrompt } from './lib/promptPick'
import { takeSharedText } from './lib/aiApps'
import SharedTextModal from './components/common/SharedTextModal'
import { pickSlotToPromote, PROMOTE_TO } from './lib/sharedText'
import HomePage from './pages/HomePage'
import GoalsPage from './pages/GoalsPage'
import TodosPage from './pages/TodosPage'
import ReportsPage from './pages/ReportsPage'
import SettingsPage from './pages/SettingsPage'
import AlarmsPage from './pages/AlarmsPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import { gradients, S } from './styles/theme'

// ── 뒤로가기 더블 프레스 종료 패턴 ────────────────────────────────
// React state로 두면 클로저 함정에 빠질 수 있어 모듈 스코프 일반 변수로 관리
let lastBackPressAt = 0
const EXIT_DOUBLE_PRESS_WINDOW = 2000   // 2초

// ── 로그인 모달 (바텀시트)
function LoginModal({ open, onClose, onLogin }) {
  const [authMode, setAuthMode] = useState('login')  // 'login' | 'signup' | 'reset'
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [error, setError]       = useState('')
  const [info, setInfo]         = useState('')      // 성공 안내 메시지
  const { signIn, signUp, signInWithKakao, resetPassword } = useAuth()

  if (!open) return null

  const handleSubmit = async () => {
    setError(''); setInfo('')

    // 비밀번호 재설정 모드 — 이메일만 필요
    if (authMode === 'reset') {
      if (!email) { setError('이메일을 입력해주세요.'); return }
      try {
        await resetPassword(email)
        setInfo('재설정 메일을 보냈습니다. 메일함을 확인해주세요.')
      } catch (err) {
        setError(err.message)
      }
      return
    }

    if (!email || !password) { setError('이메일과 비밀번호를 입력해주세요.'); return }
    try {
      if (authMode === 'login') {
        await signIn(email, password)
      } else {
        await signUp(email, password)
      }
      onLogin(email)
      onClose()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div style={S.modalBg} onClick={onClose}>
      <div style={S.modalBox} onClick={e => e.stopPropagation()}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div style={{ fontSize: 40, marginBottom: 8 }}>⏱️</div>
          <div style={{
            fontSize: 22, fontWeight: 800,
            background: gradients.logo,
            WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
          }}>오구톡</div>
          <div style={{ color: '#9A9AA0', fontSize: 12, marginTop: 4 }}>
            {authMode === 'login'  && '로그인하고 모든 기능을 사용하세요'}
            {authMode === 'signup' && '새 계정을 만들어 시작하세요'}
            {authMode === 'reset'  && '가입하신 이메일을 입력하시면 재설정 링크를 보내드려요'}
          </div>
        </div>

        <input
          type="email" placeholder="이메일" value={email}
          onChange={e => setEmail(e.target.value)} style={S.input}
          onKeyDown={e => e.key === 'Enter' && authMode === 'reset' && handleSubmit()}
        />
        {authMode !== 'reset' && (
          <input
            type="password" placeholder="비밀번호" value={password}
            onChange={e => setPassword(e.target.value)}
            style={{ ...S.input, marginTop: 8 }}
            onKeyDown={e => e.key === 'Enter' && handleSubmit()}
          />
        )}
        {authMode === 'signup' && (
          <input type="password" placeholder="비밀번호 확인" style={{ ...S.input, marginTop: 8 }} />
        )}
        {error && (
          <div style={{ color: '#D23B2E', fontSize: 12, marginTop: 8 }}>{error}</div>
        )}
        {info && (
          <div style={{ color: '#1E7A58', fontSize: 12, marginTop: 8 }}>{info}</div>
        )}

        <button style={{ ...S.primaryBtn, marginTop: 16 }} onClick={handleSubmit}>
          {authMode === 'login'  && '로그인'}
          {authMode === 'signup' && '회원가입'}
          {authMode === 'reset'  && '재설정 메일 보내기'}
        </button>

        {/* 로그인 모드일 때만 비밀번호 찾기 링크 노출 */}
        {authMode === 'login' && (
          <div style={{ textAlign: 'right', marginTop: 8 }}>
            <span
              style={{ color: '#9A9AA0', fontSize: 11, cursor: 'pointer' }}
              onClick={() => { setAuthMode('reset'); setError(''); setInfo('') }}
            >
              비밀번호를 잊으셨나요?
            </span>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '16px 0' }}>
          <div style={{ flex: 1, height: 1, background: 'rgba(0,0,0,0.05)' }} />
          <span style={{ color: '#B0B0B6', fontSize: 11 }}>또는</span>
          <div style={{ flex: 1, height: 1, background: 'rgba(0,0,0,0.05)' }} />
        </div>

        {/* 카카오 로그인 UI */}
        <button
          style={{
            width: '100%', padding: '12px', borderRadius: 14, border: 'none',
            background: '#FEE500', color: '#3A1D1D', fontWeight: 800, fontSize: 14,
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          }}
          onClick={async () => { try { await signInWithKakao() } catch(e) { setError(e.message) } }}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <path d="M9 1C4.582 1 1 3.79 1 7.237c0 2.178 1.454 4.092 3.644 5.201l-.928 3.455c-.083.308.266.55.533.37L8.47 13.48A9.17 9.17 0 009 13.474c4.418 0 8-2.79 8-6.237C17 3.789 13.418 1 9 1z" fill="#3A1D1D"/>
          </svg>
          카카오로 시작하기
        </button>
        {/* 다른 서비스에서 다른 카카오 계정으로 로그인해 두면 그 계정으로 바로 들어간다 — 그때 쓰는 길 */}
        <button
          onClick={async () => { try { await signInWithKakao({ switchAccount: true }) } catch(e) { setError(e.message) } }}
          style={{
            display: 'block', margin: '8px auto 0', border: 0, background: 'transparent', cursor: 'pointer',
            color: '#9A9AA0', fontSize: 12, textDecoration: 'underline', padding: 6,
          }}
        >
          다른 카카오 계정으로 로그인
        </button>

        <div style={{ textAlign: 'center', marginTop: 16 }}>
          {authMode === 'login' && (
            <span style={{ color: '#9A9AA0', fontSize: 12 }}>
              계정이 없으신가요?{' '}
              <span style={{ color: '#D9531B', cursor: 'pointer' }} onClick={() => setAuthMode('signup')}>회원가입</span>
            </span>
          )}
          {authMode === 'signup' && (
            <span style={{ color: '#9A9AA0', fontSize: 12 }}>
              이미 계정이 있으신가요?{' '}
              <span style={{ color: '#D9531B', cursor: 'pointer' }} onClick={() => setAuthMode('login')}>로그인</span>
            </span>
          )}
          {authMode === 'reset' && (
            <span style={{ color: '#9A9AA0', fontSize: 12 }}>
              <span style={{ color: '#D9531B', cursor: 'pointer' }} onClick={() => { setAuthMode('login'); setError(''); setInfo('') }}>← 로그인으로 돌아가기</span>
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

// ── 메인 App ───────────────────────────────────────────────────
export default function App() {
  // 비밀번호 재설정 메일 링크로 진입한 경우 → 전용 페이지만 렌더
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/reset-password')) {
    return <ResetPasswordPage />
  }

  const [activeTab, setActiveTab] = useState('home')

  // 인증 (옵션 — 비로그인도 앱 사용 가능)
  const { user, loading: authLoading, signOut, deleteAccount, signInWithKakao } = useAuth()
  const [loginOpen, setLoginOpen] = useState(false)
  const [localEmail, setLocalEmail] = useState('')
  const isLoggedIn = !!user || !!localEmail

  // 프리미엄 = 로그인 상태와 연동 (로그인하면 모든 기능 사용 가능)
  const isPremium    = isLoggedIn
  const setIsPremium = () => {}  // 추후 결제 연동 시 활성화

  // ── 사용자 설정 (단일 객체로 통합 — 마이그레이션 자동 처리) ─
  const [settings, setSettings] = useState(loadSettings)
  const { oguTone, oguAlarmTone, oguRepeat, alarmMode, customAlarmMode, volume, vibStrength, alarmHours,
          autoCheckin, lastBackfillAt, produceTarget, consumeLimit, calendarSync, calendarIds, lifeStage, hourVoice } = settings

  // 한 필드만 갱신하면서 localStorage에도 즉시 반영
  const updateSetting = (key, value) => {
    setSettings(prev => {
      const next = { ...prev, [key]: value }
      saveSettings(next)
      return next
    })
  }

  // 개별 setter (SettingsPage 호환을 위해 그대로 유지)
  const setOguTone      = v => updateSetting('oguTone', v)
  const setOguAlarmTone = v => updateSetting('oguAlarmTone', v)
  const setOguRepeat    = v => updateSetting('oguRepeat', v)
  const setAlarmMode   = v => updateSetting('alarmMode', v)
  const setAutoCheckin    = v => updateSetting('autoCheckin', v)
  const setCalendarSync   = v => updateSetting('calendarSync', v)
  const setCalendarIds    = v => updateSetting('calendarIds', v)
  const setHourVoice      = v => updateSetting('hourVoice', v)
  const setLifeStage      = v => updateSetting('lifeStage', v)
  const setProduceTarget  = v => updateSetting('produceTarget', v)
  const setConsumeLimit   = v => updateSetting('consumeLimit', v)
  const setLastBackfillAt = v => updateSetting('lastBackfillAt', v)
  const setVolume      = v => updateSetting('volume', v)
  const setVibStrength = v => updateSetting('vibStrength', v)
  const setAlarmHours  = v => updateSetting('alarmHours', v)
  const setCustomAlarmMode = v => updateSetting('customAlarmMode', v)

  // 기능 활성화 (프리미엄)
  const [premiumFeatures, setPremiumFeatures] = useState({
    todos: true, goals: true, scheduleAlerts: false,
  })

  // Supabase 훅 (로그인 시)
  const userId = user?.id ?? null

  // ── 기기 간 동기화 (로그인 사용자) ─────────────────────────────
  // 로그인하면 서버 설정이 이긴다 — 폰에서 고른 값이 PC 의 기본값에 덮이면 안 된다.
  // 지수 기록은 각 기기가 자기가 본 것만 알고 있어 합친다(덮어쓰기 금지).
  const syncedRef = useRef(false)
  useEffect(() => {
    if (!userId) { syncedRef.current = false; return }
    let alive = true
    pullSync(userId).then(remote => {
      if (!alive) return
      const localLog = allDays()
      const local = loadSettings()
      const { use } = pickSettings(local, remote?.settings, remote?.updatedAt)
      if (use === 'remote') {
        const merged = { ...local, ...remote.settings }
        // 서버가 고쳐진 시각 그대로 찍는다 — 지금 시각으로 찍으면 받아 적은 쪽이 늘 최신이 된다
        saveSettings(merged, remote.updatedAt || Date.now())
        setSettings(merged)
      }
      const log = mergeDayLog(localLog, remote?.dayLog)
      replaceAll(log)
      syncedRef.current = true
      // 첫 로그인이면 로컬 값을 서버에 올려 둔다 (remote 가 null 인 경우)
      // 로컬이 이겼거나 서버가 비었으면 로컬을 올린다
      pushSync(userId, { settings: use === 'remote' ? remote.settings : loadSettings(), dayLog: log })
    })
    return () => { alive = false }
  }, [userId])

  // 설정이 바뀌면 올린다 — 연타로 바뀌므로 잠시 모아서 한 번만 보낸다
  useEffect(() => {
    if (!userId || !syncedRef.current) return
    const t = setTimeout(() => pushSync(userId, { settings, dayLog: allDays() }), 1500)
    return () => clearTimeout(t)
  }, [userId, settings])

  // 앱을 떠날 때 그날의 기록을 올린다 (알람 응답·할일 완료는 설정과 무관하게 쌓인다)
  useEffect(() => {
    if (!userId) return
    const onHide = () => {
      if (document.visibilityState === 'hidden' && syncedRef.current) {
        pushSync(userId, { settings: loadSettings(), dayLog: allDays() })
      }
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [userId])

  // Firebase: 앱 시작/로그인 상태 변화 시 push 등록 + Analytics 사용자 세팅
  useEffect(() => {
    (async () => {
      const { initFirebasePush, setAnalyticsUser } = await import('./lib/firebase')
      await initFirebasePush(userId)
      await setAnalyticsUser(userId)
    })()
  }, [userId])

  const { todos, addTodo, toggleTodo, updateTodo, deleteTodo } = useTodos(userId)
  const { goals, addGoal, updateGoalProgress, deleteGoal } = useGoals(userId)

  // 커스텀 알람 (앱 최상위에서 관리 — 로그인 시 Supabase 동기화)
  const { alarms: customAlarms, addAlarm, toggleAlarm, deleteAlarm } = useCustomAlarms(userId, customAlarmMode)

  // 빠른 메모 (로그인 사용자 전용, 최대 9개)
  const { notes, addNote, deleteNote } = useNotes(userId)

  // ── 돌아올 다리 — 다른 앱에서 공유로 넘어온 글 ────────────────
  // 이벤트로 받지 않는다: 콜드 스타트에서는 인텐트가 WebView 보다 먼저 도착해
  // 이벤트를 쏴도 듣는 사람이 없다. 그래서 플러그인이 들고 있고 우리가 가져간다.
  const [sharedText, setSharedText] = useState('')
  useEffect(() => {
    const take = () => {
      // 브라우저에는 공유 시트가 없다 → 화면 확인용 (배포 빌드에서는 블록째 사라진다)
      if (import.meta.env.DEV) {
        const fake = localStorage.getItem('ogu_dev_shared')
        if (fake) { setSharedText(fake); return }
      }
      takeSharedText().then(t => { if (t) setSharedText(t) })
    }
    take()
    const onVis = () => { if (document.visibilityState === 'visible') take() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // 로컬 todos/goals (비로그인 fallback)
  const [localTodos, setLocalTodos] = useState([
    { id: '1', title: '기획서 작성', completed: false, priority: 'high'   },
    { id: '2', title: '운동 30분',   completed: false, priority: 'medium' },
    { id: '3', title: '독서 20분',   completed: true,  priority: 'low'    },
  ])
  const [localGoals, setLocalGoals] = useState({
    yearly:  [{ id: 'y1', title: '건강한 몸 만들기', progress: 68, desc: '주 4회 운동 목표' }],
    monthly: [{ id: 'm1', title: '4월 운동 20회',    progress: 60, desc: '현재 12/20회' }],
    weekly:  [
      { id: 'w1', title: '이번 주 운동 5회',   progress: 60, desc: '현재 3/5회' },
      { id: 'w2', title: '경제 뉴스 매일 읽기', progress: 71, desc: '5/7일 완료' },
    ],
    daily: [{ id: 'd1', title: '오늘 러닝 30분', progress: 0, desc: '오늘의 운동' }],
  })

  // 실제 사용할 todos/goals (로그인 여부에 따라 분기)
  const activeTodos = userId
    ? todos.map(t => ({ ...t, priority: t.priority || 'medium' }))
    : localTodos
  const activeTodosForAlarm = activeTodos.filter(t => !t.completed).length

  // 할일 수정·삭제 — 할일 탭과 달력이 같이 쓴다
  // 할일 완료는 오구 지수의 "실행" 10점으로 이어진다.
  // 알람 팝업에서 완료 버튼을 뺀 뒤로는(v1.21.0) 이 경로가 유일한 기록 지점이다.
  const handleToggleTodo = (id, next) => {
    const todo = activeTodos.find(t => t.id === id)
    // 호출부가 다음 상태를 주면 그걸 쓰고, 안 주면 현재의 반대로 (화면마다 호출 형태가 다르다)
    const completed = next === undefined ? !(todo?.completed || todo?.done) : !!next
    if (completed && !(todo?.completed || todo?.done)) logTodoDone()
    if (userId) toggleTodo(id, completed)
    else setLocalTodos(p => p.map(t => t.id === id ? { ...t, completed } : t))
  }
  const handleUpdateTodo = userId
    ? updateTodo
    : (id, updates) => setLocalTodos(p => p.map(t => t.id === id ? { ...t, ...updates } : t))
  const handleDeleteTodo = userId
    ? deleteTodo
    : id => setLocalTodos(p => p.filter(t => t.id !== id))

  // 할일 추가 — 할일 탭과 홈 달력이 같이 쓴다 (로그인 여부로 저장소만 갈린다)
  const handleAddTodo = userId
    ? addTodo
    : (title, todoType, dueDate, extra = {}) => setLocalTodos(p => [{
        id: Date.now().toString(),
        title,
        completed: false,
        priority: 'medium',
        todo_type: todoType || 'weekly',
        due_date: dueDate || null,
        ...extra,
      }, ...p])


  // 카카오 공유 메시지용 진행률 (완료/전체)
  const todoPct = activeTodos.length
    ? Math.round(activeTodos.filter(t => t.completed || t.done).length / activeTodos.length * 100)
    : 0

  // goals를 배열로 flatten (홈 화면용)
  const allGoalsList = userId
    ? goals
    : Object.values(localGoals).flat()

  // 알람 훅
  const {
    alarmCount, showAlarmPopup, alarmContent, closeAlarmPopup, fireAlarm,
    saveCheckin,
  } = useAlarm({ oguTone, oguRepeat, alarmMode, alarmHours, userId, volume, vibStrength, hourVoice })

  // 자동 체크인 소급 기록 (앱 사용시간 기반)
  // correctLastHour 는 팝업에서 뺐다 — 분류 수정은 리포트의 근거 화면에서 한다
  const { runBackfill, lastHourSummary, hasAccess } = useAutoCheckin({
    enabled: autoCheckin,
    userId,
    lastBackfillAt,
    setLastBackfillAt,
  })
  // ── v1.8 알람 팝업 컨텍스트 ────────────────────────────────────
  // 팝업이 뜨는 순간에만 계산한다 (매 렌더 localStorage 를 읽지 않도록).
  // lastHourSummary 는 소급 기록이 끝나면 채워지므로 의존성에 둔다.
  const popupContext = useMemo(() => {
    if (!showAlarmPopup) return { mood: null, totals: null, nextTodo: null }
    const checkins = loadLocalCheckins()
    const now = Date.now()
    // 하루 마감: 21:59 알람(=22시)에서는 오늘 점수를 보여주고 확정 저장한다
    const dayClose = new Date(now).getHours() === 21
    const log = todayLog(now)
    const score = dayClose
      ? oguScore({ checkins, doneCount: log.doneCount, actedOnAlarm: log.actedOnAlarm,
                   goals: { produceTarget, consumeLimit }, measured: autoCheckin, now })
      : null
    if (score) saveDayScore(score.score, now)
    const totals = sumToday(checkins, now)
    return {
      mood:     alarmMood({ checkins, autoSummary: autoCheckin ? lastHourSummary : null, now }),
      totals,
      nextTodo: pickNextTodo(activeTodos, now),
      nextMission: nextUndoneMission(lifeStage, now),
      dayScore: score,
      // 오구 브리지 — 지금 AI에 던질 질문 한 장.
      // 다음 일정(nextEvent)은 따로 들어오므로 여기서는 쓰지 않는다 (의존성이 늘면 팝업이 매번 다시 계산된다)
      promptCard: pickPrompt({
        now,
        ctx: buildContext({ todos: activeTodos, byGroup: totals.byGroup, now }),
        measured: autoCheckin && totals.total > 0,
        consumeHigh: totals.byGroup.consume > consumeLimit,
      }),
    }
  }, [showAlarmPopup, lastHourSummary, autoCheckin, activeTodos, produceTarget, consumeLimit, lifeStage])

  // 홈 히어로가 쓸 오늘 기록. 탭을 열 때와 체크인이 생길 때만 다시 읽는다.
  const [homeCheckins, setHomeCheckins] = useState(() => loadLocalCheckins())
  useEffect(() => {
    const reload = () => setHomeCheckins(loadLocalCheckins())
    reload()
    window.addEventListener('ogu:checkin', reload)
    return () => window.removeEventListener('ogu:checkin', reload)
  }, [activeTab])

  // 하루 첫 알람에만 미션 안내 한 줄.
  // claimFirstAlarm 은 "묻는 순간 소모되는" 함수라 렌더 계산(useMemo) 안에서 부르면 안 된다 —
  // 리렌더로 계산이 한 번 더 돌면 두 번째 호출이 false 를 받아 안내가 사라진다.
  const [missionIntro, setMissionIntro] = useState(null)
  useEffect(() => {
    if (!showAlarmPopup) { setMissionIntro(null); return }
    if (!claimFirstAlarm()) return
    const m = todayMissions(lifeStage)
    // 이미 해낸 게 있으면 "준비됐어요 (2/3)" 가 아니라 남은 수를 말한다. 다 했으면 아무 말도 안 한다
    const left = m.missions.length - m.done.length
    if (left > 0) {
      setMissionIntro(m.done.length
        ? `오늘의 추천 미션 ${left}개 남았어요 (${m.done.length}/${m.missions.length})`
        : `오늘의 추천 미션 ${m.missions.length}개가 준비됐어요`)
    }
  }, [showAlarmPopup, lifeStage])

  // 캘린더: 팝업이 열릴 때만 다음 90분을 한 번 읽는다
  const [nextEvent, setNextEvent] = useState(null)
  useEffect(() => {
    if (!showAlarmPopup || !calendarSync) { setNextEvent(null); return }
    let alive = true
    const now = Date.now()
    getEvents(now - 60 * 60 * 1000, now + 90 * 60 * 1000, 10, calendarIds)
      .then(list => { if (alive) setNextEvent(pickUpcomingEvent(list, Date.now())) })
      .catch(() => {})
    return () => { alive = false }
  }, [showAlarmPopup, calendarSync, calendarIds])

  // 알람 팝업은 :59 에만 뜬다 → 개발 중에는 콘솔에서 window.__oguFire() 로 띄워 본다
  // (배포 빌드에서는 이 블록째 사라진다)
  useEffect(() => {
    if (!import.meta.env.DEV) return
    window.__oguFire = fireAlarm
    return () => { delete window.__oguFire }
  }, [fireAlarm])

  // 권한이 없다고 확정된 경우(false)에만 즉시 수동 모드로 — 미확인(null)인 동안은
  // 자동 모드로 간주해 "준비 중" 화면을 보여주고, 수동 4버튼이 잠깐 떴다 사라지는 것을 막는다
  const autoCheckinMode = autoCheckin && hasAccess !== false

  // 앱 복귀 시 + 알람 팝업이 뜰 때 소급 기록
  useEffect(() => {
    if (!autoCheckin) return
    runBackfill()
    const onVis = () => { if (document.visibilityState === 'visible') runBackfill() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [autoCheckin, runBackfill])

  useEffect(() => {
    if (autoCheckin && showAlarmPopup) runBackfill()
  }, [autoCheckin, showAlarmPopup, runBackfill])

  // 모바일 AudioContext unlock — 첫 터치 시 소리 활성화
  useEffect(() => {
    const handler = () => { unlockAudio(); document.removeEventListener('touchstart', handler) }
    document.addEventListener('touchstart', handler, { once: true })
    return () => document.removeEventListener('touchstart', handler)
  }, [])

  // 배너가 표시될 환경이면 하단 공간을 항상 예약 (탭바 침범 방지)
  // bannerAdLoaded 이벤트 누락 시에도 레이아웃이 어긋나지 않도록 로드 이벤트에 의존하지 않음
  // 로그인(isPremium) 사용자는 광고 제거 → 공간 예약 안 함
  const showAdBanner = IS_NATIVE && !isAdFree(isPremium)

  // AdMob 초기화 (앱 시작 시 1회만)
  useEffect(() => {
    if (!IS_NATIVE) return
    initAdMob().catch(() => {})
  }, [])

  // AdMob 배너: 인증 로딩 완료 후에만 결정 (v1.6.0)
  // 이전 버그: 로딩 중엔 isLoggedIn=false → showBanner → 로그인 확인돼도 removeBanner 실패
  useEffect(() => {
    if (!IS_NATIVE) return
    if (authLoading) return   // ← 인증 확정될 때까지 광고 아무것도 안 함
    if (isAdFree(isPremium)) removeBanner().catch(() => {})
    else                     showBanner().catch(() => {})
  }, [isPremium, authLoading])

  // 팝업/모달 시 배너 임시 숨김 — 로그인 여부 무관 (알람 팝업 위에 광고 겹침 방지)
  useEffect(() => {
    if (!IS_NATIVE || authLoading) return
    const modalOpen = showAlarmPopup || loginOpen
    if (modalOpen) {
      hideBanner().catch(() => {})
    } else if (!isAdFree(isPremium)) {
      resumeBanner().catch(() => {})
    }
  }, [showAlarmPopup, loginOpen, isPremium, authLoading])

  // 로그인 성공 시 모달 자동 닫기 (카카오 OAuth 딥링크 콜백 케이스)
  useEffect(() => {
    if (isLoggedIn && loginOpen) setLoginOpen(false)
  }, [isLoggedIn, loginOpen])

  // ── 안드로이드 뒤로가기 처리 — 단일 등록 + ref 기반 ─────────────────
  // 핵심:
  //  • addListener를 **한 번만** 등록 (deps=[]). React state는 ref로 읽음 → 클로저 함정 회피.
  //  • Toast 모듈 import는 핸들러 안에서 지연 로드 (실패해도 listener 등록은 안전).
  //  • Capacitor backButton에 listener가 하나도 없으면 안드로이드 기본 동작(앱 종료)이 실행됨.
  //    → 등록 자체가 절대 실패하지 않도록 try/catch 위치를 조정.
  // 우선순위:
  //  1) 오구 알람 팝업 → 닫고 홈 탭으로
  //  2) 로그인 모달 → 닫기
  //  3) 페이지 내 오버레이(모달/바텀시트/펼침) → 이벤트 디스패치로 해당 페이지가 닫음
  //  4) 비-홈 탭 → 홈 탭
  //  5) 홈 탭 → "한 번 더 누르면 종료" 토스트 + 2초 내 두 번째 누름 → exitApp
  const activeTabRef       = useRef(activeTab)
  const showAlarmPopupRef  = useRef(showAlarmPopup)
  const loginOpenRef       = useRef(loginOpen)
  const closeAlarmPopupRef = useRef(closeAlarmPopup)
  useEffect(() => { activeTabRef.current       = activeTab },       [activeTab])
  useEffect(() => { showAlarmPopupRef.current  = showAlarmPopup },  [showAlarmPopup])
  useEffect(() => { loginOpenRef.current       = loginOpen },       [loginOpen])
  useEffect(() => { closeAlarmPopupRef.current = closeAlarmPopup }, [closeAlarmPopup])

  useEffect(() => {
    if (!IS_NATIVE) return
    let removeHandle = null
    let canceled = false

    ;(async () => {
      try {
        const { App: CapApp } = await import('@capacitor/app')
        if (canceled) return

        const handle = await CapApp.addListener('backButton', async () => {
          // 1) 오구 알람 팝업
          if (showAlarmPopupRef.current) {
            closeAlarmPopupRef.current?.()
            setActiveTab('home')
            return
          }
          // 2) 로그인 모달
          if (loginOpenRef.current) {
            setLoginOpen(false)
            return
          }
          // 3) 페이지 내 오버레이
          const overlayEvent = new CustomEvent('ogu:backRequest', { detail: { handled: false } })
          window.dispatchEvent(overlayEvent)
          if (overlayEvent.detail.handled) return
          // 4) 비-홈 탭 → 홈
          if (activeTabRef.current !== 'home') {
            setActiveTab('home')
            return
          }
          // 5) 홈 탭 — 더블 백 종료
          const now = Date.now()
          if (now - lastBackPressAt < EXIT_DOUBLE_PRESS_WINDOW) {
            try { CapApp.exitApp() } catch (_) { /* ignore */ }
          } else {
            lastBackPressAt = now
            // Toast는 지연 import — 실패해도 listener엔 영향 없음
            try {
              const { Toast } = await import('@capacitor/toast')
              await Toast.show({
                text:     '한 번 더 누르면 종료됩니다',
                duration: 'short',
                position: 'bottom',
              })
            } catch (_) { /* 토스트 실패는 무시 */ }
          }
        })

        if (canceled) { handle.remove(); return }
        removeHandle = handle
      } catch (e) {
        console.warn('[backButton] 등록 실패:', e)
      }
    })()

    return () => {
      canceled = true
      if (removeHandle) { try { removeHandle.remove() } catch (_) {} }
    }
  }, [])   // ← 단일 등록

  const handleLogin = useCallback((email) => {
    setLocalEmail(email)
  }, [])

  const handleSignOut = useCallback(() => {
    if (user) signOut()
    setLocalEmail('')
    setIsPremium(false)
  }, [user, signOut])

  // 계정 바꾸기 — 로그아웃한 뒤 카카오가 아이디·비밀번호를 다시 묻게 연다
  const handleSwitchAccount = useCallback(async () => {
    if (user) await signOut()
    setLocalEmail('')
    setIsPremium(false)
    try { await signInWithKakao({ switchAccount: true }) } catch (e) { console.error('[계정 바꾸기] 실패:', e) }
  }, [user, signOut, signInWithKakao])

  // 계정 삭제 — Edge Function 호출 + 로컬 상태 정리
  const handleDeleteAccount = useCallback(async () => {
    await deleteAccount()
    setLocalEmail('')
    setIsPremium(false)
    setActiveTab('home')
  }, [deleteAccount])

  const displayEmail = user?.email || localEmail

  return (
    <>
      <Layout
        activeTab={activeTab}
        onTabChange={setActiveTab}
        isLoggedIn={isLoggedIn}
        displayEmail={displayEmail}
        isPremium={isPremium}
        onLoginOpen={() => setLoginOpen(true)}
        onSignOut={handleSignOut}
        bannerHeight={showAdBanner ? BANNER_HEIGHT_PX : 0}
      >
        {activeTab === 'home' && (
          <HomePage
            lifeStage={lifeStage}
            checkins={homeCheckins}
            nowLabel={lastHourSummary?.label
              ? `${lastHourSummary.label} ${lastHourSummary.minutes}분째`
              : null}
            alarmCount={alarmCount}
            todos={activeTodos}
            goals={localGoals}
            isPremium={isPremium}
            setIsPremium={setIsPremium}
            premiumFeatures={premiumFeatures}
            onTabChange={setActiveTab}
            calendarSync={calendarSync}
            calendarIds={calendarIds}
            scoreGoals={{ produceTarget, consumeLimit }}
            onAddTodo={handleAddTodo}
            onUpdateTodo={handleUpdateTodo}
            onDeleteTodo={handleDeleteTodo}
            alarmHours={alarmHours}
            oguTone={oguTone}
            customAlarms={customAlarms}
            isLoggedIn={isLoggedIn}
            notes={notes}
            onAddNote={addNote}
            onDeleteNote={deleteNote}
            onLoginOpen={() => setLoginOpen(true)}
          />
        )}
        {activeTab === 'todos' && (
          <TodosPage
            lifeStage={lifeStage}
            todos={activeTodos}
            userId={userId}  // ← 추가
            isPremium={isPremium}
            setIsPremium={setIsPremium}
            calendarSync={calendarSync}
            calendarIds={calendarIds}
            onTabChange={setActiveTab}
            onAdd={handleAddTodo}
            onToggle={handleToggleTodo}
            onUpdate={handleUpdateTodo}
            onDelete={handleDeleteTodo}
          />
    
        )}
        {activeTab === 'goals' && (
          <GoalsPage
            goals={localGoals}
            setGoals={setLocalGoals}
            isPremium={isPremium}
            setIsPremium={setIsPremium}
          />
        )}
        {activeTab === 'alarms' && (
          <AlarmsPage
            oguTone={oguTone}
            setOguTone={setOguTone}
            oguRepeat={oguRepeat}
            setOguRepeat={setOguRepeat}
            setAlarmMode={setAlarmMode}
            setVolume={setVolume}
            setVibStrength={setVibStrength}
            alarmHours={alarmHours}
            setAlarmHours={setAlarmHours}
            hourVoice={hourVoice}
            setHourVoice={setHourVoice}
            playSound={playOguSound}
            userId={userId}
            alarmMode={alarmMode}
            vibStrength={vibStrength}
            volume={volume}
            customAlarms={customAlarms}
            onAddAlarm={addAlarm}
            onToggleAlarm={toggleAlarm}
            onDeleteAlarm={deleteAlarm}
            customAlarmMode={customAlarmMode}
            setCustomAlarmMode={setCustomAlarmMode}
          />
        )}
        {activeTab === 'reports' && (
          <ReportsPage userId={userId} autoCheckin={autoCheckin} goals={{ produceTarget, consumeLimit }} lifeStage={lifeStage} />
        )}
        {activeTab === 'settings' && (
          <SettingsPage
            isLoggedIn={isLoggedIn}
            displayEmail={displayEmail}
            isPremium={isPremium}
            setIsPremium={setIsPremium}
            premiumFeatures={premiumFeatures}
            setPremiumFeatures={setPremiumFeatures}
            oguTone={oguTone}
            setOguTone={setOguTone}
            oguRepeat={oguRepeat}
            setOguRepeat={setOguRepeat}
            alarmMode={alarmMode}
            setAlarmMode={setAlarmMode}
            volume={volume}
            setVolume={setVolume}
            vibStrength={vibStrength}
            setVibStrength={setVibStrength}
            alarmHours={alarmHours}
            setAlarmHours={setAlarmHours}
            autoCheckin={autoCheckin}
            setAutoCheckin={setAutoCheckin}
            calendarSync={calendarSync}
            setCalendarSync={setCalendarSync}
            calendarIds={calendarIds}
            setCalendarIds={setCalendarIds}
            lifeStage={lifeStage}
            setLifeStage={setLifeStage}
            produceTarget={produceTarget}
            setProduceTarget={setProduceTarget}
            consumeLimit={consumeLimit}
            setConsumeLimit={setConsumeLimit}
            onTabChange={setActiveTab}
            todos={activeTodos}
            goals={localGoals}
            onLoginOpen={() => setLoginOpen(true)}
            onSignOut={handleSignOut}
            onSwitchAccount={handleSwitchAccount}
            onDeleteAccount={handleDeleteAccount}
            playSound={playOguSound}
            userId={userId}
            todoPct={todoPct}
          />
        )}
      </Layout>

      {/* 알람 팝업 */}
      {showAlarmPopup && alarmContent && (
        <AlarmPopup
          alarmContent={alarmContent}
          onClose={() => {
            // 자동 기록을 켜면 팝업에 고를 버튼이 없다 → onCheckin 이 영영 안 불린다.
            // 그대로 두면 자동 기록 사용자는 "알람 응답" 10점을 평생 못 받는다.
            // closeAlarmPopup 은 닫기·뒤로가기(사용자 동작)에서만 불리므로 세어도 안전하다.
            logAlarmAction()
            closeAlarmPopup(); setActiveTab('home')
          }}
          onCheckin={(a) => { logAlarmAction(); return saveCheckin(a) }}
          autoSummary={autoCheckin ? lastHourSummary : null}
          autoMode={autoCheckinMode}
          mood={popupContext.mood}
          todayTotals={popupContext.totals}
          nextTodo={popupContext.nextTodo}
          dayScore={popupContext.dayScore}
          nextEvent={nextEvent}
          nextMission={popupContext.nextMission}
          missionIntro={missionIntro}
          promptCard={popupContext.promptCard}
        />
      )}

      {/* 돌아올 다리 — 공유로 들어온 글을 할일·메모로 */}
      <SharedTextModal
        text={sharedText}
        isLoggedIn={!!userId}
        onAddTodo={handleAddTodo}
        onAddNote={addNote}
        onSaved={async () => {
          // 남겼으면 그 시간은 "그냥 본 것" 이 아니다 → 직전 힐링 슬롯 하나를 학습으로
          const slot = pickSlotToPromote(loadLocalCheckins())
          if (!slot) return false
          await updateCheckinCategory([slot], PROMOTE_TO, userId)
          return true
        }}
        onClose={() => setSharedText('')}
      />

      {/* 로그인 모달 */}
      <LoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onLogin={handleLogin}
      />
    </>
  )
}
