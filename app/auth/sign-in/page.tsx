'use client'

import { SignInForm } from '@/components/sign-in-form'
import { useNewAuth } from '@/contexts/new-auth-context'
import { Loader2 } from 'lucide-react'

export default function SignInPage() {
  const { isLoading } = useNewAuth()

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  // Fill only the space under the layout's logo header (no min-h-screen, which
  // added a full screen on top of the header and made the page scroll).
  // The bottom padding lifts the form slightly above true center.
  return (
    <div className="flex flex-1 items-center justify-center bg-gray-50 px-4 pb-24 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8">
        <SignInForm />
      </div>
    </div>
  )
}

