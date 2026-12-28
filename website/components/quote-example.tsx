'use client'

import { useState } from 'react'
import { CheckCheck, Clock, MessageCircle, RotateCcw, CornerUpLeft } from 'lucide-react'

/** A local illustration of a reply. Never connected to a sending account. */
export function QuoteExample() {
  const [answered, setAnswered] = useState(false)
  return (
    <div className="product-window quote-example">
      <div className="product-window__top">
        <MessageCircle size={18} aria-hidden="true" />
        WhatsApp
        <span>Example only</span>
      </div>
      <div className="quote-example__thread">
        <p>Hi Sam, how many units should we quote for delivery to Canada?</p>
        <div className="quote-example__response" aria-live="polite">
          {answered && <p>200 units by Friday, please.</p>}
          <span>
            {answered ? <CheckCheck size={16} /> : <Clock size={16} />}
            {answered
              ? 'Reply received. Reminder cancelled.'
              : 'Waiting for Sam. Reminder scheduled.'}
          </span>
        </div>
      </div>
      <button type="button" onClick={() => setAnswered(!answered)}>
        {answered ? <RotateCcw size={16} /> : <CornerUpLeft size={16} />}
        {answered ? 'Reset example' : 'Simulate Sam’s reply'}
      </button>
    </div>
  )
}
