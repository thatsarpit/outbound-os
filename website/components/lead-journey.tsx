'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { ArrowRight, FileInput, MessageCircle, UserCheck } from 'lucide-react'
import { LazyMotion, domAnimation, m } from 'motion/react'
import { useMotionPreference } from './motion-toggle'

const steps = [
  {
    Icon: FileInput,
    title: 'Capture an enquiry',
    body: 'Sam asks for a quote on your website. The request arrives with the original message and source attached.',
    href: '/form-backend',
    link: 'Connect your form',
  },
  {
    Icon: UserCheck,
    title: 'Give the lead an owner',
    body: 'Assign Sam’s enquiry to a teammate. Everyone can see who is handling it and what Sam needs.',
    href: '/whatsapp-crm',
    link: 'Explore WhatsApp CRM',
  },
  {
    Icon: MessageCircle,
    title: 'Follow up until the reply',
    body: 'With Sam’s permission, send an approved WhatsApp template. Try a reply to see what happens to the next reminder.',
    href: '/whatsapp-automation',
    link: 'Set up WhatsApp automation',
  },
]

export function LeadJourney({ examples }: { examples: ReactNode[] }) {
  const [step, setStep] = useState(0)
  const motion = useMotionPreference() === 'on'
  return (
    <section className="lead-journey page" aria-labelledby="journey-heading">
      <h2 id="journey-heading">
        Follow a quote request
        <br /> <span>from form to reply.</span>
      </h2>
      <div className="journey-grid">
        <div>
          {steps.map(({ Icon, title, body, link, href }, index) => (
            <article key={title}>
              <h3>
                <button
                  type="button"
                  aria-pressed={step === index}
                  aria-controls="journey-example"
                  onClick={() => setStep(index)}
                >
                  <Icon size={21} />
                  {title}
                  <span>0{index + 1}</span>
                </button>
              </h3>
              <div hidden={step !== index}>
                <p>{body}</p>
                <Link href={href}>
                  {link}
                  <ArrowRight size={16} />
                </Link>
              </div>
            </article>
          ))}
        </div>
        <LazyMotion features={domAnimation}>
          <div className="journey-example" id="journey-example" aria-live="polite">
            <m.div
              key={step}
              initial={motion ? { y: 10 } : false}
              animate={{ y: 0 }}
              transition={{ duration: 0.23 }}
            >
              {examples[step]}
            </m.div>
          </div>
        </LazyMotion>
      </div>
    </section>
  )
}
