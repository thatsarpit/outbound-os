import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { MetadataRoute } from 'next'
import { routes } from '@/lib/routes'
import { siteUrl } from '@/lib/site-content'

export const dynamic = 'force-static'

const websiteDir = process.cwd()

function isFullGitHistory(): boolean {
  try {
    return execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
      cwd: websiteDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() === 'false'
  } catch {
    return false
  }
}

function sourceFilesForRoute(routePath: string): string[] {
  if (routePath === '/') return ['app/page.tsx']
  const clean = routePath.replace(/^\/+|\/+$/g, '')
  const directPage = path.join('app', clean, 'page.tsx')
  if (fs.existsSync(path.join(websiteDir, directPage))) return [directPage]
  if (clean.startsWith('integrations/')) return ['app/integrations/[slug]/page.tsx', 'lib/integrations.ts']
  if (clean.startsWith('alternatives/')) return ['app/alternatives/[slug]/page.tsx', 'lib/alternatives.ts']
  if (clean.startsWith('docs/')) return ['app/docs/[slug]/page.tsx', 'lib/docs.ts']
  return []
}

function gitLastModified(files: string[], fullHistory: boolean): string | undefined {
  if (!files.length) return undefined
  try {
    const line = execFileSync('git', ['log', '-1', '--format=%H %cs', '--', ...files], {
      cwd: websiteDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    const [sha, date] = line.split(/\s+/)
    if (!sha || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return undefined
    if (!fullHistory) {
      // In a shallow checkout, a commit without a parent is a grafted boundary; omit synthetic dates.
      execFileSync('git', ['rev-parse', '--verify', `${sha}^`], {
        cwd: websiteDir,
        stdio: ['ignore', 'ignore', 'ignore'],
      })
    }
    return date
  } catch {
    return undefined
  }
}

/**
 * Every indexable page, from the route registry. URLs are canonicalized without
 * trailing slashes on non-root paths, and lastModified uses truthful per-route
 * git provenance (omitted when provenance is unavailable).
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const fullHistory = isFullGitHistory()
  return routes.map((route) => {
    const normalizedPath = route.path === '/' ? '' : route.path.replace(/\/+$/, '')
    const lastModified = route.lastModified ?? gitLastModified(sourceFilesForRoute(route.path), fullHistory)
    return {
      url: `${siteUrl}${normalizedPath}`,
      ...(lastModified ? { lastModified } : {}),
      changeFrequency: route.changeFrequency,
      priority: route.priority,
    }
  })
}
