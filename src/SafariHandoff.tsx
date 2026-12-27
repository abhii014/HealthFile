import { useState } from 'react'
import { Compass, Copy } from 'lucide-react'

// A WhatsApp link can arrive in the default browser with no referrer.
// This is a hint only. Never redirect automatically or block another sign-in option.
function offerSafari() {
  const ua = navigator.userAgent
  if (!/iPhone|iPod/i.test(ua) || window.matchMedia('(display-mode: standalone)').matches) return false
  return (
    !/Version\/.*Safari\//i.test(ua) ||
    /WhatsApp|CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|Instagram|FBAN|FBAV/i.test(ua)
  )
}

// Start fresh in Safari. Never forward OAuth codes, password links or fragments.
const home = 'https://gethealthfile.vercel.app/'

export function SafariHandoff() {
  const [help, setHelp] = useState<'open' | 'copy' | 'manual' | null>(null)
  if (!offerSafari()) return null

  async function copy() {
    try {
      await navigator.clipboard.writeText(home)
      setHelp('copy')
    } catch {
      setHelp('manual')
    }
  }

  return (
    <aside className="safari-handoff" aria-label="Safari sign-in help">
      <p>Opened from WhatsApp? Start Google sign-in in Safari.</p>
      <div>
        <a href={home.replace('https:', 'x-safari-https:')} onClick={() => setHelp('open')}>
          <Compass size={17} aria-hidden="true" /> Open in Safari
        </a>
        <button type="button" onClick={copy}>
          <Copy aria-hidden="true" /> Copy link
        </button>
      </div>
      <p role="status">
        {help === 'open' && 'If Safari didn’t open, copy the link and paste it into Safari.'}
        {help === 'copy' && 'Link copied. Paste it into Safari, then tap Continue with Google.'}
        {help === 'manual' && (
          <>
            Press and hold to copy this link, then paste it into Safari. <span>{home}</span>
          </>
        )}
      </p>
    </aside>
  )
}
