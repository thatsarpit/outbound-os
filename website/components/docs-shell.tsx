import Link from 'next/link'
import { Children, isValidElement, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, List, ArrowUp } from 'lucide-react'
import { Breadcrumbs } from './content'
import { JsonLd } from './json-ld'
import { buildMetadata } from '@/lib/metadata'
import { docBySlug, docs, docSections } from '@/lib/docs'
import { contentUpdated, site } from '@/lib/site-content'
import { articleLd, graph } from '@/lib/structured-data'

/** Metadata for a docs page, from the registry, so title and description
    can never drift between the page, the index and the sitemap. */
export function docMetadata(slug: string) {
  const doc = docBySlug(slug)
  if (!doc) throw new Error(`Unknown doc: ${slug}`)
  return buildMetadata(doc.title, doc.description, `/docs/${slug}`, {
    type: 'article',
  })
}

function DocsNavLinks({ current }: { current?: string }) {
  return (
    <>
      {docSections.map((section) => (
        <div key={section} className="docs-nav__group">
          <p className="docs-nav__label">{section}</p>
          <ul aria-label={section}>
            {docs
              .filter((doc) => doc.section === section)
              .map((doc) => (
                <li key={doc.slug}>
                  <Link
                    href={`/docs/${doc.slug}`}
                    aria-current={doc.slug === current ? 'page' : undefined}
                  >
                    {doc.label}
                  </Link>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </>
  )
}

function DocsNav({ current }: { current?: string }) {
  return (
    <>
      <nav className="docs-nav docs-nav--desktop" aria-label="Documentation">
        <DocsNavLinks current={current} />
      </nav>
      <details className="docs-nav--mobile">
        <summary>
          Browse documentation <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <nav className="docs-nav" aria-label="Documentation">
          <DocsNavLinks current={current} />
        </nav>
      </details>
    </>
  )
}

// Derive the in-page links from the same headings the guide renders.
// Configuration groups nest their headings one level below the article.
function guideSections(children: ReactNode) {
  const sections: { id: string; title: ReactNode }[] = []
  Children.forEach(children, (child) => {
    if (!isValidElement<{ id?: string; children?: ReactNode }>(child)) return
    if (child.type === 'section') sections.push(...guideSections(child.props.children))
    if (child.type === 'h2' && child.props.id) {
      sections.push({ id: child.props.id, title: child.props.children })
    }
  })
  return sections
}

export function DocsShell({ slug, children }: { slug: string; children: ReactNode }) {
  const doc = docBySlug(slug)
  if (!doc) throw new Error(`Unknown doc: ${slug}`)
  const index = docs.indexOf(doc)
  const prev = docs[index - 1]
  const next = docs[index + 1]
  const path = `/docs/${slug}`
  const sections = guideSections(children)
  const guideLinks = (
    <nav className="guide-links" aria-label="On this page">
      {sections.map(({ id, title }) => (
        <a key={id} href={'#' + id}>
          {title}
        </a>
      ))}
    </nav>
  )

  return (
    <section className="section section--lead">
      <div className="page docs-layout docs-layout--guide">
        <DocsNav current={slug} />
        <article>
          <Breadcrumbs
            trail={[
              { name: 'Docs', path: '/docs' },
              { name: doc.label, path },
            ]}
          />
          <h1 className="docs-title" id="guide-title">
            {doc.title}
          </h1>
          <p className="doc-meta">
            <span>
              Updated{' '}
              {new Date(`${contentUpdated}T00:00:00Z`).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
              })}
            </span>
            <a className="link" href={site.releasesUrl}>
              Published releases
            </a>
            <a href={`${site.githubUrl}/blob/main/website/app/docs/${slug}/page.tsx`}>
              Edit on GitHub
            </a>
          </p>
          <details className="guide-menu">
            <summary>
              <List size={16} /> On this page <ChevronDown size={16} />
            </summary>
            {guideLinks}
          </details>
          <div className="prose docs-prose">{children}</div>
          <a href="#guide-title" className="guide-top">
            Back to top <ArrowUp size={15} />
          </a>

          <nav className="docs-pager" aria-label="Previous and next guide">
            {prev ? (
              <Link href={`/docs/${prev.slug}`} className="docs-pager__link">
                <span>
                  <ArrowLeft size={13} aria-hidden="true" /> Previous
                </span>
                {prev.label}
              </Link>
            ) : (
              <span />
            )}
            {next && (
              <Link href={`/docs/${next.slug}`} className="docs-pager__link docs-pager__link--next">
                <span>
                  Next <ArrowRight size={13} aria-hidden="true" />
                </span>
                {next.label}
              </Link>
            )}
          </nav>
        </article>
        <aside className="guide-outline">
          <p className="docs-nav__label">On this page</p>
          {guideLinks}
        </aside>
      </div>
      <JsonLd
        data={graph(
          articleLd({
            title: doc.title,
            description: doc.description,
            path,
            dateModified: contentUpdated,
          }),
        )}
      />
    </section>
  )
}

export { DocsNav }
