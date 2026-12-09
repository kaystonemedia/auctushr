'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useElectronFeatures } from '@/lib/electron-bridge'
import {
  DEFAULT_TOOLS_POLICY,
  TOOLS_CLIENT_SESSIONS_STORAGE_KEY,
  TOOLS_POLICY_STORAGE_KEY,
  TOOLS_WORK_SESSION_STORAGE_KEY,
} from '@/lib/tools/constants'
import { computeFocusLevel, computeProductivityScore } from '@/lib/tools/format'
import type {
  ClientWorkSession,
  ClientSessionType,
  ToolsActivityStats,
  ToolsPolicy,
  ToolsTaskStats,
  ToolsWorkSession,
  WorkState,
} from '@/types/tools'

interface ToolsSessionContextValue {
  policy: ToolsPolicy
  workSession: ToolsWorkSession
  clientSessions: ClientWorkSession[]
  activeClientSession: ClientWorkSession | undefined
  workState: WorkState
  taskStats: ToolsTaskStats
  activity: ToolsActivityStats
  isElectronEnv: boolean
  startWork: () => void
  stopWork: () => void
  toggleBreak: () => void
  startClientSession: (input: {
    clientName: string
    sessionType: ClientSessionType
    recordingLink?: string
    tags: string[]
    notes?: string
    assignedAgent: string
  }) => boolean
  endClientSession: () => void
}

const defaultWorkSession: ToolsWorkSession = {
  isMonitoring: false,
  isOnBreak: false,
  sessionStart: null,
  breakStart: null,
  breakDurationMs: 0,
  idleDurationMs: 0,
  sessionDurationMs: 0,
  updatedAt: new Date().toISOString(),
}

const defaultActivity: ToolsActivityStats = {
  activeTimeMs: 0,
  idleTimeMs: 0,
  totalTimeMs: 0,
  screenshotsCount: 0,
  activitiesCount: 0,
  productivityScore: 0,
  clientWorkMinutes: 0,
}

const ToolsSessionContext = createContext<ToolsSessionContextValue | null>(null)

export function ToolsSessionProvider({ children }: { children: React.ReactNode }) {
  const { electronAPI, isElectron: isElectronEnv } = useElectronFeatures()
  const [policy, setPolicy] = useState<ToolsPolicy>(DEFAULT_TOOLS_POLICY)
  const [workSession, setWorkSession] = useState<ToolsWorkSession>(defaultWorkSession)
  const [clientSessions, setClientSessions] = useState<ClientWorkSession[]>([])
  const [taskStats, setTaskStats] = useState<ToolsTaskStats>({
    received: 0,
    pending: 0,
    completed: 0,
  })
  const [activity, setActivity] = useState<ToolsActivityStats>(defaultActivity)
  const breakStartRef = useRef<Date | null>(null)
  const sessionStartRef = useRef<Date | null>(null)
  const workSessionRef = useRef(workSession)
  const clientSessionsRef = useRef(clientSessions)
  // Server clock minus this device's clock, so timers count from the server's start time
  const clockOffsetRef = useRef(0)
  // Bumped on every local action; a poll that started before it is ignored
  const actionSeqRef = useRef(0)

  workSessionRef.current = workSession
  clientSessionsRef.current = clientSessions

  const activeClientSession = useMemo(
    () => clientSessions.find((session) => session.status === 'active'),
    [clientSessions]
  )

  const effectiveBreakMs = useMemo(() => {
    let total = workSession.breakDurationMs
    if (workSession.isOnBreak && breakStartRef.current) {
      total += Date.now() - breakStartRef.current.getTime()
    }
    return total
  }, [workSession.breakDurationMs, workSession.isOnBreak])

  const workState: WorkState = useMemo(() => {
    if (activeClientSession) return 'client_work'
    if (workSession.isOnBreak) return 'break'
    if (workSession.isMonitoring) {
      return workSession.idleDurationMs > 60_000 ? 'idle' : 'active'
    }
    return 'inactive'
  }, [activeClientSession, workSession])

  const persistLocal = useCallback(
    (session: ToolsWorkSession, sessions: ClientWorkSession[]) => {
      if (typeof window === 'undefined') return
      window.localStorage.setItem(TOOLS_WORK_SESSION_STORAGE_KEY, JSON.stringify(session))
      window.localStorage.setItem(TOOLS_CLIENT_SESSIONS_STORAGE_KEY, JSON.stringify(sessions))
    },
    []
  )

  const applyPolicyFromStorage = useCallback(() => {
    if (typeof window === 'undefined') return
    try {
      const raw = window.localStorage.getItem(TOOLS_POLICY_STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<ToolsPolicy>
      setPolicy((prev) => ({
        ...prev,
        totalWorkHours: parsed.totalWorkHours ?? prev.totalWorkHours,
        allowedBreakMinutes: parsed.allowedBreakMinutes ?? prev.allowedBreakMinutes,
        screenshotIntervalMinutes:
          parsed.screenshotIntervalMinutes ?? prev.screenshotIntervalMinutes,
      }))
    } catch (error) {
      console.error('Failed to parse local tools policy:', error)
    }
  }, [])

  // The server owns the work session (lib/tools/work-session.ts). The desktop app
  // and this page both show what it returns and change it only by sending actions.
  const applyServerSession = useCallback((remote: ToolsWorkSession | null, serverTime?: string) => {
    if (serverTime) clockOffsetRef.current = new Date(serverTime).getTime() - Date.now()
    const session = remote || defaultWorkSession
    sessionStartRef.current = session.isMonitoring && session.sessionStart ? new Date(session.sessionStart) : null
    breakStartRef.current = session.isOnBreak && session.breakStart ? new Date(session.breakStart) : null
    workSessionRef.current = session
    setWorkSession(session)
  }, [])

  const fetchServerSession = useCallback(async () => {
    const seq = actionSeqRef.current
    try {
      const res = await fetch('/api/tools/session')
      if (!res.ok) return
      const data = await res.json()
      // A start, break or stop clicked while this request was out wins
      if (seq !== actionSeqRef.current) return
      applyServerSession(data.session || null, data.serverTime)
    } catch (error) {
      console.error('Work session poll failed:', error)
    }
  }, [applyServerSession])

  const sendSessionAction = useCallback(
    async (action: 'start' | 'break' | 'resume' | 'stop') => {
      const seq = ++actionSeqRef.current
      try {
        const res = await fetch('/api/tools/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // The first Start work of the day checks the person in; late is judged
          // in their own time zone
          body: JSON.stringify({ action, source: 'web', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
        })
        if (!res.ok) throw new Error(`Work session ${action} failed`)
        const data = await res.json()
        if (seq === actionSeqRef.current) applyServerSession(data.session || null, data.serverTime)
      } catch (error) {
        console.error('Work session action failed:', error)
        // Show the server's session again instead of a change it never got
        if (seq === actionSeqRef.current) {
          actionSeqRef.current++
          void fetchServerSession()
        }
      }
    },
    [applyServerSession, fetchServerSession]
  )

  const loadRemote = useCallback(async () => {
    try {
      const [policyRes, sessionRes, clientRes, summaryRes] = await Promise.all([
        fetch('/api/tools/policy'),
        fetch('/api/tools/session'),
        fetch('/api/tools/client-sessions'),
        fetch('/api/tools/summary'),
      ])

      if (policyRes.ok) {
        const data = await policyRes.json()
        if (data.policy) {
          setPolicy(data.policy)
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(
              TOOLS_POLICY_STORAGE_KEY,
              JSON.stringify({ ...data.policy, updatedAt: new Date().toISOString() })
            )
          }
        }
      }

      if (sessionRes.ok) {
        const data = await sessionRes.json()
        applyServerSession(data.session || null, data.serverTime)
      }

      if (clientRes.ok) {
        const data = await clientRes.json()
        if (Array.isArray(data.sessions)) {
          setClientSessions(data.sessions)
        }
      }

      if (summaryRes.ok) {
        const data = await summaryRes.json()
        if (data.taskStats) setTaskStats(data.taskStats)
        if (data.activity) setActivity(data.activity)
      }
    } catch (error) {
      console.error('Failed to load tools remote state:', error)
    }
  }, [applyServerSession])

  // Client work sessions are this page's own list; the work session is not sent from here
  const syncClientSessions = useCallback(async (sessions: ClientWorkSession[]) => {
    try {
      const res = await fetch('/api/tools/client-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessions }),
      })
      if (!res.ok) throw new Error('Client sessions sync failed')
    } catch (error) {
      console.error('Client sessions sync failed:', error)
    }
  }, [])

  const refreshSummary = useCallback(async () => {
    try {
      const res = await fetch('/api/tools/summary')
      if (!res.ok) return
      const data = await res.json()
      if (data.taskStats) setTaskStats(data.taskStats)
      if (data.activity) setActivity(data.activity)
    } catch (error) {
      console.error('Failed to refresh tools summary:', error)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const sessionRaw = window.localStorage.getItem(TOOLS_WORK_SESSION_STORAGE_KEY)
      const clientRaw = window.localStorage.getItem(TOOLS_CLIENT_SESSIONS_STORAGE_KEY)
      // Shown until the server answers; the server's session always replaces it
      if (sessionRaw) setWorkSession(JSON.parse(sessionRaw) as ToolsWorkSession)
      if (clientRaw) setClientSessions(JSON.parse(clientRaw) as ClientWorkSession[])
    } catch (error) {
      console.error('Failed to load local tools state:', error)
    }
    applyPolicyFromStorage()
    loadRemote()

    const onPolicyUpdate = () => applyPolicyFromStorage()
    const onSummaryRefresh = () => {
      void loadRemote()
    }
    window.addEventListener('productivity-settings-updated', onPolicyUpdate)
    window.addEventListener('tools-summary-refresh', onSummaryRefresh)
    return () => {
      window.removeEventListener('productivity-settings-updated', onPolicyUpdate)
      window.removeEventListener('tools-summary-refresh', onSummaryRefresh)
    }
  }, [applyPolicyFromStorage, loadRemote])

  useEffect(() => {
    if (!isElectronEnv || !electronAPI) return

    const loadElectron = async () => {
      try {
        const status = await electronAPI.getMonitoringStatus?.()
        if (!status) return
        // Working, break and start time come from the server; the app adds idle time
        setWorkSession((prev) => ({
          ...prev,
          idleDurationMs: status.idleTime || prev.idleDurationMs,
        }))
      } catch (error) {
        console.error('Electron status load failed:', error)
      }
    }

    const onStats = (data: {
      sessionDuration?: number
      idleTime?: number
      activeTime?: number
      productivityScore?: number
      focusLevel?: number
      screenshotCount?: number
    }) => {
      const sessionDuration = data.sessionDuration || 0
      const idleMs = data.idleTime || 0
      const activeMs = data.activeTime || Math.max(0, sessionDuration - idleMs)
      setWorkSession((prev) => ({
        ...prev,
        idleDurationMs: idleMs,
      }))
      setActivity((prev) => ({
        ...prev,
        activeTimeMs: activeMs,
        idleTimeMs: idleMs,
        totalTimeMs: sessionDuration,
        productivityScore: data.productivityScore ?? computeProductivityScore(activeMs, sessionDuration),
        focusLevel: data.focusLevel ?? computeFocusLevel(activeMs, sessionDuration),
        screenshotsCount: data.screenshotCount ?? prev.screenshotsCount,
      }))
    }

    loadElectron()
    // The desktop app just changed the session; show the server's version now
    electronAPI.onMonitoringStatusChanged?.(() => {
      void fetchServerSession()
    })
    electronAPI.onStatsUpdated?.(onStats)
    electronAPI.onTaskStatsUpdated?.((data: ToolsTaskStats) => {
      if (data) setTaskStats(data)
    })
  }, [isElectronEnv, electronAPI, fetchServerSession])

  // Desktop and web both follow the server's session, checked every 5 seconds
  // and whenever this tab comes back into view
  useEffect(() => {
    const interval = setInterval(() => void fetchServerSession(), 5_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchServerSession()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [fetchServerSession])

  useEffect(() => {
    const tick = setInterval(() => {
      setWorkSession((prev) => {
        if (!prev.isMonitoring || !sessionStartRef.current) return prev
        const serverNow = Date.now() + clockOffsetRef.current
        const sessionDurationMs = Math.max(0, serverNow - sessionStartRef.current.getTime())
        let next = { ...prev, sessionDurationMs }
        if (prev.isOnBreak) {
          next = { ...next, idleDurationMs: prev.idleDurationMs + 1000 }
        }
        return next
      })
    }, 1000)
    return () => clearInterval(tick)
  }, [])

  useEffect(() => {
    if (!workSession.isMonitoring) return
    const interval = setInterval(() => void refreshSummary(), 30_000)
    return () => clearInterval(interval)
  }, [workSession.isMonitoring, refreshSummary])

  // Each button shows its result at once, then the server's answer replaces it
  const startWork = useCallback(() => {
    if (isElectronEnv && electronAPI) {
      try {
        electronAPI.startMonitoring?.()
      } catch (error) {
        console.error('Electron start failed:', error)
      }
    }
    if (!workSessionRef.current.isMonitoring) {
      const now = new Date(Date.now() + clockOffsetRef.current).toISOString()
      applyServerSession({
        ...defaultWorkSession,
        isMonitoring: true,
        sessionStart: now,
        updatedAt: now,
      })
    }
    void sendSessionAction('start')
  }, [isElectronEnv, electronAPI, applyServerSession, sendSessionAction])

  const stopWork = useCallback(() => {
    if (isElectronEnv && electronAPI) {
      try {
        electronAPI.stopMonitoring?.()
      } catch (error) {
        console.error('Electron stop failed:', error)
      }
    }
    const prev = workSessionRef.current
    applyServerSession({ ...prev, isMonitoring: false, isOnBreak: false, breakStart: null })
    void sendSessionAction('stop')
    void refreshSummary()
  }, [isElectronEnv, electronAPI, applyServerSession, sendSessionAction, refreshSummary])

  const toggleBreak = useCallback(() => {
    const prev = workSessionRef.current
    if (!prev.isMonitoring) return
    if (prev.isOnBreak) {
      applyServerSession({ ...prev, isOnBreak: false, breakStart: null })
      void sendSessionAction('resume')
      return
    }
    const now = new Date(Date.now() + clockOffsetRef.current).toISOString()
    applyServerSession({ ...prev, isOnBreak: true, breakStart: now })
    void sendSessionAction('break')
  }, [applyServerSession, sendSessionAction])

  const startClientSession = useCallback(
    (input: {
      clientName: string
      sessionType: ClientSessionType
      recordingLink?: string
      tags: string[]
      notes?: string
      assignedAgent: string
    }) => {
      if (activeClientSession) return false
      const session: ClientWorkSession = {
        id: crypto.randomUUID(),
        clientName: input.clientName.trim(),
        sessionType: input.sessionType,
        recordingLink: input.recordingLink,
        tags: input.tags,
        assignedAgent: input.assignedAgent,
        notes: input.notes,
        startTime: new Date().toISOString(),
        status: 'active',
      }
      const next = [session, ...clientSessions]
      setClientSessions(next)
      persistLocal(workSession, next)
      void syncClientSessions(next)
      return true
    },
    [activeClientSession, clientSessions, persistLocal, workSession, syncClientSessions]
  )

  const endClientSession = useCallback(() => {
    if (!activeClientSession) return
    const now = new Date()
    const durationMinutes = Math.max(
      1,
      Math.round((now.getTime() - new Date(activeClientSession.startTime).getTime()) / 60000)
    )
    const next = clientSessions.map((session) =>
      session.id === activeClientSession.id
        ? {
            ...session,
            status: 'completed' as const,
            endTime: now.toISOString(),
            durationMinutes,
          }
        : session
    )
    setClientSessions(next)
    persistLocal(workSession, next)
    void syncClientSessions(next)
    void refreshSummary()
  }, [activeClientSession, clientSessions, persistLocal, workSession, syncClientSessions, refreshSummary])

  useEffect(() => {
    persistLocal(workSession, clientSessions)
  }, [workSession, clientSessions, persistLocal])

  // In a browser, score the live session (its own, or the one mirrored from the
  // desktop app) with the same formulas the desktop app uses, so Productivity and
  // Focus Level match it and update every second instead of every 20s.
  const liveActivity = useMemo<ToolsActivityStats>(() => {
    if (isElectronEnv || !workSession.isMonitoring) return activity
    const totalMs = workSession.sessionDurationMs
    const idleMs = Math.min(totalMs, workSession.idleDurationMs)
    const activeMs = Math.max(0, totalMs - idleMs)
    return {
      ...activity,
      activeTimeMs: activeMs,
      idleTimeMs: idleMs,
      totalTimeMs: totalMs,
      productivityScore: computeProductivityScore(activeMs, totalMs),
      focusLevel: computeFocusLevel(activeMs, totalMs),
    }
  }, [activity, isElectronEnv, workSession.isMonitoring, workSession.sessionDurationMs, workSession.idleDurationMs])

  const value: ToolsSessionContextValue = {
    policy,
    workSession,
    clientSessions,
    activeClientSession,
    workState,
    taskStats,
    activity: liveActivity,
    isElectronEnv,
    startWork,
    stopWork,
    toggleBreak,
    startClientSession,
    endClientSession,
  }

  return <ToolsSessionContext.Provider value={value}>{children}</ToolsSessionContext.Provider>
}

export function useToolsSession() {
  const context = useContext(ToolsSessionContext)
  if (!context) {
    throw new Error('useToolsSession must be used within ToolsSessionProvider')
  }
  return context
}

export function useToolsSessionOptional() {
  return useContext(ToolsSessionContext)
}
