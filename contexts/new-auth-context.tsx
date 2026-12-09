'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { resetSupabaseSessionTokenCache } from '@/lib/supabase/client'
import { toast } from 'react-hot-toast'
import { useRouter, usePathname } from 'next/navigation'
import { UserRole } from '@/types/user'

interface User {
  id: string
  uid: string
  email: string
  name: string
  role: UserRole
  department?: string
  position?: string
  managerId?: string | null
  phone?: string
  mobileNumber?: string | null
  ssnitNumber?: string | null
  bankAccount?: {
    accountNumber?: string
    bankCode?: string
    accountName?: string
    bankName?: string
    branch?: string
  } | null
  emergencyContact?: {
    name?: string
    relationship?: string
    phone?: string
  } | null
  avatar?: string
  createdAt?: Date
  updatedAt?: Date
  requiresPasswordChange: boolean
}

interface LegacyFirebaseUser {
  uid: string
  email: string
  getIdToken: () => Promise<string>
}

interface AuthContextType {
  user: User | null
  firebaseUser: LegacyFirebaseUser | null
  isLoading: boolean
  error: string | null
  login: (email: string, password: string, isPasswordSetup?: boolean, inviteToken?: string) => Promise<void>
  logout: () => Promise<void>
  updateUser: (data: Partial<User>) => Promise<void>
  requiresPasswordChange: boolean
}

// Sign-in page opened by the desktop app (desktop=1, or older apps' electron=true with a callback)
function isDesktopSignIn() {
  if (typeof window === 'undefined') return false
  const params = new URLSearchParams(window.location.search)
  if (window.location.pathname !== '/auth/sign-in') return false
  return params.get('desktop') === '1' || (params.get('electron') === 'true' && Boolean(params.get('callback')))
}

export const NewAuthContext = createContext<AuthContextType>({
  user: null,
  firebaseUser: null,
  isLoading: true,
  error: null,
  login: async () => {},
  logout: async () => {},
  updateUser: async () => {},
  requiresPasswordChange: false
})

const roleBasedRoutes = {
  admin: ['/dashboard', '/profile', '/employees', '/attendance', '/leave', '/payroll', '/payslip', '/documents', '/productivity', '/performance', '/settings', '/help', '/support', '/managers', '/administrators', '/tasks', '/departments', '/wellness-check-in', '/whos-away', '/add-employee', '/todo', '/fix-assignments', '/tools', '/toolkit', '/monitoring'],
  manager: ['/dashboard', '/profile', '/employees', '/attendance', '/leave', '/payroll', '/payslip', '/documents', '/productivity', '/performance', '/settings', '/help', '/support', '/tasks', '/departments', '/wellness-check-in', '/whos-away', '/fix-assignments', '/tools', '/toolkit', '/monitoring'],
  employee: ['/dashboard', '/profile', '/attendance', '/my-tasks', '/leave', '/payslip', '/help', '/support', '/fix-assignments', '/tools', '/toolkit']
}

async function fetchCurrentUser(): Promise<User | null> {
  const result = await fetchCurrentUserResult()
  return result.user
}

// The profile lookup after sign-in, with the reason when it fails, so a refused or
// failed request is not reported as a missing account
async function fetchCurrentUserResult(): Promise<{ user: User | null; status: number }> {
  try {
    const response = await fetch('/api/auth/me', { cache: 'no-store' })
    if (!response.ok) return { user: null, status: response.status }
    const payload = await response.json()
    return { user: payload.user || null, status: response.status }
  } catch {
    return { user: null, status: 0 }
  }
}

async function fetchSessionToken(): Promise<string> {
  const response = await fetch('/api/auth/token', { cache: 'no-store' })
  if (!response.ok) {
    throw new Error('Unable to fetch session token')
  }
  const payload = await response.json()
  return payload.token
}

export function NewAuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [requiresPasswordChange, setRequiresPasswordChange] = useState(false)

  useEffect(() => {
    let isMounted = true
    const hydrateUser = async () => {
      try {
        const currentUser = await fetchCurrentUser()
        if (!isMounted) return
        setUser(currentUser)
        setRequiresPasswordChange(Boolean(currentUser?.requiresPasswordChange))
      } catch (hydrateError) {
        console.error('Failed to hydrate auth session:', hydrateError)
        if (isMounted) setUser(null)
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }
    hydrateUser()
    return () => {
      isMounted = false
    }
  }, [])

  useEffect(() => {
    if (isLoading) return
    // Users who must change their password stay on that page until they do
    if (user && requiresPasswordChange) {
      if (pathname !== '/auth/change-password') router.push('/auth/change-password')
      return
    }
    if (pathname?.startsWith('/auth/') && user && pathname !== '/auth/change-password') {
      // A desktop app sign-in finishes on the sign-in page (it hands the login back
      // to the app); going to the dashboard first broke that hand-off
      if (isDesktopSignIn()) return
      router.push('/dashboard')
      return
    }
    if (!pathname?.startsWith('/auth/') && !user) {
      router.push('/auth/sign-in')
      return
    }
    if (user && !pathname?.startsWith('/auth/')) {
      if (pathname === '/unauthorized') return
      if (pathname === '/') {
        router.push('/dashboard')
        return
      }
      const allowedRoutes = roleBasedRoutes[user.role as keyof typeof roleBasedRoutes]
      if (allowedRoutes && !allowedRoutes.some((route) => pathname?.startsWith(route))) {
        router.push('/unauthorized')
      }
    }
  }, [user, isLoading, pathname, router, requiresPasswordChange])

  const login = async (email: string, password: string, isPasswordSetup = false, inviteToken?: string) => {
    // Don't toggle the global isLoading here: the sign-in page swaps to a spinner
    // while it is true, which unmounts the form and wipes its error state.
    try {
      setError(null)

      if (isPasswordSetup) {
        const setupResponse = await fetch('/api/auth/first-time-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, inviteToken })
        })
        const setupPayload = await setupResponse.json()
        if (!setupResponse.ok) {
          throw new Error(setupPayload.error || 'Failed to set password')
        }
      }

      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      })
      const payload = await response.json()
      if (!response.ok) {
        const code = payload.error || 'Failed to sign in'
        if (code === 'ACCOUNT_NOT_INITIALIZED') {
          throw new Error('ACCOUNT_NOT_INITIALIZED')
        }
        throw new Error(code)
      }

      // Signed in now: forget the failed token requests made while signed out
      resetSupabaseSessionTokenCache()
      const { user: currentUser, status } = await fetchCurrentUserResult()
      if (!currentUser) {
        if (status === 404) throw new Error('User profile not found')
        if (status === 429) throw new Error('Too many requests right now. Please wait a minute and try again.')
        throw new Error('Signed in, but your profile could not be loaded. Please try again.')
      }

      setUser(currentUser)
      setRequiresPasswordChange(Boolean(currentUser.requiresPasswordChange))

      if (currentUser.requiresPasswordChange && !isPasswordSetup) {
        router.push('/auth/change-password')
      } else if (!isDesktopSignIn()) {
        router.push('/dashboard')
      }
    } catch (loginError) {
      if (
        loginError instanceof Error &&
        loginError.message === 'ACCOUNT_NOT_INITIALIZED'
      ) {
        throw loginError
      }
      const normalized = loginError instanceof Error ? loginError.message : 'Failed to sign in'
      setError(normalized)
      throw loginError
    }
  }

  const logout = async () => {
    try {
      setIsLoading(true)
      await fetch('/api/auth/logout', { method: 'POST' })
      setUser(null)
      setRequiresPasswordChange(false)
      toast.success('Successfully signed out')
      router.push('/auth/sign-in')
    } catch (logoutError) {
      console.error('Logout error:', logoutError)
      setError('Failed to sign out')
      toast.error('Failed to sign out')
      throw logoutError
    } finally {
      setIsLoading(false)
    }
  }

  const updateUser = async (data: Partial<User>) => {
    const response = await fetch('/api/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    })
    if (!response.ok) {
      const errorPayload = await response.json().catch(() => ({}))
      throw new Error(errorPayload.error || 'Failed to update profile')
    }
    const payload = await response.json()
    setUser((prev) => (prev ? { ...prev, ...payload.user } : payload.user))
  }

  const firebaseUser: LegacyFirebaseUser | null = user
    ? {
        uid: user.uid,
        email: user.email,
        getIdToken: fetchSessionToken
      }
    : null

  return (
    <NewAuthContext.Provider
      value={{
        user,
        firebaseUser,
        isLoading,
        error,
        login,
        logout,
        updateUser,
        requiresPasswordChange
      }}
    >
      {children}
    </NewAuthContext.Provider>
  )
}

export function useNewAuth() {
  const context = useContext(NewAuthContext)
  if (context === undefined) {
    throw new Error('useNewAuth must be used within a NewAuthProvider')
  }
  return context
}
