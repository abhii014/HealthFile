import { useState, type FormEvent } from 'react'
import { ArrowLeft, MailCheck } from 'lucide-react'
import { api, errorText, type Recovery } from './api'
import { Logo } from './ui'

export type PasswordScreen = Recovery | { status: 'request'; email: string }
const titles = {
  request: 'Forgot your password?',
  sent: 'Check your email',
  expired: 'This link is no longer valid',
  reset: 'Choose a new password',
  done: 'Password updated',
}

export function PasswordReset({
  initial,
  back,
}: {
  initial: PasswordScreen
  back: (email: string) => void
}) {
  const [step, setStep] = useState<keyof typeof titles>(initial.status)
  const [email, setEmail] = useState('email' in initial ? initial.email : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try {
      if (step === 'request') {
        await api('forgot-password', 'POST', { email: email.trim() })
        setStep('sent')
      } else if (step === 'reset') {
        if (data.get('password') !== data.get('repeat'))
          throw Error('Your passwords do not match. Please re-enter them.')
        const result = await api('reset-password', 'POST', { password: data.get('password') })
        setStep(result.expired ? 'expired' : 'done')
      } else if (step === 'done') {
        back(email)
      } else setStep('request')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="center">
      <div className="login">
        <Logo />
        <h2>{titles[step]}</h2>
        <form key={step} className="pad authform" onSubmit={submit}>
          {step === 'request' && (
            <>
              <p className="tip">
                Enter the email you used for HealthFile. We’ll send a link to reset your HealthFile
                password.
              </p>
              <label>
                Email
                <input
                  type="email"
                  autoComplete="email"
                  name="email"
                  required
                  readOnly={busy}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    setError('')
                  }}
                />
              </label>
              <p className="hint">
                During testing, email delivery is limited to project team addresses.
              </p>
            </>
          )}
          {step === 'sent' && (
            <section className="tip verify" role="status">
              <strong>
                <MailCheck /> Reset link requested
              </strong>
              If <b>{email.trim()}</b> is registered and eligible for email, open the newest password
              reset link in your inbox. Check spam too.
              <p>Keep the link private. You can close this tab.</p>
            </section>
          )}
          {step === 'reset' && (
            <>
              <p className="tip verify">
                Reset the HealthFile password for <b>{email}</b>. Your email account password stays the
                same.
              </p>
              <label>
                New password
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={10}
                  maxLength={150}
                  readOnly={busy}
                  placeholder="At least 10 characters"
                />
              </label>
              <label>
                Confirm new password
                <input
                  name="repeat"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={10}
                  maxLength={150}
                  readOnly={busy}
                />
              </label>
            </>
          )}
          {step === 'expired' && (
            <p role="alert" className="tip">
              This link may have expired or already been used. Request a new reset link, or sign in if
              you were confirming your email.
            </p>
          )}
          {step === 'done' && (
            <p role="status" className="tip">
              Your HealthFile password has changed. Sign in with your new password.
            </p>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="primary block" disabled={busy}>
            {busy
              ? 'Please wait…'
              : {
                  request: 'Send reset link',
                  sent: 'Use another email',
                  expired: 'Request a new link',
                  reset: 'Update password',
                  done: 'Sign in',
                }[step]}
          </button>
          {step !== 'done' && (
            <button
              type="button"
              className="link block"
              disabled={busy}
              onClick={() => {
                if (step === 'reset') void api('cancel-reset', 'POST')
                back(email)
              }}
            >
              <ArrowLeft />
              Back to sign in
            </button>
          )}
        </form>
      </div>
    </main>
  )
}
