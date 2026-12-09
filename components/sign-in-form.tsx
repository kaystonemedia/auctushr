"use client"

import { useState, useEffect, useRef } from 'react'
import { openDesktopAppSignedIn } from '@/lib/desktop-link-client'
import { useNewAuth } from '@/contexts/new-auth-context'
import { useSearchParams } from 'next/navigation'
import { Logo } from './logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { validateSignUpPassword } from '@/lib/password-validation'

// 'signin': email + password. 'setup': email + new password + confirm (invited or uninitialized accounts).
type SignInMode = 'signin' | 'setup'

const INVITE_REQUIRED_MESSAGE =
  'Please open the link in your invite email to create your password. If you cannot find it, ask your administrator to resend the invite.'

export function SignInForm() {
  const { login, isLoading: authLoading, user } = useNewAuth()
  const searchParams = useSearchParams()
  const inviteToken = searchParams.get('invite') || undefined

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)
  const [mode, setMode] = useState<SignInMode>(inviteToken ? 'setup' : 'signin')
  const [isElectronAuth, setIsElectronAuth] = useState(false)
  // The desktop hand-off must run once: a second run reached the desktop app after
  // it had finished signing in, and the tab ended on "localhost refused to connect"
  const electronHandoffStartedRef = useRef(false)

  // Check if this is an Electron authentication request
  useEffect(() => {
    const electronParam = searchParams.get('electron')
    const callbackParam = searchParams.get('callback')

    if (electronParam === 'true' && callbackParam) {
      setIsElectronAuth(true)
    }
  }, [searchParams])

  // Opened by the desktop app's sign-in button (desktop=1): once signed in, hand
  // this login to the app with a one-time code
  const isDesktopLink = searchParams.get('desktop') === '1'
  useEffect(() => {
    if (!isDesktopLink || !user || authLoading || electronHandoffStartedRef.current) return
    electronHandoffStartedRef.current = true
    setError('')
    setNotice('Opening the AuctusHR desktop app... When it shows Authenticated, you can close this tab.')
    openDesktopAppSignedIn().catch((handoffError) => {
      console.error('Desktop sign-in failed:', handoffError)
      electronHandoffStartedRef.current = false
      setNotice('')
      setError('Could not sign in the desktop app. Please try again from the app.')
    })
  }, [isDesktopLink, user, authLoading])

  // Signed in (already, or just now) on a desktop sign-in page: hand the login to the app
  useEffect(() => {
    if (isElectronAuth && user && !authLoading && !electronHandoffStartedRef.current) {
      electronHandoffStartedRef.current = true
      handleElectronCallback()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isElectronAuth, user, authLoading])

  const handleElectronCallback = async () => {
    try {
      console.log('handleElectronCallback called')
      const callback = searchParams.get('callback')
      const state = searchParams.get('state')

      console.log('Callback params:', { callback, state, user: user?.email })

      if (!callback) {
        console.error('No callback URL found')
        setError('Missing callback URL for Electron authentication')
        return
      }

      if (!user) {
        console.error('No user found for Electron callback')
        setError('User not authenticated')
        return
      }

      // Pass the desktop app's local return address on: by the time this runs the
      // page address may have changed, so the server cannot rely on the referrer
      const callbackUrl = `/api/auth/electron-callback?state=${encodeURIComponent(state || '')}&callback=${encodeURIComponent(callback)}`
      try {
        // Renews the login cookie if needed; the callback reads the cookie, never a
        // token in the URL
        await fetch('/api/auth/token', { cache: 'no-store' })
      } catch (tokenError) {
        console.warn('Could not refresh the session before the Electron callback:', tokenError)
      }
      console.log('Redirecting to Electron callback')

      // Show user feedback
      setError('') // Clear any existing errors
      // Update UI to show we're processing
      const messageDiv = document.createElement('div')
      messageDiv.innerHTML = `
        <div style="position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
                    background: white; padding: 20px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.1);
                    z-index: 9999; text-align: center;">
          <div style="font-size: 18px; margin-bottom: 10px;">🔄 Authenticating with Desktop App...</div>
          <div style="color: #666;">Please wait while we redirect you back to the app.</div>
        </div>
      `
      document.body.appendChild(messageDiv)

      // Redirect after showing the message
      setTimeout(() => {
        window.location.href = callbackUrl
      }, 500)

    } catch (error: unknown) {
      console.error('Electron callback error:', error)
      const message = error instanceof Error ? error.message : 'Unknown error'
      setError(`Authentication failed: ${message}. Please try again.`)
    }
  }

  const switchMode = (next: SignInMode) => {
    setMode(next)
    setPassword('')
    setConfirmPassword('')
    setError('')
    setNotice('')
  }

  const normalizedEmail = () => email.trim().toLowerCase()

  const handleSignIn = async () => {
    try {
      await login(normalizedEmail(), password)
      // Auth context navigates on success.
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (message === 'FIRST_TIME_LOGIN' || message === 'ACCOUNT_NOT_INITIALIZED') {
        // The account exists but has no usable password yet. A first password can
        // only be set from an invite link.
        if (!inviteToken) {
          setError(INVITE_REQUIRED_MESSAGE)
          return
        }
        setMode('setup')
        setPassword('')
        setConfirmPassword('')
        setNotice('Your account needs a password. Please create one to continue.')
        return
      }
      if (message === 'User profile not found') {
        setError('No account found with this email. Please contact your administrator.')
        return
      }
      if (!message || /invalid (login )?credentials/i.test(message)) {
        setError('Incorrect email or password. Please try again.')
        return
      }
      setError(message)
    }
  }

  const handleSetup = async () => {
    if (password !== confirmPassword) {
      setError('Passwords do not match')
      return
    }
    const passwordError = validateSignUpPassword(password)
    if (passwordError) {
      setError(passwordError)
      return
    }
    try {
      // Sets the password, then signs in; auth context navigates on success.
      await login(normalizedEmail(), password, true, inviteToken)
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (message === 'Password has already been set for this account') {
        switchMode('signin')
        setError('This account already has a password. Please sign in.')
        return
      }
      setError(message || 'An error occurred while setting up your password')
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setNotice('')

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(normalizedEmail())) {
      setError('Please enter a valid email address')
      return
    }

    setLoading(true)
    try {
      if (mode === 'setup') {
        await handleSetup()
      } else {
        await handleSignIn()
      }
    } catch (error) {
      console.error('Sign in error:', error)
      setError('An unexpected error occurred')
    } finally {
      setLoading(false)
    }
  }

  // Only the initial session check shows a loader; login errors keep the form mounted.
  if (authLoading) {
    return (
      <div className="flex flex-col items-center justify-center space-y-4">
        <Logo className="h-12 w-auto" />
        <Loader2 className="h-8 w-8 animate-spin text-gray-500" />
        <p className="text-sm text-gray-500">Loading...</p>
      </div>
    )
  }

  const isSetup = mode === 'setup'

  return (
    <div className="space-y-6">
      <div className="text-center">
        <Logo className="mx-auto h-12 w-auto" />
        <h2 className="mt-6 text-3xl font-bold text-gray-900">
          {isSetup ? 'Set up your account' : 'Sign in to your account'}
        </h2>
        {isSetup && (
          <p className="mt-2 text-sm text-gray-600">
            Enter the email your invite was sent to and choose a password.
          </p>
        )}
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {notice && !error && (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      {isElectronAuth && (
        <Alert>
          <AlertDescription>
            🖥️ Authenticating for Auctushr Desktop App...
          </AlertDescription>
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          type="email"
          placeholder="Email address"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          disabled={loading}
          autoComplete="email"
        />

        <div className="relative">
          <Input
            type={showPassword ? 'text' : 'password'}
            placeholder={isSetup ? 'New password' : 'Password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            disabled={loading}
            autoComplete={isSetup ? 'new-password' : 'current-password'}
            className="pr-10"
          />
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-500 hover:text-gray-700"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        {isSetup && (
          <div className="relative">
            <Input
              type={showConfirmPassword ? 'text' : 'password'}
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              disabled={loading}
              autoComplete="new-password"
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((value) => !value)}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-500 hover:text-gray-700"
              aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
            >
              {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        )}

        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isSetup ? (
            'Create password'
          ) : (
            'Sign in'
          )}
        </Button>

        <div className="flex justify-center text-sm">
          {isSetup ? (
            <button
              type="button"
              className="text-gray-600 hover:text-gray-900 underline-offset-4 hover:underline"
              onClick={() => switchMode('signin')}
              disabled={loading}
            >
              Already have a password? Sign in
            </button>
          ) : (
            <a
              href="/auth/forgot-password"
              className="text-gray-600 hover:text-gray-900 underline-offset-4 hover:underline"
            >
              Forgot password?
            </a>
          )}
        </div>
      </form>
    </div>
  )
}
