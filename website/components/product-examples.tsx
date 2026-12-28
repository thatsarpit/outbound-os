import Link from 'next/link'
import {
  ArrowRight,
  ArrowUpRight,
  Code2,
  Database,
  FileText,
  HardDrive,
  MessagesSquare,
  Monitor,
  Scale,
  Server,
} from 'lucide-react'
import { site } from '@/lib/site-content'

export function DemoLink() {
  return (
    <a href={site.demoUrl} className="btn btn--primary btn--lg product-demo">
      Try the live demo <ArrowUpRight size={16} aria-hidden="true" />
    </a>
  )
}

export function LeadExample({ quote = false }: { quote?: boolean }) {
  return (
    <figure className="product-window">
      <figcaption className="product-window__top">
        <FileText size={18} />
        Website enquiry<span>Sample lead</span>
      </figcaption>
      <div className="lead-example">
        <strong>Sam Rivera</strong>
        <p>“Could you send a quote for delivery to Canada?”</p>
        <dl>
          <div>
            <dt>Source</dt>
            <dd>Quote request form</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>sam@example.test</dd>
          </div>
          <div>
            <dt>{quote ? 'WhatsApp permission' : 'Marketing consent'}</dt>
            <dd>{quote ? 'Quote only' : 'Not given'}</dd>
          </div>
        </dl>
      </div>
      <Link className="product-window__link" href="/docs/website-forms#test">
        Test your form without sending <ArrowRight size={16} />
      </Link>
    </figure>
  )
}

export function HostDiagram() {
  return (
    <aside className="product-window" aria-label="Self-hosted installation">
      <div className="product-window__top">
        <Server size={18} /> Your server <span>Docker Compose</span>
      </div>
      <ol className="product-layers">
        <li>
          <Monitor />
          <div>
            <strong>Dashboard and API</strong>
            <p>Run together in the app container</p>
          </div>
        </li>
        <li>
          <Database />
          <div>
            <strong>SQLite database</strong>
            <p>Stores customer and conversation records</p>
          </div>
        </li>
        <li>
          <HardDrive />
          <div>
            <strong>Persistent volume</strong>
            <p>Keeps the database across app updates</p>
          </div>
        </li>
      </ol>
      <Link className="product-window__link" href="/docs/backups-and-upgrades">
        Plan backups and updates <ArrowRight size={16} />
      </Link>
    </aside>
  )
}

export function ProjectLinks() {
  return (
    <nav className="product-window" aria-label="Project resources">
      <div className="product-window__top">
        <Code2 size={18} /> {site.githubRepo}
      </div>
      <a className="product-window__link" href={site.releasesUrl}>
        <FileText /> Release notes <ArrowUpRight />
      </a>
      <a className="product-window__link" href={site.licenseUrl}>
        <Scale /> {site.license} license <ArrowUpRight />
      </a>
      <a className="product-window__link" href={site.discussionsUrl}>
        <MessagesSquare /> GitHub discussions <ArrowUpRight />
      </a>
      <Link className="product-window__link" href="/docs/install">
        <Server /> Installation guide <ArrowRight />
      </Link>
    </nav>
  )
}
