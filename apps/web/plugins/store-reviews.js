/**
 * 홈 「User Stories」의 스토어 실제 리뷰 줄 (2026-12-09 대표 확정).
 *
 * 데이터는 src/data/store-reviews.json — App Store·Google Play 5점 리뷰 원문과
 * 언어별 번역. 빌드할 때 언어 페이지마다 카드 HTML 을 찍어 넣으므로 웹은
 * 스토어 API 를 부르지 않는다. 움직임(물 흐르듯 흐르기)은 src/reviews.js 담당.
 *
 * 순서: 그 언어로 쓴 원문이 먼저(최신순), 나머지는 번역본(최신순).
 * 번역이 없는 언어·리뷰는 영어로 대신하지 않고 빼 버린다(영어 대체 금지).
 * 원문은 회원이 쓴 그대로 둔다 — 오타·표기도 고치지 않는다.
 */
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LOCALE_META } from './locales.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const DATA = JSON.parse(readFileSync(resolve(HERE, '../src/data/store-reviews.json'), 'utf-8'))

const APP_ID = '6755166023'
const PLAY_ID = 'com.aiconnects.havitWellness'

/**
 * 스토어 리뷰 페이지는 나라(스토어)마다 따로다. 주소에 나라가 없으면 미국 스토어로 가서
 * 한국 페이지 방문자가 영어 리뷰를 보게 된다(2026-12-09 대표 지적).
 * 리뷰가 실제로 쌓인 스토어(12/09 평점 수 KR 321·US 171·TW 28·JP 22, 나머지 한 자릿수)만
 * 언어별로 연결하고 나머지 언어는 미국 스토어로 보낸다.
 * 아이폰에서는 App Store 앱이 열리며 본인 계정 나라 스토어가 보인다.
 */
const APPLE_STOREFRONT = { ko: 'kr', ja: 'jp', 'zh-tw': 'tw' }
const PLAY_GL = { ko: 'KR', ja: 'JP', 'zh-tw': 'TW' }
const PLAY_HL = { 'zh-cn': 'zh-CN', 'zh-tw': 'zh-TW', nb: 'no' }

export function appStoreReviewsUrl(locale) {
  return `https://apps.apple.com/${APPLE_STOREFRONT[locale] || 'us'}/app/id${APP_ID}?see-all=reviews`
}

/** Google Play 는 hl(화면 언어)에 맞는 언어 리뷰를 먼저 보여 준다. */
export function playReviewsUrl(locale) {
  const hl = PLAY_HL[locale] || LOCALE_META[locale]?.htmlLang || locale
  const gl = PLAY_GL[locale]
  return `https://play.google.com/store/apps/details?id=${PLAY_ID}&hl=${hl}${gl ? `&gl=${gl}` : ''}&showAllReviews=true`
}

/** 영어 원본 문구. 다른 언어는 src/i18n/<locale>.json 의 같은 키. */
const EN = {
  'reviews-rating': '4.8 on the App Store & Google Play',
  'reviews-see-all': 'See all reviews',
  'reviews-read-more': 'Read more',
  'reviews-show-less': 'Show less',
  'reviews-see-original': 'See original',
  'reviews-hide-original': 'Hide original',
  'reviews-from-ko': 'Translated from Korean',
  'reviews-from-en': 'Translated from English',
  'reviews-pause': 'Pause scrolling reviews',
  'reviews-play': 'Play scrolling reviews',
  'reviews-region': 'Customer reviews',
}

/** 스토어 국가 코드(ISO 3166 alpha-3) → Intl 이 읽는 alpha-2. */
const ISO2 = { KOR: 'KR', USA: 'US', CAN: 'CA', AUS: 'AU', JPN: 'JP', NGA: 'NG', GBR: 'GB' }

/** 본문이 이보다 길면 5줄에서 잘릴 수 있으므로 「더 보기」를 단다. */
const MORE_AT = 160

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** 원문 언어 → 그 원문과 같은 언어인 홈 로케일. */
const SAME_LANG = { ko: 'ko', en: 'en' }

export function reviewsFor(locale) {
  const own = []
  const translated = []
  for (const [id, o] of Object.entries(DATA.originals)) {
    if (SAME_LANG[o.lang] === locale) {
      own.push({ id, o, title: o.title, body: o.body, translated: false })
      continue
    }
    const t = DATA.translations[locale]?.[id]
    if (!t || !t.body) continue
    translated.push({ id, o, title: t.title, body: t.body, translated: true })
  }
  const byDate = (a, b) => (a.o.date < b.o.date ? 1 : a.o.date > b.o.date ? -1 : Number(a.id) - Number(b.id))
  return [...own.sort(byDate), ...translated.sort(byDate)]
}

function card(r, locale, t, fmt) {
  const { o } = r
  const lang = LOCALE_META[locale]?.htmlLang || locale
  const country = (() => {
    try { return fmt.region.of(ISO2[o.country] || o.country) } catch { return o.country }
  })()
  const [y, m] = o.date.split('-').map(Number)
  const when = fmt.month.format(new Date(Date.UTC(y, m - 1, 15)))
  const more = r.body.length > MORE_AT
    ? `<button type="button" class="review-card__more" data-review-more aria-expanded="false">${esc(t('reviews-read-more'))}</button>`
    : ''
  const tr = r.translated
    ? `<p class="review-card__tr"><span class="review-card__pill">${esc(t(`reviews-from-${o.lang}`))}</span>`
      + `<button type="button" class="review-card__orig-btn" data-review-orig aria-expanded="false">${esc(t('reviews-see-original'))}</button></p>`
      + `<div class="review-card__orig" lang="${o.lang}" dir="ltr" hidden>`
      + `${o.title ? `<p class="review-card__orig-title">${esc(o.title)}</p>` : ''}<p>${esc(o.body)}</p></div>`
    : ''
  return `<article class="review-card" lang="${r.translated ? lang : o.lang}">`
    + '<p class="review-card__stars" aria-hidden="true">★★★★★</p>'
    + `${r.title ? `<p class="review-card__title">${esc(r.title)}</p>` : ''}`
    + `<p class="review-card__body">${esc(r.body)}</p>${more}`
    + `<p class="review-card__meta">${esc(o.store)} · ${esc(country)} · ${esc(when)}</p>`
    + `${tr}</article>`
}

/**
 * 한 로케일의 리뷰 블록 전체(평점 줄 + 멈춤 버튼 + 카드 줄).
 * dict = 그 로케일 문자열 사전, 영어는 {}.
 */
export function renderStoreReviews(locale, dict = {}) {
  const t = (k) => dict[k] || EN[k]
  const lang = LOCALE_META[locale]?.htmlLang || locale
  const fmt = {
    region: new Intl.DisplayNames([lang], { type: 'region' }),
    month: new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'short', timeZone: 'UTC' }),
  }
  const items = reviewsFor(locale)
  if (!items.length) return ''
  const pauseIcon = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><rect class="reviews__ico-pause" x="2" y="1" width="3.5" height="12" rx="1"/><rect class="reviews__ico-pause" x="8.5" y="1" width="3.5" height="12" rx="1"/><path class="reviews__ico-play" d="M3 1.5v11l9.5-5.5z"/></svg>'
  return '<div class="reviews" data-reviews'
    + ` data-label-more="${esc(t('reviews-read-more'))}" data-label-less="${esc(t('reviews-show-less'))}"`
    + ` data-label-orig="${esc(t('reviews-see-original'))}" data-label-hide="${esc(t('reviews-hide-original'))}"`
    + ` data-label-pause="${esc(t('reviews-pause'))}" data-label-play="${esc(t('reviews-play'))}"`
    + '>'
    + '<div class="reviews__bar">'
    + `<p class="reviews__rating"><span class="reviews__stars" aria-hidden="true">★★★★★</span><span>${esc(t('reviews-rating'))}</span></p>`
    + `<p class="reviews__all"><span>${esc(t('reviews-see-all'))}</span>`
    + `<a href="${appStoreReviewsUrl(locale)}" target="_blank" rel="noopener">App Store <span aria-hidden="true">↗</span></a>`
    + `<a href="${playReviewsUrl(locale)}" target="_blank" rel="noopener">Google Play <span aria-hidden="true">↗</span></a></p>`
    + `<button type="button" class="reviews__pause" data-reviews-pause aria-pressed="false" aria-label="${esc(t('reviews-pause'))}">${pauseIcon}</button>`
    + '</div>'
    + `<div class="reviews__viewport" role="region" aria-label="${esc(t('reviews-region'))}" tabindex="0">`
    + `<div class="reviews__track">${items.map((r) => card(r, locale, t, fmt)).join('')}</div>`
    + '</div></div>'
}

/** index.html 의 자리표시 주석을 그 로케일 블록으로 바꾼다. */
export function injectStoreReviews(html, locale, dict) {
  return html.replace(
    /<!-- i18n:store-reviews -->[\s\S]*?<!-- \/i18n:store-reviews -->/i,
    () => `<!-- i18n:store-reviews -->${renderStoreReviews(locale, dict)}<!-- /i18n:store-reviews -->`,
  )
}
