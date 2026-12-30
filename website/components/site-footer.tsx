import Link from 'next/link'
import { footerNav, legalNav, site } from '@/lib/site-content'
import { Wordmark } from './wordmark'
import { MotionToggle } from './motion-toggle'

/**
 * Site footer — the sitemap and the trust signals.
 *
 * B2B buyers come here looking for what the marketing pages skip: who the
 * company is, how to reach a person, and what the policies are.
 */
export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="page footer__inner">
        <div className="footer__top">
          <div>
            <Link
              href="/"
              className="header__brand"
              aria-label={`${site.name} home`}
            >
              <Wordmark />
            </Link>
            <p className="footer__brand-line">{site.description}</p>
          </div>

          <div className="footer__cols">
            {footerNav.map((col) => (
              <div className="footer__col" key={col.heading}>
                <h2>{col.heading}</h2>
                <ul>
                  {col.links.map((l) => (
                    <li key={l.href + l.label}>
                      {l.href.startsWith('http') ? (
                        <a href={l.href}>{l.label}</a>
                      ) : (
                        <Link href={l.href}>{l.label}</Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <ul className="footer__directories" aria-label="Directory listings">
          <li>
            <a href="https://twelve.tools/">
              <img src="https://twelve.tools/badge0-white.svg" alt="Featured on Twelve Tools" width={200} height={54} loading="lazy" />
            </a>
          </li>
          <li><a href="https://launchtory.com/projects/outboundos-space" target="_blank" rel="noopener">Launchtory</a></li>
          <li><a href="https://yo.directory">Featured on Yo.directory</a></li>
          <li><a href="https://www.showmysites.com/">ShowMySites</a></li>
        </ul>

        <div className="footer__bottom">
          <span>
            &copy; {new Date().getFullYear()} {site.name}
          </span>
          <div className="footer__legal">
            {legalNav.map((l) => (
              <Link key={l.href} href={l.href}>
                {l.label}
              </Link>
            ))}
            <a href={`mailto:${site.email}`}>{site.email}</a>
            <MotionToggle />
          </div>
        </div>
      </div>
    </footer>
  )
}
