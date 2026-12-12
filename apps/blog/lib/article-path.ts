/**
 * 글 주소의 slug — 언어별 주소 실험(2026-12-12 대표 승인).
 *
 * 원래 한 글은 모든 언어에서 같은 영어 slug 를 쓴다(`/blog/ja/<slug>`).
 * localized-slugs.json 에 있는 글만 그 언어 페이지 주소를 바꾼다(영어 주소는 그대로).
 * 실험: A 그룹 = 그 언어 단어 주소, B 그룹 = `all-about-<slug>`, C 그룹 = 그대로(표에 없음).
 * 옛 주소는 next.config.js redirects()(정적 판은 CloudFront KeyValueStore `l:<lang>/<slug>`)가 301 로 넘긴다.
 * 측정: ~/.config/havit/tools/seo_watch/slug_pilot_20261212_plan.json
 *
 * 링크·canonical·hreflang·사이트맵은 routeSlug()(퍼센트 인코딩), 정적 경로 생성은 routeSlugRaw(),
 * 페이지에서 받은 경로 값을 글 slug 로 되돌릴 때는 slugFromRoute().
 */
import LOCALIZED from './localized-slugs.json';

const MAP = LOCALIZED as Record<string, Record<string, string>>;
const REVERSE = new Map<string, string>();
for (const [slug, byLang] of Object.entries(MAP)) {
  for (const [lang, local] of Object.entries(byLang)) REVERSE.set(`${lang}/${local}`, slug);
}

/** 그 언어 페이지의 slug(인코딩 전). 표에 없으면 원래 slug. lang 은 경로 언어(ja·ko·zh-tw …). */
export function routeSlugRaw(slug: string, lang: string): string {
  return MAP[slug]?.[lang] ?? slug;
}

/** URL 에 넣을 slug(한글·일본어는 퍼센트 인코딩, 영어 slug 는 그대로). */
export function routeSlug(slug: string, lang: string): string {
  return encodeURIComponent(routeSlugRaw(slug, lang));
}

/**
 * 경로 값 → 글 slug. 옛 slug 로 들어온 언어별 주소 대상 글은 null(그 주소는 301 로 넘어가므로 페이지를 만들지 않는다).
 */
export function slugFromRoute(param: string, lang: string): string | null {
  let raw = param;
  try {
    raw = decodeURIComponent(param);
  } catch {
    /* 이미 풀린 값 */
  }
  const hit = REVERSE.get(`${lang}/${raw}`);
  if (hit) return hit;
  if (MAP[raw]?.[lang]) return null;
  return raw;
}

/** 옛 주소 → 새 주소 이동 목록(next.config.js · 엣지 KVS 가 같이 쓴다). */
export const LOCALIZED_SLUGS = MAP;
