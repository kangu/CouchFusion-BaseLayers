/**
 * Import the public Casa Paleologu catalog into the local paleologu-com-courses DB.
 * Uses the courses layer normalizers/service/repository. Existing records are never edited.
 * Run from this layer with: bun scripts/import-paleologu-catalog.mjs
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { createCoursesRepository } from '../server/utils/courses-repository.ts'
import { createCoursesService } from '../server/utils/courses-service.ts'

const prefix = 'paleologu-com'
const baseUrl = String(process.env.COUCHDB_URL || 'http://127.0.0.1:5984').replace(/\/$/, '')
const dbHost = new URL(baseUrl).hostname.replace(/^\[|\]$/g, '')
if (!['localhost', '127.0.0.1', '::1'].includes(dbHost)) {
  throw new Error('Refusing to import: COUCHDB_URL must point to local CouchDB.')
}
if (!process.env.COUCHDB_ADMIN_AUTH) throw new Error('COUCHDB_ADMIN_AUTH is required.')

const repo = createCoursesRepository({ baseUrl, prefix, adminAuth: process.env.COUCHDB_ADMIN_AUTH })
const service = createCoursesService(repo)
const sourceRoot = 'https://paleologu.com'
const fetchPage = async (path) => {
  const response = await fetch(new URL(path, sourceRoot), { headers: { 'User-Agent': 'PaleologuLocalCatalogImporter/1.0' } })
  if (!response.ok) throw new Error(`Source fetch failed (${response.status}): ${path}`)
  return response.text()
}
const decode = (value) => value
  .replace(/&nbsp;|&#160;/gi, ' ')
  .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
  .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
const plain = (value) => decode(value.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
const meta = (html, key) => {
  const safe = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = html.match(new RegExp(`<meta\\s+[^>]*(?:name|property)=["']${safe}["'][^>]*content=["']([^"']*)["']`, 'i'))
    ?? html.match(new RegExp(`<meta\\s+[^>]*content=["']([^"']*)["'][^>]*(?:name|property)=["']${safe}["']`, 'i'))
  return match ? plain(match[1]) : ''
}
const slugForName = (name) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
const listAll = async (collection) => {
  const items = []
  let cursor
  do {
    const page = await service.list(collection, { limit: 50, ...(cursor ? { cursor } : {}) })
    items.push(...page.items)
    cursor = page.nextCursor
  } while (cursor)
  return items
}

const [lectorHtml, existingInstructors, existingCourses] = await Promise.all([
  fetchPage('/lectori'), listAll('instructors'), listAll('catalog'),
])
const profileLinks = [...lectorHtml.matchAll(/<a\b[^>]*href=["'](\/lectori\/[^"']+)["'][^>]*>(.*?)<\/a>/gis)]
  .map(([, href, label]) => ({ href, name: plain(label) }))
  .filter((v) => v.name && v.href !== '/lectori')
const uniqueProfiles = [...new Map(profileLinks.map((p) => [p.href, p])).values()]
const categorySources = [
  { path: '/cursuri/intelepciune', category: 'Înțelepciune', audience: 'adults' },
  { path: '/cursuri/intelectuali', category: 'Intelectuali', audience: 'adults' },
  { path: '/cursuri/profesionisti', category: 'Profesioniști', audience: 'adults' },
  { path: '/cursuri/noi', category: 'Cursuri noi', audience: 'adults' },
]
const courseCandidates = new Map()
for (const source of categorySources) {
  const html = await fetchPage(source.path)
  for (const [, href, label] of html.matchAll(/<a\b[^>]*href=["'](\/curs\/[^"']+)["'][^>]*>(.*?)<\/a>/gis)) {
    const title = plain(label)
    if (!title || title.toLocaleLowerCase('ro') === 'mai multe informații despre curs') continue
    const existing = courseCandidates.get(href)
    courseCandidates.set(href, {
      href, title, category: existing?.category ?? source.category,
      audience: /copii|adolescenți/i.test(title) ? 'children' : (existing?.audience ?? source.audience),
    })
  }
}

const profileResults = []
const instructorIds = new Map()
const existingByName = new Map(existingInstructors.map((i) => [i.name.trim().toLocaleLowerCase('ro'), i]))
for (const profile of uniqueProfiles) {
  const match = existingByName.get(profile.name.toLocaleLowerCase('ro'))
  if (match) {
    instructorIds.set(profile.href, match.id)
    profileResults.push({ name: profile.name, id: match.id, sourceUrl: new URL(profile.href, sourceRoot).href, action: 'skipped-existing' })
    continue
  }
  try {
    const html = await fetchPage(profile.href)
    const biography = meta(html, 'description')
    const saved = await service.save('instructors', { name: profile.name, biography, image: '', status: 'published' })
    instructorIds.set(profile.href, saved.id)
    profileResults.push({ name: saved.name, id: saved.id, sourceUrl: new URL(profile.href, sourceRoot).href, action: 'created' })
  } catch (error) {
    profileResults.push({ name: profile.name, sourceUrl: new URL(profile.href, sourceRoot).href, action: 'skipped-source-or-validation-error', error: String(error?.message ?? error) })
  }
}

const courseBySlug = new Map(existingCourses.map((c) => [c.slug, c]))
const courseResults = []
for (const candidate of courseCandidates.values()) {
  const slug = slugForName(candidate.title).replace(/^-|-$/g, '').slice(0, 100)
  if (courseBySlug.has(slug)) {
    const existing = courseBySlug.get(slug)
    courseResults.push({ title: candidate.title, slug, id: existing.id, instructorIds: existing.instructorIds ?? [], sourceUrl: new URL(candidate.href, sourceRoot).href, action: 'skipped-existing' })
    continue
  }
  try {
    const html = await fetchPage(candidate.href)
    const description = meta(html, 'description')
    const matchedInstructorIds = uniqueProfiles
      .filter((p) => candidate.href.toLowerCase().includes(slugForName(p.name)))
      .map((p) => instructorIds.get(p.href)).filter(Boolean)
    const saved = await service.save('catalog', {
      slug, title: candidate.title, summary: description.slice(0, 1000), description,
      image: '', category: candidate.category, audience: candidate.audience, status: 'published',
      instructorIds: [...new Set(matchedInstructorIds)], lessons: [], sourceUrl: new URL(candidate.href, sourceRoot).href,
    })
    courseBySlug.set(saved.slug, saved)
    courseResults.push({ title: saved.title, slug: saved.slug, id: saved.id, instructorIds: saved.instructorIds, sourceUrl: saved.sourceUrl, action: 'created' })
  } catch (error) {
    courseResults.push({ title: candidate.title, slug, sourceUrl: new URL(candidate.href, sourceRoot).href, action: 'skipped-source-or-validation-error', error: String(error?.message ?? error) })
  }
}

const reportPath = resolve(dirname(fileURLToPath(import.meta.url)), '../docs/implementation_results/paleologu-catalog-import-2026-11-14.json')
let previousReport = null
try { previousReport = JSON.parse(await readFile(reportPath, 'utf8')) } catch {}
const preserveImportedStatus = (items, previousItems = []) => {
  const previousBySource = new Map(previousItems.map((item) => [item.sourceUrl, item]))
  return items.map((item) => {
    const old = previousBySource.get(item.sourceUrl)
    return old?.action === 'created' && item.action === 'skipped-existing'
      ? { ...item, action: 'created', lastAction: 'skipped-existing' }
      : item
  })
}
const instructorsReport = preserveImportedStatus(profileResults, previousReport?.instructors)
const coursesReport = preserveImportedStatus(courseResults, previousReport?.courses)
const report = {
  importedAt: new Date().toISOString(), target: `${prefix}-courses`, sourceRoot,
  sourcePages: ['/lectori', ...categorySources.map((v) => v.path)],
  policy: 'Creates only missing instructors and courses. Existing records are left untouched. No offerings, sessions, prices, enrollments, or payment data are imported. Instructor biographies and course descriptions use public metadata summaries; no lesson content is copied.',
  counts: {
    instructorsCreated: instructorsReport.filter((v) => v.action === 'created').length,
    instructorsSkippedThisRun: profileResults.filter((v) => v.action !== 'created').length,
    coursesCreated: coursesReport.filter((v) => v.action === 'created').length,
    coursesSkippedThisRun: courseResults.filter((v) => v.action !== 'created').length,
    instructorsPersisted: (await listAll('instructors')).length,
    coursesPersisted: (await listAll('catalog')).length,
  },
  instructors: instructorsReport,
  courses: coursesReport,
}
await mkdir(dirname(reportPath), { recursive: true })
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`)
console.log(JSON.stringify({ target: report.target, counts: report.counts, reportPath }, null, 2))
