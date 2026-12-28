'use client'

import { useState, type ReactNode } from 'react'
import { LazyMotion, domAnimation, m } from 'motion/react'
import {
  ArrowUpRight,
  CalendarDays,
  CheckCheck,
  CircleCheck,
  Inbox,
  PanelsTopLeft,
  Users,
  Columns3,
  Send,
  MessageSquareText,
} from 'lucide-react'
import { BrandMark } from './brand-mark'
import { useMotionPreference } from './motion-toggle'
import { site } from '@/lib/site-content'

const threads = [
  {
    name: 'Maya Chen',
    initials: 'MC',
    company: 'Studio North',
    channel: 'WhatsApp',
    time: '10:42',
    stage: 'Proposal',
    next: 'Review the quote',
    due: 'Today, 2 PM',
    ask: 'Can you send a quote for 12 seats?',
    answer: 'Of course! I’ll include both monthly and annual options.',
    reply: 'Perfect, thank you!',
  },
  {
    name: 'Leo Davis',
    initials: 'LD',
    company: 'Fieldwork',
    channel: 'Email',
    time: '10:28',
    stage: 'Qualified',
    next: 'Product walkthrough',
    due: 'Friday, 11 AM',
    ask: 'Could we walk through the inbox together?',
    answer: 'Does Friday at 11 work for you and your team?',
    reply: 'Yes, I’ll invite the team.',
  },
  {
    name: 'Anika Rao',
    initials: 'AR',
    company: 'Forma',
    channel: 'Telegram',
    time: '09:57',
    stage: 'New lead',
    next: 'Send the install guide',
    due: 'Today, 3 PM',
    ask: 'Can we run this on our own server?',
    answer: 'Yes. I can send a step-by-step installation guide.',
    reply: 'Please send the guide.',
  },
]

const sections = [PanelsTopLeft, Inbox, Users, Columns3, Send, CircleCheck]

export function InboxSample({ icons }: { icons: ReactNode[] }) {
  const [index, select] = useState(0)
  const reduced = useMotionPreference() !== 'on'
  const thread = threads[index]
  return (
    <LazyMotion features={domAnimation}>
      <section className="sample" aria-label="Interactive inbox example with sample conversations">
        <div className="sample-rail" aria-hidden="true">
          <BrandMark />
          {sections.map((Icon) => (
            <Icon key={Icon.displayName} size={18} />
          ))}
        </div>
        <div className="sample-list">
          <strong>
            <Inbox size={17} /> Inbox <small>3</small>
          </strong>
          {threads.map((item, i) => (
            <m.button
              whileTap={reduced ? undefined : { scale: 0.97 }}
              key={item.name}
              aria-pressed={index === i}
              onClick={() => select(i)}
              type="button"
            >
              <span className={'portrait tint-' + i}>
                {item.initials}
                <span>{icons[i]}</span>
              </span>
              <span>
                {item.name}
                <small>{item.reply}</small>
              </span>
              <time>{item.time}</time>
              <span className="sample-name">{item.name}</span>
              <span className="visually-hidden">{item.channel}</span>
            </m.button>
          ))}
        </div>
        <div className="sample-chat" aria-live="polite" aria-atomic="true">
          <strong>
            {thread.name}
            <span>
              {icons[index]} {thread.channel}
            </span>
          </strong>
          <m.div
            key={index}
            initial={reduced ? false : { x: 12 }}
            animate={{ x: 0 }}
            transition={{ duration: 0.22 }}
          >
            <small>Today, {thread.time}</small>
            <p>{thread.ask}</p>
            <p>
              {thread.answer} <CheckCheck size={15} />
            </p>
            <p>{thread.reply}</p>
          </m.div>
          <a href={site.demoUrl}>
            <MessageSquareText size={16} /> Explore the full inbox <ArrowUpRight size={15} />
          </a>
        </div>
        <div className="sample-record">
          <strong>Lead details</strong>
          <small>Company</small>
          {thread.company}
          <small>Deal stage</small>
          <span>{thread.stage}</span>
          <small>Next task</small>
          {thread.next}
          <div>
            <CalendarDays size={14} /> {thread.due}
          </div>
        </div>
      </section>
    </LazyMotion>
  )
}
