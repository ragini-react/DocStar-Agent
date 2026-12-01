// Find candidate platforms: viaSocket AI searches the web (search results only, no browsing), then every
// candidate's homepage is fetched by us; only sites that answer are recorded. Nothing is trusted on the AI's word.
import { fetchPage } from './fetchPage.js'
import { arr, obj, oneOf, str } from './schema.js'
import { normalizeUrl } from '../platforms/service.js'
import { BRAND, SITE_URL } from './brand.js'

const CATEGORIES = ['saas_directory', 'ai_tools', 'dev_tools', 'api_docs', 'docs_software', 'startup', 'product_listing', 'reviews', 'company_directory', 'business_profile']

// Rotated one per run, so successive runs widen the search instead of repeating it. Only places where a SaaS / AI /
// MCP / developer product gets a public page with a link: no extension stores, package registries, plugin hubs,
// GitHub pull-request lists or regional startup databases (they made up most rejections in Nov 2026).
const SEARCHES = [
  ['free SaaS directories that accept new software product submissions with a link to the website', 'saas_directory'],
  ['AI tool directories with a free "submit your tool" page (like There\'s An AI For That, Futurepedia)', 'ai_tools'],
  ['developer tool directories that accept free submissions and link to the product (like StackShare, LibHunt, DevHunt)', 'dev_tools'],
  ['API directories and API marketplaces where a company can list its API platform for free', 'api_docs'],
  ['documentation software and API documentation tool directories with free vendor listings', 'docs_software'],
  ['MCP server directories, registries and marketplaces that accept submissions through a web form', 'dev_tools'],
  ['software alternatives and comparison sites where anyone can add a product for free (like AlternativeTo, SaaSHub)', 'product_listing'],
  ['product launch sites similar to Product Hunt that are free (BetaList alternatives, Microlaunch, Fazier, launch boards)', 'startup'],
  ['SaaS review sites with a free vendor profile for software companies (like G2, Capterra, GetApp, SourceForge)', 'reviews'],
  ['AI agent tool directories and agent marketplaces that list developer tools for free', 'ai_tools'],
  ['LLM and generative AI developer tool directories with a free submission form', 'ai_tools'],
  ['developer platforms where a company can publish a public product page or blog post linking its website (like DEV, Hashnode)', 'dev_tools'],
  ['B2B SaaS marketplaces with free listings for software companies', 'saas_directory'],
  ['indie hacker and maker communities with a free product page', 'startup'],
  ['"submit your tool" pages of newsletters and blogs about developer tools and AI products', 'product_listing'],
  ['Model Context Protocol server lists with a public page per server that links to the vendor', 'dev_tools'],
  ['no-code, low-code and automation tool directories that accept developer platform listings', 'product_listing'],
  ['technical writing and docs-as-code tool directories and resource lists with a submit form', 'docs_software']
]
export const QUERIES = SEARCHES.map(([q]) => q)
const QUERY_CATEGORY = SEARCHES.map(([, c]) => c)

// Kinds of site that never give DocStar a listing page with a link: the agent cannot use them (pull requests,
// package uploads) or they are for a different kind of product (browser/editor extensions, regional startup databases).
const IRRELEVANT = [
  [/(^|\.)(github\.com|gitlab\.com|bitbucket\.org)$/i, 'a code repository (pull-request list)'],
  [/(^|\.)(pypi\.org|npmjs\.com|packagist\.org|rubygems\.org|crates\.io|nuget\.org|pkg\.go\.dev|brew\.sh|central\.sonatype\.com|melpa\.org|packagecontrol\.io)$/i, 'a package registry'],
  [/(^|\.)(chromewebstore\.google\.com|addons\.mozilla\.org|addons\.opera\.com|microsoftedge\.microsoft\.com|marketplace\.visualstudio\.com|open-vsx\.org|plugins\.jetbrains\.com|vimawesome\.com|dotfyle\.com|marketplace\.eclipse\.org|plugins\.jenkins\.io)$/i, 'an extension or plugin store'],
  [/(^|\.)(stackoverflow\.com|reddit\.com|news\.ycombinator\.com|quora\.com)$/i, 'a forum'],
  [/(^|\.)(startupindia\.gov\.in|magnitt\.com|startbase\.com|startupticker\.ch|startupxplore\.com|wamda\.com|tech\.eu|kr-asia\.com|e27\.co|crunchbase\.com)$/i, 'a regional startup database or news site']
]
const IRRELEVANT_NAME = /\b(add-?ons?|extensions?|plugin (hub|portal|directory|marketplace)|package (registry|index)|awesome[ -])\b/i

/** Pure: why a candidate is not worth recording, or null when it may fit. */
export function irrelevantReason({ name = '', homepage = '' } = {}) {
  let host = ''
  try { host = new URL(/^https?:\/\//i.test(homepage) ? homepage : `https://${homepage}`).hostname.replace(/^www\./i, '') } catch { return 'no valid URL' }
  for (const [re, why] of IRRELEVANT) if (re.test(host)) return why
  if (IRRELEVANT_NAME.test(name)) return 'an extension, plugin or package list'
  return null
}

const SEARCH_UNAVAILABLE = /no remaining credits|couldn.?t (complete|perform|run) the (web )?search|unable to (search|access the web)|search (service|tool) is (unavailable|not available)/i
// Public, community-maintained lists of places to post a product (read as plain files).
export const LIST_SOURCES = ['https://raw.githubusercontent.com/mmccaff/PlacesToPostYourStartup/master/README.md',
  'https://raw.githubusercontent.com/mezod/awesome-indie/master/README.md']

/** Pure: "* Name - https://…" and "[Name](https://…)" entries of a markdown list, without subreddits. */
export function listEntries(md) {
  const out = []
  for (const line of String(md).split('\n')) {
    const m = line.match(/^\s*[*-]\s+(.+?)\s+[-–—:]\s+(https?:\/\/\S+)/) || line.match(/^\s*[*-]\s+\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/)
    if (!m) continue
    const url = m[2].replace(/[).,;]+$/, '')
    if (/reddit\.com|^\/r\//i.test(url + m[1])) continue
    out.push({ name: m[1].replace(/[*_`[\]]/g, '').trim().slice(0, 80), url })
  }
  return out
}


/** Pure fallback: entries of a markdown list → { name, homepage, submit_url }. */
export function parseCandidates(text, category) {
  const out = []
  for (const block of String(text).split(/\n(?=\s*(?:[-*]|\d+[.)])\s)/)) {
    const urls = block.match(/https?:\/\/[^\s)>\]*"'`]+/g) || []
    if (!urls.length) continue
    const head = block.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').split('\n')[0]
    const name = (head.match(/\*\*([^*]+)\*\*/)?.[1] || head.split(/\s[—–-]\s|\s\(|:/)[0]).replace(/[*_`]/g, '').trim()
    const submit = block.match(/submi[^\n]*?(https?:\/\/[^\s)>\]*"'`]+)/i)?.[1] || ''
    if (name) out.push({ name: name.slice(0, 80), homepage: urls[0].replace(/[.,;]+$/, ''), submit_url: submit.replace(/[.,;]+$/, ''), category, why: block.split('\n').slice(1).join(' ').replace(/\*\*[^*]+\*\*:?/g, '').trim().slice(0, 200) })
  }
  return out
}

const schema = {
  name: 'candidates',
  strict: true,
  schema: obj({
    items: arr(obj({
      name: str('site name'),
      homepage: str('homepage URL exactly as found'),
      submit_url: str('submission page URL if the result shows one, else ""'),
      category: oneOf(CATEGORIES, 'best fit'),
      why: str('one sentence: why it fits an API documentation / developer tool product')
    }), 'up to 12 real sites from the search results')
  })
}

export function createDiscovery({ db, ai, platforms, activity }) {
  // A search that adds nothing new moves straight on to the next one (up to three per run), so a run never ends empty
  // just because one search is exhausted.
  async function run(opts = {}) {
    let last
    for (let i = 0; i < 3; i++) { last = await runOnce(opts); if (last.added.length) return last }
    return last
  }
  return { run }

  async function runOnce({ batch = 12 } = {}) {
      const runs = Number(db.prepare(`SELECT COUNT(*) n FROM activity_logs WHERE event = 'discovery_run'`).get().n)
      const query = QUERIES[runs % QUERIES.length]
      const known = db.prepare('SELECT domain FROM platforms').all().map(r => r.domain)
      // Sites that did not answer an earlier discovery fetch: never offered again, or the same dead
      // entries are re-picked every run and discovery stalls without ever reaching its next source.
      for (const r of db.prepare(`SELECT message FROM activity_logs WHERE event = 'discovery_unreachable'`).all()) {
        const d = r.message.match(/\(([^)\s]+)\)/)?.[1]
        if (d && !known.includes(d)) known.push(d)
      }
      const exclude = `Exclude: GitHub awesome lists, package registries, browser/IDE extension and plugin stores, regional startup databases, news sites, link farms, PBNs, "submit to 1000 directories" services, sites that only sell paid listings, forums or subreddits where posting a link would be spam, and these already-known domains: ${known.slice(0, 300).join(', ') || 'none'}.`
      // 1. Web search, in plain text (the path where viaSocket's search runs), structured in a second call.
      let source = 'web search'
      const found = await ai.text({
        threadId: `discover-${Date.now().toString(36)}`,
        prompt: `You find legitimate places to list ${BRAND} (${SITE_URL}), an API documentation platform for developers and AI agents.
Use web search results only; do not open the browser or visit pages. Return only sites that appear in your search results, with their real URLs.
${exclude}`,
        message: `Search: ${query}. Return up to ${batch} sites as a list: name, homepage URL, submission page URL if shown, one line on why it fits.`
      }).catch(error => {
        activity.warn('discovery_search_failed', `Web search failed (${error.status || error.message}); using fallback sources`)
        return ''
      })
      let answer = { items: [] }
      const searchWorked = found && !SEARCH_UNAVAILABLE.test(found)
      for (let i = 0; searchWorked && i < 2 && !answer.items.length; i++) {
        answer = await ai.json({
          threadId: `discover-parse-${Date.now().toString(36)}-${i}`,
          schema,
          prompt: 'Convert the list into the schema. Copy names and URLs exactly; do not add sites that are not in the list. Do not browse or search.',
          message: found
        }).catch(() => ({ items: [] }))
      }
      // The structuring call sometimes answers with an empty list: read the names and URLs from the text instead.
      if (searchWorked && !answer.items.length) answer = { items: parseCandidates(found, QUERY_CATEGORY[runs % QUERIES.length]) }

      // 2. Search unavailable (e.g. out of credits): public lists of places to post a product, read by us.
      if (!answer.items.length) {
        source = 'public lists'
        const lines = []
        for (const url of LIST_SOURCES) {
          try {
            const res = await fetchPage(url, { timeoutMs: 20_000 })
            if (res.status === 200) lines.push(...listEntries(res.html))
          } catch {}
        }
        const fresh = lines.filter(l => { try { return !known.includes(normalizeUrl(l.url).domain) } catch { return false } })
        if (fresh.length) {
          answer = await ai.json({
            threadId: `discover-lists-${Date.now().toString(36)}`,
            schema,
            prompt: `Pick the entries best suited to listing ${BRAND} (${SITE_URL}), an API documentation platform for developers and AI agents. Use only entries from the list, URLs copied exactly. ${exclude} Do not browse or search.`,
            message: `Choose up to ${batch}, best first, preferring "${query}":\n${fresh.slice(0, 250).map(l => `- ${l.name}: ${l.url}`).join('\n')}`
          }).catch(() => ({ items: [] }))
        }
      }

      // Entries already on record or dead do not count.
      answer.items = answer.items.filter(c => { try { return !known.includes(normalizeUrl(c.homepage).domain) } catch { return false } })

      const added = []
      let alreadyKnown = 0 // URLs recorded by an earlier crawl: never crawled or processed again
      if (answer.items.length) {
        activity.info('discovery_run', `Discovery (${source}): "${query}" → ${answer.items.length} candidates`)
        await record(answer.items)
      }

      // 3. Nothing added yet: candidates from the model's own knowledge. Every one is fetched before it counts.
      if (!added.length) {
        source = 'model knowledge (verified by fetch)'
        const own = await ai.json({
          threadId: `discover-known-${Date.now().toString(36)}`,
          schema,
          prompt: `From your own knowledge, name real, long-running sites matching the request where ${BRAND} (${SITE_URL}), an API documentation platform, can be listed for free. Give real homepage URLs only. ${exclude} Do not browse or search.`,
          message: `${query}. Up to ${batch} sites.`
        }).catch(() => ({ items: [] }))
        activity.info('discovery_run', `Discovery (${source}): "${query}" → ${own.items.length} candidates`)
        await record(own.items)
      }
      if (alreadyKnown) activity.info('discovery_skipped_known', `Discovery skipped ${alreadyKnown} URL(s) already recorded by an earlier crawl`)
      return { query, source, candidates: answer.items.length, added, alreadyKnown }

    async function record(items) {
      for (const c of items.slice(0, batch)) {
        let norm
        try { norm = normalizeUrl(c.homepage) } catch { continue }
        const why = irrelevantReason(c)
        if (why) { activity.info('discovery_irrelevant', `${c.name} (${norm.domain}) skipped: ${why}`); continue }
        if (known.includes(norm.domain)) { alreadyKnown++; continue }
        let page
        try { page = await fetchPage(norm.url, { timeoutMs: 15_000 }) } catch (e) {
          activity.info('discovery_unreachable', `${c.name} (${norm.domain}) did not answer; not added`)
          continue
        }
        // 403/429/503 are usually bot protection: the site exists; qualification reads it in Chrome.
        if (page.status >= 400 && ![401, 403, 429, 503].includes(page.status)) {
          activity.info('discovery_unreachable', `${c.name} (${norm.domain}) answered ${page.status}; not added`)
          continue
        }
        // The final URL after redirects is the one recorded; the source says which search found it.
        const finalUrl = page.url || norm.url
        let finalNorm
        try { finalNorm = normalizeUrl(finalUrl) } catch { finalNorm = norm }
        if (known.includes(finalNorm.domain)) { alreadyKnown++; continue }
        const r = platforms.create({ name: c.name, url: finalNorm.url, category: c.category, source: `discovery:${query}`.slice(0, 200), notes: c.why })
        if (r.created) {
          if (c.submit_url) platforms.update(r.platform.id, { submission_url: c.submit_url })
          added.push(r.platform.id)
          known.push(norm.domain, finalNorm.domain)
        }
      }
    }
    }
}
