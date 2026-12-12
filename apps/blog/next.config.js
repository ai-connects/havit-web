// SEO dedup: 301 near-duplicate articles merged into a canonical keeper.
// Slug-level map (lib/merged-redirects.json); applied across all langs via :lang.
const mergedRedirects = require('./lib/merged-redirects.json');
// 언어별 주소 실험(2026-12-12): 그 언어 페이지만 옛 slug → 새 slug(lib/article-path.ts).
const localizedSlugs = require('./lib/localized-slugs.json');

// lib/site.ts 와 같은 값이어야 한다. 여기는 CJS 라 TS 상수를 못 읽어 중복해 둔다.
const BASE_PATH = '/blog';
const SITE = `https://www.aihavit.com${BASE_PATH}`;

// 빌드 ID 를 코드 내용에서 만든다(2026-11-19). 기본값은 빌드마다 무작위라 모든 페이지 HTML·RSC 파일에 박혀,
// 글 하나만 바뀐 배포도 1만여 파일이 전부 '바뀐 것'이 됐다 → CloudFront 를 바뀐 파일만 무효화할 수 없었다
// (apps/static-site/scripts/invalidation.mjs). 글 데이터(data/)·정적 파일(public/)은 빼고 코드·설정만 해시한다 —
// 코드가 같으면 클라이언트 청크도 같으므로 같은 ID 가 맞다. git 이 없으면 기본(무작위)으로 둔다.
function codeBuildId() {
  try {
    const { execSync } = require('node:child_process');
    const crypto = require('node:crypto');
    const fs = require('node:fs');
    const path = require('node:path');
    const files = execSync('git ls-files -z', { cwd: __dirname, encoding: 'utf8' })
      .split('\0').filter((f) => f && !f.startsWith('data/') && !f.startsWith('public/')).sort();
    const h = crypto.createHash('sha256');
    for (const f of files) {
      const full = path.join(__dirname, f);
      if (!fs.existsSync(full)) continue;
      h.update(f).update('\0').update(fs.readFileSync(full)).update('\0');
    }
    for (const k of Object.keys(process.env).filter((k) => k.startsWith('NEXT_PUBLIC_') || k === 'STATIC_EXPORT').sort()) h.update(`${k}=${process.env[k]}\0`);
    return 'c' + h.digest('hex').slice(0, 20);
  } catch {
    return null;
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  generateBuildId: async () => codeBuildId(),
  // 블로그를 www.aihavit.com/blog 아래로 마운트한다. www 프로젝트가 이 경로를
  // 이 배포로 rewrite(프록시)하므로 사용자에게는 www 한 호스트만 보인다.
  // _next 정적 자산도 함께 /blog 아래로 내려가 www 쪽 경로와 충돌하지 않는다.
  basePath: BASE_PATH,
  async redirects() {
    const merged = mergedRedirects.map((r) => ({
      source: `/:lang/${r.from}`,
      destination: `/:lang/${r.to}`,
      permanent: true,
    }));

    // 구 서브도메인(blog.aihavit.com)에 남아 있는 URL 을 새 정본으로 넘긴다.
    // basePath:false 라 source 가 basePath 없이 원본 경로에 매칭된다.
    //
    // ⚠️ /blog 로 시작하는 경로는 반드시 제외한다. 그건 basePath 아래의 실제
    //    페이지이자 www 프록시가 때리는 바로 그 경로여서, 잡으면 요청이
    //    www → 오리진 → www 로 도는 무한 루프가 된다.
    // basePath 루트(/blog) → 기본 언어. app/page.tsx 의 permanentRedirect 로
    // 처리하던 것을 옮겼다 — 그쪽은 Location 헤더 없는 308 을 내보내
    // 크롤러 입장에서 막다른 길이었다(본문만 37KB 짜리 308).
    const root = [
      { source: '/', destination: '/ko', permanent: true },
    ];

    // 끝에 연도·마침표·사설영역 문자(U+E14D 등, AI 답변의 인용 표식)가 덧붙은 URL
    // (`…-2026` + `2026.` / `20262026` / `.`, `…/glp-1-side-effects2026.`, `…-2026\uE14D…2026.`).
    // 외부 글이 링크 뒤 텍스트를 붙여 긁어 간 것으로, GSC 404 976건 중 476건, noindex 599건 대부분(2026-10-24)이 이 꼴이다.
    // 실제 slug 는 `-2026` 으로 끝나거나 글자로 끝나므로, 그 뒤에 붙은 부분만 떼어 정본으로 보낸다.
    const J = '(?:2026)+\\.?|[^a-z0-9/.-][^/]*';
    const junkSuffix = [
      { source: `/:lang/:slug([a-z0-9-]+-2026):junk(${J}|\\.)`, destination: '/:lang/:slug', permanent: true },
      { source: `/:lang/:slug([a-z0-9-]*[a-z0-9]):junk(${J})`, destination: '/:lang/:slug', permanent: true },
      { source: `/:lang/:dir(category|tools)/:slug([a-z0-9-]*[a-z0-9]):junk(${J})`, destination: '/:lang/:dir/:slug', permanent: true },
    ];

    // 병합된 slug 는 최종 주소로 바로 보낸다 — 아래 일반 규칙(→ www) 뒤에
    // 병합 규칙(→ 정본 slug)이 한 번 더 붙어 2홉이 되던 것을 1홉으로 줄인다.
    // 일반 규칙보다 먼저 와야 하고, `/blog` 로 시작하는 경로는 매칭되지 않는다
    // (`:lang` 은 단일 세그먼트이며 `/blog/<lang>/<slug>` 는 세그먼트가 3개).
    const legacyMerged = mergedRedirects.map((r) => ({
      source: `/:lang((?!blog$)[^/]+)/${r.from}`,
      destination: `${SITE}/:lang/${r.to}`,
      permanent: true,
      basePath: false,
    }));

    const legacyHost = [
      {
        source: '/',
        destination: `${SITE}/ko`,
        permanent: true,
        basePath: false,
      },
      {
        source: '/:path((?!blog$|blog/).*)',
        destination: `${SITE}/:path`,
        permanent: true,
        basePath: false,
      },
    ];

    // 언어별 주소 실험 글은 그 언어 옛 주소 → 새 주소(인코딩). 병합 규칙보다 먼저.
    const localized = Object.entries(localizedSlugs).flatMap(([from, byLang]) =>
      Object.entries(byLang).map(([lang, to]) => ({
        source: `/${lang}/${from}`,
        destination: `/${lang}/${encodeURIComponent(to)}`,
        permanent: true,
      })),
    );

    return [...root, ...junkSuffix, ...localized, ...merged, ...legacyMerged, ...legacyHost];
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'cdn.aihavit.com' },
      // Article hero photos — the HAVIT app's own article library (see
      // lib/article-images.ts). Originals are 0.3–3.9 MB, so they are always
      // rendered through next/image, never linked raw.
      {
        protocol: 'https',
        hostname: 'havit-prod-us-east.s3.us-east-1.amazonaws.com',
        pathname: '/image/**',
      },
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'https', hostname: 'source.unsplash.com' },
    ],
    formats: ['image/avif', 'image/webp'],
    // 289 distinct sources — a long TTL keeps the optimizer from re-fetching
    // multi-MB originals as pages revalidate on the 600s ISR window.
    minimumCacheTTL: 60 * 60 * 24 * 31,
  },
  // PRD §6.1 INV-011: ISR revalidate 600s (10분)
  experimental: {
    // Next 14 App Router default
  },
};

// STATIC_EXPORT=1 (apps/static-site 의 정적 빌드) 일 때만 정적 내보내기 설정으로 바꾼다.
// 이 변수가 없는 Vercel 빌드는 위 객체를 그대로 쓴다.
module.exports =
  process.env.STATIC_EXPORT === '1' ? require('./next.config.static.js')(nextConfig) : nextConfig;
