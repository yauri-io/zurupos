// node --test apps/landing/test
// Keeps the landing pages, sitemap.xml and the Caddyfile in step (D-094):
// a new page must be in the sitemap, served no-cache, and link to the legal pages.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

// Every public page is <dir>/index.html, one level deep at most.
const pages = [
  '/',
  ...readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, 'index.html')))
    .map((d) => `/${d.name}/`),
]
const html = (page) => read(`${page.slice(1)}index.html`)

const sitemap = read('sitemap.xml')
const caddyfile = readFileSync(join(root, '..', '..', 'deploy', 'Caddyfile'), 'utf8')
const noCache = caddyfile
  .match(/@pages path ([^\n]+)/)[1]
  .trim()
  .split(/\s+/)

const localAssets = (doc) =>
  [...doc.matchAll(/<(?:link rel="stylesheet"|script)[^>]* (?:href|src)="(\/[^"]+)"/g)].map((m) => m[1])

test('the legal pages exist', () => {
  assert.ok(pages.includes('/kebijakan-privasi/'))
  assert.ok(pages.includes('/syarat-ketentuan/'))
})

for (const page of pages) {
  test(`${page} is in the sitemap with a matching canonical URL`, () => {
    const url = `https://zurupos.com${page}`
    assert.ok(sitemap.includes(`<loc>${url}</loc>`), `${url} missing from sitemap.xml`)
    assert.ok(html(page).includes(`<link rel="canonical" href="${url}" />`))
  })

  test(`${page} links to the privacy policy and terms in its footer`, () => {
    const footer = html(page).split('<footer')[1] ?? ''
    assert.match(footer, /href="\/kebijakan-privasi\/"/)
    assert.match(footer, /href="\/syarat-ketentuan\/"/)
  })

  test(`${page}, its CSS and JS are served no-cache`, () => {
    const paths = [
      page,
      ...(page === '/' ? ['/index.html'] : [`${page}index.html`]),
      ...localAssets(html(page)),
    ]
    for (const p of paths) assert.ok(noCache.includes(p), `${p} missing from @pages in deploy/Caddyfile`)
  })
}

test('the 404 page is noindex, out of the sitemap, and served by Caddy for missing paths', () => {
  const doc = read('404.html')
  assert.match(doc, /<meta name="robots" content="noindex" \/>/)
  assert.ok(!sitemap.includes('404'))
  assert.match(caddyfile, /handle_errors 404 \{[^}]*rewrite \* \/404\.html\s+file_server\s*\}/)
  for (const p of ['/404.html', ...localAssets(doc)]) assert.ok(noCache.includes(p), `${p} not no-cache`)
})
