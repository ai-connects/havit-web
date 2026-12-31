// 정본(지금 Vercel 이 쓰는 파일)에서 정적 호스팅용 규칙을 만든다. 규칙을 여기서 새로 적지 않는다.
//   - apps/web/vercel.json            → 리다이렉트(엣지 함수 데이터) · 캐시 헤더(S3 메타데이터)
//   - apps/web/middleware.js          → 엣지 함수의 이식 코드(test-edge.mjs 가 원본과 대조)
//   - apps/blog/next.config.js        → redirects() 를 실제로 불러 분류(정규식 · 병합 slug · 옛 호스트)
//   - apps/blog/lib/merged-redirects.json
//   - apps/blog/vercel.json           → /blog 보안 헤더(응답 헤더 정책) · 캐시 헤더
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const readJson = (p) => JSON.parse(read(p))

/** path-to-regexp(Vercel·Next 공통 문법) → JS 정규식 소스 + 매개변수 이름 목록. */
export function toRegex(source) {
  let out = '^'
  const names = []
  for (let i = 0; i < source.length; ) {
    const c = source[i]
    if (c === ':') {
      let j = i + 1
      while (j < source.length && /\w/.test(source[j])) j++
      names.push(source.slice(i + 1, j))
      let pat = null
      if (source[j] === '(') {
        let depth = 0, k = j
        for (; k < source.length; k++) {
          if (source[k] === '\\') { k++; continue }
          if (source[k] === '(') depth++
          if (source[k] === ')' && --depth === 0) break
        }
        pat = source.slice(j + 1, k)
        j = k + 1
      }
      const mod = source[j] === '+' || source[j] === '*' ? source[j++] : ''
      const p = pat ?? '[^/]+?'
      if (mod === '+') out += `(${p}(?:/${p})*)`
      else if (mod === '*') out += `((?:${p}(?:/${p})*)?)`
      else out += `(${p})`
      i = j
    } else if (c === '(') {
      throw new Error(`이름 없는 그룹은 지원하지 않는다: ${source}`)
    } else {
      out += /[.*+?^${}|[\]\\]/.test(c) ? `\\${c}` : c
      i++
    }
  }
  return { re: out + '$', names }
}

function toDest(dest, names) {
  return dest.replace(/:(\w+)[+*]?/g, (_, n) => {
    const k = names.indexOf(n)
    if (k < 0) throw new Error(`목적지 매개변수 ${n} 이 출발지에 없다`)
    return `$${k + 1}`
  })
}

export async function loadNextRedirects() {
  const require = createRequire(import.meta.url)
  const cfg = require(join(ROOT, 'apps/blog/next.config.js'))
  return { rules: await cfg.redirects(), basePath: cfg.basePath }
}

/** 엣지 함수에 박을 데이터와 KeyValueStore 항목. */
export async function buildEdge() {
  const web = readJson('apps/web/vercel.json')
  const merged = readJson('apps/blog/lib/merged-redirects.json')
  const localized = readJson('apps/blog/lib/localized-slugs.json')
  const localizedKvs = Object.entries(localized).flatMap(([from, byLang]) =>
    Object.entries(byLang).map(([lang, to]) => ({ Key: `l:${lang}/${from}`, Value: encodeURIComponent(to) })))
  const mw = read('apps/web/middleware.js')
  const loc = read('apps/web/plugins/locales.js')

  // vercel.json redirects: 매개변수 없는 것은 정확 일치 표, 나머지는 정규식.
  const exact = {}
  const patterns = []
  for (const r of web.redirects) {
    if (!r.permanent) throw new Error(`permanent:false 규칙은 아직 없다 — 상태코드 처리를 추가할 것: ${r.source}`)
    if (!/[:(]/.test(r.source)) exact[r.source] = r.destination
    else {
      const { re, names } = toRegex(r.source)
      patterns.push([re, toDest(r.destination, names)])
    }
  }

  // next.config.js redirects() 를 실제로 불러 분류한다.
  const { rules, basePath } = await loadNextRedirects()
  const junk = []
  let mergedSeen = 0, legacySeen = 0, rootSeen = 0, localizedSeen = 0
  const localizedMap = new Map(localizedKvs.map((e) => [e.Key.slice(2), e.Value]))
  const mergedMap = new Map(merged.map((r) => [r.from, r.to]))
  for (const r of rules) {
    if (r.basePath === false) {
      legacySeen++ // legacyMerged · legacyHost → 함수의 legacy() (test-edge.mjs 가 대조)
      continue
    }
    // 언어별 주소 실험(/<lang>/<옛 slug> → /<lang>/<새 slug>) → KVS `l:<lang>/<옛 slug>`
    const loc = /^\/([a-z-]+\/[a-z0-9-]+)$/.exec(r.source)
    if (loc && localizedMap.has(loc[1]) && r.destination === `/${loc[1].split('/')[0]}/${localizedMap.get(loc[1])}`) { localizedSeen++; continue }
    const lit = /^\/:lang\/([a-z0-9-]+)$/.exec(r.source)
    if (lit && r.destination === `/:lang/${mergedMap.get(lit[1])}`) { mergedSeen++; continue }
    if (r.source === '/' && r.destination === '/ko') { rootSeen++; continue } // /blog 는 미들웨어가 먼저 302
    const { re, names } = toRegex(basePath + r.source)
    junk.push([re, toDest(basePath + r.destination, names)])
  }
  if (mergedSeen !== merged.length || rootSeen !== 1 || legacySeen !== merged.length + 2 || localizedSeen !== localizedKvs.length) {
    throw new Error(`next.config.js redirects() 구성이 바뀌었다(merged ${mergedSeen}/${merged.length}, legacy ${legacySeen}, root ${rootSeen}, localized ${localizedSeen}/${localizedKvs.length}) — buildEdge 분류를 맞출 것`)
  }

  const list = (re) => (re.exec(mw)?.[1] ?? '').match(/'([^']+)'/g).map((s) => s.slice(1, -1))
  const obj = (re) => Object.fromEntries([...(re.exec(mw)?.[1] ?? '').matchAll(/'?([\w-]+)'?:\s*'([^']+)'/g)].map((m) => [m[1], m[2]]))
  const locales = [...loc.matchAll(/^\s{2}'?([a-z]{2}(?:-[a-z]{2})?)'?: \{ htmlLang/gm)].map((m) => m[1])
  const affLocales = (/AFFILIATE_LOCALES = \[([^\]]+)\]/.exec(loc)?.[1] ?? '').match(/'([a-z-]+)'/g).map((s) => s.slice(1, -1))

  const data = {
    kvsId: '__KVS_ID__',
    legacyHost: 'blog.aihavit.com',
    apexHost: 'aihavit.com',
    text: { 301: 'Moved Permanently', 302: 'Found', 308: 'Permanent Redirect' },
    exact,
    patterns,
    junk,
    def: /DEFAULT_LOCALE = '([^']+)'/.exec(loc)[1],
    locales,
    affLocales,
    alias: obj(/const ALIAS = \{([^}]+)\}/),
    blogAlias: obj(/const BLOG_ALIAS = \{([^}]+)\}/),
    blogLangs: list(/BLOG_LOCALES = new Set\(\[([^\]]+)\]\)/),
    blogOnly: list(/BLOG_ONLY_LANGS = new Set\(\[([^\]]+)\]\)/),
    // 확장자 없는 진짜 파일 — 함수가 `<경로>/index.html`(블로그는 `.html`)을 붙이지 않는다.
    extensionless: ['/blog/api/health', '/.well-known/apple-app-site-association'],
  }
  if (locales.length !== 34 || data.blogLangs.length !== 10) throw new Error('로케일 목록을 못 읽었다')
  const kvs = [...merged.map((r) => ({ Key: `m:${r.from}`, Value: r.to })), ...localizedKvs]
  return { data, kvs, counts: { exact: Object.keys(exact).length, patterns: patterns.length, junk: junk.length, kvs: kvs.length } }
}

// 데스크톱 앱 설치 파일·버전 정보. 빌드(dist)에 없고 desktop-release.mjs 가 직접 올린다 —
// 홈 배포의 삭제·무효화 대상에서 뺀다. 빼지 않으면 홈을 배포할 때마다 설치 파일이 지워진다.
export const DESKTOP_PREFIX = 'downloads/desktop/'
export const isManagedOutsideDist = (key) => key.startsWith(DESKTOP_PREFIX)
/** dist 에 없는 파일을 S3 에서 지우는 aws 명령 인자. */
export const deleteSyncArgs = (dist, dest) =>
  ['s3', 'sync', dist, dest, '--delete', '--exclude', `${DESKTOP_PREFIX}*`, '--size-only', '--no-progress', '--only-show-errors']

// ── S3 업로드 메타데이터(Content-Type · Cache-Control). 위에서부터 처음 맞는 규칙 하나. ──
// glob 은 aws s3 sync --include 문법(* 는 / 도 넘는다). local-edge.mjs 도 같은 표를 쓴다.
// HTML 등: 브라우저는 지금처럼 매번 확인(max-age=0), 엣지는 하루 보관하고 배포 때 무효화한다.
export const HTML_CC = 'public, max-age=0, s-maxage=86400, must-revalidate'
export function uploadRules() {
  const web = readJson('apps/web/vercel.json')
  const blog = readJson('apps/blog/vercel.json')
  const rules = []
  const glob = (src) => src.replace(/^\//, '').replace(/:path\*$/, '*').replace(/\(\.\*\)$/, '*')
  for (const h of blog.headers) {
    const cc = h.headers.find((x) => x.key === 'Cache-Control')
    if (cc) rules.push({ glob: 'blog/' + glob(h.source), cacheControl: cc.value })
  }
  // 옛 브라우저용 WebP 가 avif 규칙에 같이 걸려 image/avif 로 나가던 것을 막는다(11/9 발견) — webp 를 먼저.
  rules.push({ glob: 'blog/_img/*.webp', contentType: 'image/webp', cacheControl: 'public, max-age=2678400' })
  rules.push({ glob: 'blog/_img/*', contentType: 'image/avif', cacheControl: 'public, max-age=2678400' })
  for (const h of web.headers) {
    const cc = h.headers.find((x) => x.key === 'Cache-Control')
    if (!cc || h.headers.length !== 1) throw new Error(`vercel.json 헤더 ${h.source} — Cache-Control 말고는 응답 헤더 정책(infra)에 옮길 것`)
    const value = cc.value === 'public, max-age=0, must-revalidate' ? HTML_CC : cc.value
    rules.push({ glob: glob(h.source), cacheControl: value, ...(h.source === '/sitemap.xml' ? { contentType: 'application/xml' } : {}) })
  }
  rules.push(
    // 앱 링크 확인 파일(W2AC /open). Apple·Google 은 application/json · 200 · 리디렉트 없음만 받는다.
    // apple-app-site-association 은 확장자가 없어 이 규칙이 없으면 S3 가 binary/octet-stream 으로 둔다.
    { glob: '.well-known/apple-app-site-association', contentType: 'application/json', cacheControl: HTML_CC },
    { glob: '.well-known/*.json', contentType: 'application/json', cacheControl: HTML_CC },
    { glob: '*.html', contentType: 'text/html; charset=utf-8', cacheControl: HTML_CC },
    { glob: '*.xml', contentType: 'application/xml; charset=utf-8', cacheControl: HTML_CC },
    { glob: 'blog/api/health', contentType: 'application/json', cacheControl: HTML_CC },
    { glob: '*.json', contentType: 'application/json', cacheControl: HTML_CC },
    // 블로그의 진짜 텍스트 파일(llms·robots·IndexNow 키)은 text/plain, 나머지 blog/*.txt 는 Next RSC 페이로드 —
    // next/link 는 content-type 이 text/x-component 가 아니면 소프트 이동을 포기한다.
    { glob: 'blog/llms.txt', contentType: 'text/plain; charset=utf-8', cacheControl: HTML_CC },
    { glob: 'blog/robots.txt', contentType: 'text/plain; charset=utf-8', cacheControl: HTML_CC },
    { glob: 'blog/81b971200b7d6aa96b465a75821c1b02.txt', contentType: 'text/plain; charset=utf-8', cacheControl: HTML_CC },
    { glob: 'blog/*.txt', contentType: 'text/x-component', cacheControl: HTML_CC },
    { glob: '*.txt', contentType: 'text/plain; charset=utf-8', cacheControl: HTML_CC },
    { glob: '*', cacheControl: HTML_CC },
  )
  return rules
}

export function globToRegex(g) {
  return new RegExp('^' + g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$')
}

/** 응답 헤더 정책(infra/cloudfront.yml 과 같아야 한다 — test-edge.mjs 가 대조). */
export function responseHeaderPolicies() {
  const blog = readJson('apps/blog/vercel.json')
  const sec = Object.fromEntries(blog.headers.find((h) => h.source === '/(.*)').headers.map((x) => [x.key, x.value]))
  const hsts = { 'Strict-Transport-Security': 'max-age=63072000' } // Vercel 이 플랫폼에서 붙이던 값
  return { web: hsts, blog: { ...hsts, ...sec } }
}

/** 캐시 동작(경로 → 헤더 정책, 함수 여부). infra/cloudfront.yml 의 CacheBehaviors 와 같은 순서. */
export const BEHAVIORS = [
  { path: '/assets/*', policy: 'web', fn: false },
  { path: '/blog/_next/static/*', policy: 'blog', fn: false },
  { path: '/blog/_img/*', policy: 'blog', fn: false },
  { path: '/blog/*', policy: 'blog', fn: true },
  { path: '*', policy: 'web', fn: true },
]
export const ERROR_PAGE = '/blog/404.html'
