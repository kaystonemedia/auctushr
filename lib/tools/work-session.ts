// The one place a work session changes. Desktop and web send actions (start,
// break, resume, stop) and the server applies them here with its own clock, so
// both apps always show the same session.
// Only type imports: tests/work-session.test.mts imports this file directly.
import type { ToolsWorkSession } from '@/types/tools'

export type WorkSessionAction = 'start' | 'break' | 'resume' | 'stop' | 'heartbeat'
export const WORK_SESSION_ACTIONS: WorkSessionAction[] = ['start', 'break', 'resume', 'stop', 'heartbeat']

export type StoredWorkSession = ToolsWorkSession & {
  /** Goes up by one on every start, break, resume or stop */
  version?: number
  /** Server time of the last start, break, resume or stop */
  lastTransitionAt?: string
}

export const EMPTY_WORK_SESSION: StoredWorkSession = {
  isMonitoring: false,
  isOnBreak: false,
  sessionStart: null,
  breakStart: null,
  breakDurationMs: 0,
  idleDurationMs: 0,
  sessionDurationMs: 0,
  updatedAt: new Date(0).toISOString(),
  version: 0,
}

export interface ActionInput {
  action: WorkSessionAction
  source?: 'web' | 'desktop'
  /** Heartbeat only: idle time the desktop app measured in this session */
  idleDurationMs?: number
}

/** Fills in the live durations for a read, using the server clock. */
export function withLiveDurations(session: StoredWorkSession | null, now: number): StoredWorkSession {
  const s = { ...EMPTY_WORK_SESSION, ...(session || {}) }
  if (s.isMonitoring && s.sessionStart) {
    s.sessionDurationMs = Math.max(0, now - Date.parse(s.sessionStart))
  }
  return s
}

/**
 * Applies one action. Returns the new session and whether it changed state
 * (a repeated action, such as start while already working, changes nothing).
 */
export function applyWorkSessionAction(
  current: StoredWorkSession | null,
  input: ActionInput,
  now: number
): { session: StoredWorkSession; changed: boolean } {
  const s: StoredWorkSession = { ...EMPTY_WORK_SESSION, ...(current || {}) }
  const iso = new Date(now).toISOString()
  const transition = (next: Partial<StoredWorkSession>) => ({
    session: {
      ...s,
      ...next,
      version: (s.version || 0) + 1,
      lastTransitionAt: iso,
      updatedAt: iso,
      source: input.source || s.source,
    },
    changed: true,
  })
  const closeBreak = () =>
    s.isOnBreak && s.breakStart ? s.breakDurationMs + Math.max(0, now - Date.parse(s.breakStart)) : s.breakDurationMs

  switch (input.action) {
    case 'start':
      if (s.isMonitoring && s.isOnBreak) {
        return transition({ isOnBreak: false, breakStart: null, breakDurationMs: closeBreak() })
      }
      if (s.isMonitoring) break
      return transition({
        isMonitoring: true,
        isOnBreak: false,
        sessionStart: iso,
        breakStart: null,
        breakDurationMs: 0,
        idleDurationMs: 0,
        sessionDurationMs: 0,
      })
    case 'break':
      if (!s.isMonitoring || s.isOnBreak) break
      return transition({ isOnBreak: true, breakStart: iso })
    case 'resume':
      if (!s.isMonitoring || !s.isOnBreak) break
      return transition({ isOnBreak: false, breakStart: null, breakDurationMs: closeBreak() })
    case 'stop':
      if (!s.isMonitoring) break
      return transition({
        isMonitoring: false,
        isOnBreak: false,
        breakStart: null,
        breakDurationMs: closeBreak(),
        sessionDurationMs: s.sessionStart ? Math.max(0, now - Date.parse(s.sessionStart)) : s.sessionDurationMs,
      })
    case 'heartbeat':
      // Only updates measured idle time; never starts, pauses or stops a session
      if (s.isMonitoring && typeof input.idleDurationMs === 'number' && input.idleDurationMs >= 0) {
        return {
          session: { ...s, idleDurationMs: Math.max(s.idleDurationMs, input.idleDurationMs), updatedAt: iso },
          changed: false,
        }
      }
      break
  }
  return { session: s, changed: false }
}

/**
 * Desktop installs older than 1.2.0 still send whole snapshots. Turn a snapshot
 * into the action it stands for, so it can never overwrite a change made in the
 * other app (for example, restart a session the web app just stopped).
 */
export function actionFromLegacySnapshot(
  current: StoredWorkSession | null,
  snapshot: Partial<ToolsWorkSession>,
  now: number
): ActionInput {
  const s = { ...EMPTY_WORK_SESSION, ...(current || {}) }
  const source = snapshot.source === 'desktop' ? 'desktop' : 'web'
  const heartbeat: ActionInput = { action: 'heartbeat', source, idleDurationMs: snapshot.idleDurationMs }
  const lastChange = s.lastTransitionAt ? Date.parse(s.lastTransitionAt) : 0
  const sameSession = Boolean(snapshot.sessionStart) && snapshot.sessionStart === s.sessionStart
  // A snapshot taken before the last change is out of date
  const after = (time?: string | null) => Boolean(time) && Date.parse(time as string) > lastChange

  if (!snapshot.isMonitoring) {
    return s.isMonitoring && (sameSession || after(snapshot.updatedAt)) ? { action: 'stop', source } : heartbeat
  }
  if (!s.isMonitoring) {
    return after(snapshot.sessionStart) ? { action: 'start', source } : heartbeat
  }
  if (snapshot.isOnBreak && !s.isOnBreak) {
    return after(snapshot.breakStart) ? { action: 'break', source } : heartbeat
  }
  if (!snapshot.isOnBreak && s.isOnBreak) {
    // Old snapshots carry no resume time; accept it once the break is settled
    return sameSession && now - lastChange > 20_000 ? { action: 'resume', source } : heartbeat
  }
  return heartbeat
}
