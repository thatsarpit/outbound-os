'use client'

import { Fragment, useRef, useState, type ReactNode } from 'react'
import { Search, SearchX, X } from 'lucide-react'

type Group = {
  id: string
  label: string
  heading: ReactNode
  entries: { slug: string; keywords: string; card: ReactNode }[]
}

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// The server renders all cards and brand assets. Only the query and category are local state.
export function Directory({ groups }: { groups: Group[] }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const terms = normalize(query).split(' ')
  const matches = groups.map((group) => ({
    ...group,
    entries: group.entries.filter((entry) => {
      const keywords = normalize(entry.keywords)
      // Short names such as AI should not match the middle of words such as email.
      return terms.every((term) =>
        term.length <= 2 ? (' ' + keywords).includes(' ' + term) : keywords.includes(term),
      )
    }),
  }))
  const visible = matches.filter(
    (group) => group.entries.length && (!category || group.id === category),
  )
  const count = visible.reduce((total, group) => total + group.entries.length, 0)
  const total = matches.reduce((total, group) => total + group.entries.length, 0)

  function clear() {
    setQuery('')
    input.current?.focus()
  }

  return (
    <div className="directory">
      <div role="search" aria-label="Integration directory">
        <div className="directory-search">
          <Search size={20} aria-hidden="true" />
          <input
            aria-label="Search integrations"
            placeholder="Search integrations"
            type="search"
            ref={input}
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') clear()
            }}
          />
          {query && (
            <button type="button" onClick={clear} aria-label="Clear search">
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="directory-filters" role="group" aria-label="Integration category">
          {[
            { id: '', label: 'All', count: total },
            ...matches.map((group) => ({
              id: group.id,
              label: group.label,
              count: group.entries.length,
            })),
          ].map((filter) => (
            <button
              type="button"
              key={filter.id}
              aria-pressed={filter.id === category}
              onClick={() => setCategory(filter.id)}
            >
              {filter.label} <span>{filter.count}</span>
            </button>
          ))}
        </div>
        <p role="status" className="visually-hidden">
          {count} {count === 1 ? 'integration' : 'integrations'} found
        </p>
      </div>
      {visible.map((group) => (
        <section
          className="dir-group"
          id={group.id}
          key={group.id}
          aria-labelledby={group.id + '-heading'}
        >
          {group.heading}
          <div className="directory-list">
            {group.entries.map((entry) => (
              <Fragment key={entry.slug}>{entry.card}</Fragment>
            ))}
          </div>
        </section>
      ))}
      {!count && (
        <div className="directory-empty">
          <SearchX size={28} aria-hidden="true" />
          <h2>No matching integrations</h2>
          <p>Try a different name or choose another category.</p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              setCategory('')
              clear()
            }}
          >
            Show all integrations
          </button>
        </div>
      )}
    </div>
  )
}
