'use client'

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowUpRight, Search, X } from 'lucide-react'
import Link from 'next/link'

export type SearchPage = { path: string; eyebrow: string; headline: string }

function terms(input: string) {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const suggestions = [
  '/docs/install',
  '/whatsapp-automation',
  '/integrations',
  '/pricing',
  '/managed-hosting',
]

export function SiteSearch({ pages }: { pages: SearchPage[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const words = terms(query).split(' ').filter(Boolean)
  const results = words.length
    ? pages
        .filter((page) => {
          const haystack = terms([page.path, page.eyebrow, page.headline].join(' '))
          return words.every((word) => haystack.includes(word))
        })
        .sort((a, b) => {
          const score = (page: SearchPage) => {
            const slug = terms(page.path.split('/').pop() || 'home')
            if (slug === words.join(' ')) return 0
            if (slug.startsWith(words[0])) return 1
            return 2
          }
          return score(a) - score(b)
        })
    : suggestions.flatMap((path) => pages.filter((page) => page.path === path))

  const open = () => {
    setQuery('')
    dialog.current?.showModal()
    field.current?.focus()
  }

  useEffect(() => {
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        open()
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])

  const navigate = (event: KeyboardEvent<HTMLDialogElement>) => {
    const links = Array.from(event.currentTarget.querySelectorAll('a'))
    if (event.key === 'Enter' && event.target === field.current) {
      event.preventDefault()
      links[0]?.click()
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const index = links.indexOf(event.target as HTMLAnchorElement)
    const next = event.key === 'ArrowDown' ? index + 1 : index === -1 ? links.length - 1 : index - 1
    const target = links[next] ?? field.current
    target?.focus()
  }

  return (
    <>
      <button
        className="find-trigger"
        type="button"
        aria-label="Search website"
        aria-keyshortcuts="Control+k Meta+k"
        title="Search website (Ctrl or ⌘ K)"
        onClick={open}
      >
        <Search size={18} />
        <span>Search</span>
      </button>
      <dialog
        className="find"
        aria-label="Search Outbound OS"
        ref={dialog}
        onKeyDown={navigate}
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close()
        }}
      >
        <div>
          <div className="find-input">
            <Search size={20} />
            <input
              type="search"
              ref={field}
              value={query}
              autoComplete="off"
              aria-label="Search pages"
              placeholder="Search pages and guides"
              onChange={(e) => setQuery(e.target.value)}
            />
            <button aria-label="Close search" type="button" onClick={() => dialog.current?.close()}>
              <X size={19} />
            </button>
          </div>
          <p role="status">
            {words.length
              ? results.length + (results.length === 1 ? ' page found' : ' pages found')
              : 'Quick links'}
          </p>
          <div className="find-results" key={query}>
            {results.map(({ path, eyebrow, headline }) => (
              <Link key={path} prefetch={false} href={path} onClick={() => dialog.current?.close()}>
                <span>
                  <strong>{path === '/' ? 'Home' : eyebrow}</strong>
                  <small>{headline}</small>
                </span>
                <ArrowUpRight size={18} />
              </Link>
            ))}
            {!results.length && (
              <div>
                Try “WhatsApp”, “hosting” or “email”.{' '}
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    field.current?.focus()
                  }}
                >
                  Clear search
                </button>
              </div>
            )}
          </div>
        </div>
      </dialog>
    </>
  )
}
