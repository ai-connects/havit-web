import './scenes.js'
import './motion.js'
import './panels.js'
import './images.js'
import './reviews.js'
import './desktop-download.js'
import { addImpactParams } from './impact-params.js'
const prefersReducedMotion = window.matchMedia(
  '(prefers-reduced-motion: reduce)'
).matches

// Scroll-triggered fade/slide-in reveal.
// Stagger delay resets per parent container (e.g. per card row) instead of
// using a page-wide index — a global index could assign a lower-on-the-page
// element a shorter delay than a higher one in the same intersection batch,
// making it visibly appear first when scrolling fast.
// 히어로는 첫 화면이라 불러오자마자 위에서부터 차례로 등장시킨다.
document.querySelectorAll('.hero__content > *').forEach((el, i) => {
  el.classList.add('reveal', 'is-visible')
  el.style.setProperty('--rd', `${60 + i * 80}ms`)
})
document.querySelectorAll('.hero__visual').forEach((el) => { el.classList.add('reveal', 'is-visible'); el.style.setProperty('--rd', '180ms') })
// 묶음(섹션 제목 등) 안의 줄도 하나씩
document.querySelectorAll('.section-heading.reveal').forEach((el) => {
  el.classList.add('reveal--kids')
  ;[...el.children].forEach((c, i) => c.style.setProperty('--ci', i))
})
const revealEls = document.querySelectorAll('.reveal:not(.is-visible)')
if (prefersReducedMotion) {
  revealEls.forEach((el) => el.classList.add('is-visible'))
} else {
  // 같은 순간 화면에 들어온 요소들은 위→아래, 왼→오른쪽 순서로 0.1초씩 이어서 등장.
  const io = new IntersectionObserver(
    (entries) => {
      const ins = entries.filter((e) => e.isIntersecting)
      ins.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left)
      ins.forEach((entry, i) => {
        entry.target.style.setProperty('--rd', `${Math.min(i, 6) * 100}ms`)
        entry.target.classList.add('is-visible')
        io.unobserve(entry.target)
      })
    },
    { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
  )
  revealEls.forEach((el) => io.observe(el))
}

// FAQ accordion — only one panel open at a time, animated via CSS grid-rows
const faqItems = document.querySelectorAll('.faq__item')
faqItems.forEach((item) => {
  const trigger = item.querySelector('.faq__trigger')
  const panel = item.querySelector('.faq__panel')
  trigger.addEventListener('click', () => {
    const isOpen = trigger.getAttribute('aria-expanded') === 'true'
    faqItems.forEach((other) => {
      other.querySelector('.faq__trigger').setAttribute('aria-expanded', 'false')
      other.querySelector('.faq__panel').classList.remove('is-open')
    })
    if (!isOpen) {
      trigger.setAttribute('aria-expanded', 'true')
      panel.classList.add('is-open')
    }
  })
})

// Blog listing — category filter and pagination are cosmetic only for
// now (every row is the same dummy post), so clicking just toggles which
// pill looks active. Once real posts/pages exist, filter .post-list__item
// by data-category and swap the rendered page instead.
const blogCategoryButtons = document.querySelectorAll('.blog-categories__item')
blogCategoryButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    blogCategoryButtons.forEach((b) => b.classList.remove('is-active'))
    btn.classList.add('is-active')
  })
})

const paginationButtons = document.querySelectorAll('.pagination__page')
paginationButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    paginationButtons.forEach((b) => b.classList.remove('is-active'))
    btn.classList.add('is-active')
  })
})

// Nav gains a shadow once the page scrolls under it
const nav = document.querySelector('.nav')
// Both the "scrolled" shadow below and the active-link underline further
// down get their first value set synchronously, right after this fresh
// page's own paint. Without this guard, that first classList change is a
// real change (no class → class) so the transition each already has for
// scroll-driven updates plays too — a shadow/underline that visibly
// animates in a beat after the page is already sitting there reads as an
// unrelated flicker. Suppressed for this one synchronous pass only;
// removed again next frame so genuine scroll-driven changes still animate.
nav.classList.add('nav--no-transition')

const onScroll = () => {
  nav.classList.toggle('is-scrolled', window.scrollY > 8)
}
onScroll()
window.addEventListener('scroll', onScroll, { passive: true })

// Nav: give a persistent underline (separate from the hover-only one
// every link already has via CSS) to whichever link matches where you
// currently are. This is a scrollspy — "current location" changes as you
// scroll, so the home link (whichever whole-page link points at this same
// page, e.g. HAVIT on "/", Affiliate on "/affiliate/") only stays active
// down to the top of the page; its underline goes away as soon as you
// scroll into the first tracked section below it.
//
// #features/#blog/#faq are tracked on whichever page actually has that
// section (right now, only the main page has #features/#blog, while both
// it and /affiliate/ have #faq) — a tracked link whose target doesn't
// exist on the current page is dropped instead of defaulting to "top of
// page", which would otherwise collide with the home stop.
const navLinksEls = document.querySelectorAll('.nav__links a')
const homeLink = Array.from(navLinksEls).find(
  (link) =>
    (link.hash === '' || link.hash === '#') &&
    link.pathname === location.pathname
)
const scrollTrackedLinks = Array.from(navLinksEls).filter((link) =>
  ['#features', '#blog', '#faq'].includes(link.hash)
)
const navStops = [homeLink, ...scrollTrackedLinks]
  .filter(Boolean)
  .map((link) => {
    const isHome = link === homeLink
    const target = isHome ? null : document.getElementById(link.hash.slice(1))
    if (!isHome && !target) return null
    return { link, top: target ? target.offsetTop : 0 }
  })
  .filter(Boolean)
  .sort((a, b) => a.top - b.top)

if (navStops.length > 0) {
  const updateActiveNavLink = () => {
    const threshold = window.scrollY + 100
    // Starts at null (nothing active) instead of defaulting to navStops[0] —
    // a page whose only tracked stop is e.g. #faq (no home link pointing at
    // itself, no #features/#blog id on the page) would otherwise have that
    // single stop "active" from the very top of the page, before you've
    // scrolled anywhere near it.
    let current = null
    navStops.forEach((stop) => {
      if (stop.top <= threshold) current = stop
    })
    navStops.forEach((stop) =>
      stop.link.classList.toggle('is-active', stop === current)
    )
  }
  updateActiveNavLink()
  window.addEventListener('scroll', updateActiveNavLink, { passive: true })
}

requestAnimationFrame(() => nav.classList.remove('nav--no-transition'))

// --- Blog section (#blog) — real article data goes here later ---
// The 3 cards currently in index.html are dummy placeholders. Once there's
// a real source for articles (CMS, API, RSS feed, etc.), fetch/import the
// data into an array shaped like ARTICLES below and call
// renderArticles(realArticles) to replace the static markup — no other
// changes to index.html or style.css are needed, since renderArticles()
// reproduces the exact same .article-card structure the CSS already
// styles.
//
// NOT called automatically yet — there is no real data source to call it
// with. Wire it up once one exists, for example:
//   const articles = await fetch('/api/articles').then((r) => r.json())
//   renderArticles(articles)

// eslint-disable-next-line no-unused-vars
const ARTICLES_PLACEHOLDER_SHAPE = [
  { url: 'https://example.com/article-1', thumbnail: '/src/assets/images/article-1.webp', title: 'Discovery articles here' },
  { url: 'https://example.com/article-2', thumbnail: '/src/assets/images/article-2.webp', title: 'Discovery articles here' },
  { url: 'https://example.com/article-3', thumbnail: '/src/assets/images/article-3.webp', title: 'Discovery articles here' },
]

// eslint-disable-next-line no-unused-vars
function renderArticles(articles) {
  const track = document.querySelector('.articles__track')
  if (!track) return

  // Deliberately no `.reveal` class here: the scroll-reveal IntersectionObserver
  // set up above only observes elements present at page load, so a dynamically
  // injected `.reveal` element would never get its `.is-visible` class added and
  // would stay invisible. Re-wire that observer to these new nodes if the
  // fade-in-on-scroll effect should also apply to real articles later.
  track.innerHTML = articles
    .map((article, i) => `
      <figure class="article-card${i === 1 ? ' article-card--center' : ''}" data-article-id="${article.id ?? i}">
        <a class="article-card__media" href="${article.url}">
          <img src="${article.thumbnail}" alt="${article.title}" />
        </a>
        <figcaption class="text-title-small">${article.title}</figcaption>
      </figure>
    `)
    .join('')
}

// Language switcher — <details> has no built-in dismiss, so it would stay open
// while you scroll or click elsewhere on the page.
const langSwitch = document.querySelector('.lang-switch')
if (langSwitch) {
  document.addEventListener('click', (e) => {
    if (!langSwitch.contains(e.target)) langSwitch.removeAttribute('open')
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') langSwitch.removeAttribute('open')
  })
}

// 임상 사례 카드 가로 스크롤 — 좌우 버튼 + 끝에 닿으면 버튼/가장자리 흐림을 끈다.
// RTL 에서는 scrollLeft 가 0 에서 음수로 가므로 절댓값으로 위치를 재고, 방향은 뒤집는다.
const casesWrap = document.querySelector('.cases-wrap')
if (casesWrap) {
  const track = casesWrap.querySelector('.cases')
  const rtl = getComputedStyle(track).direction === 'rtl'
  const step = () => {
    const card = track.querySelector('.case-card')
    return card ? (card.getBoundingClientRect().width + 16) * 2 : 500
  }
  const update = () => {
    const max = track.scrollWidth - track.clientWidth
    const x = Math.abs(track.scrollLeft)
    casesWrap.classList.toggle('at-start', x <= 4)
    casesWrap.classList.toggle('at-end', x >= max - 4)
  }
  casesWrap.querySelectorAll('.cases__nav').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dir = Number(btn.dataset.dir) * (rtl ? -1 : 1)
      track.scrollBy({ left: dir * step(), behavior: prefersReducedMotion ? 'auto' : 'smooth' })
    })
  })
  track.addEventListener('scroll', update, { passive: true })
  window.addEventListener('resize', update)
  update()
}

// 다운로드 경로 → app.aihavit.com. OneLink 를 어떻게 만들지(매체·캠페인 판정, PC 는 QR)는 app.aihavit.com
// (app-link 레포) 한 곳에서 정하고, 여기서는 그 페이지가 판정에 쓸 값만 실어 보낸다. app.aihavit.com 은 자기 주소의
// 쿼리만 볼 수 있어서, 이 페이지에 붙어 온 광고 파라미터를 넘기지 않으면 광고 → 홈페이지 → 설치가 끊긴다.
// - c=homepage: 홈페이지를 거쳤다는 표시. utm_campaign 이 있으면 붙이지 않는다 — app.aihavit.com 은 넘겨받은 c 를
//   utm_campaign 보다 먼저 써서, 붙이면 광고 캠페인 이름이 사라진다.
// - af_adset=버튼 위치: 모바일만. PC 에서 붙이면 app.aihavit.com 이 QR 에 desktop_qr 을 남기지 않아
//   PC → QR 설치를 모바일 설치와 구분할 수 없다.
// - irclickid·im_ref(impact 제휴 링크, impact-params.js)도 넘긴다. app.aihavit.com 이 pid=impactradius_int + clickid 로 바꿔 수수료 귀속을 지킨다
//   (서버 affiliate_external_touch_usecase 가 읽는 키).
// - keyword(Google Ads {keyword})와 twclid·sccid 는 예전 Smart Script 가 자동으로 실어 보내던 값이라 그대로 넘긴다.
//   keyword 는 app.aihavit.com 이 af_keywords 로 옮긴다.
// 스토어 배지는 모바일에서 기기와 같은 스토어일 때만 바꾼다. app.aihavit.com 은 누른 배지가 아니라 기기 OS 로 스토어를
// 고르므로, 기기와 다른 배지(Android 의 App Store 배지)와 PC 배지는 직링크로 둬서 누른 스토어가 열리게 한다.
// iPadOS 는 UA 가 Mac 으로 나오므로 터치 포인트로 가른다.
{
  const APP_LINK = 'https://app.aihavit.com/'
  // app.aihavit.com 의 매체 판정 규칙이 읽는 키만 넘긴다.
  const FORWARD_KEYS = [
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'keyword',
    'gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid', 'twclid', 'sccid', 'irclickid', 'oppref',
    // ChatGPT 광고 추적 매개변수({campaign_id}/{ad_group_id}/{ad_id})로 붙는 AppsFlyer ID 칸. app.aihavit.com 이
    // utm_* 외의 키는 그대로 OneLink 에 싣기 때문에 여기서만 통과시키면 리포트에 캠페인·광고그룹·광고 ID 가 남는다.
    'af_c_id', 'af_adset_id', 'af_ad_id',
  ]
  const landing = new URLSearchParams(location.search)
  // 버튼마다 다른 건 af_adset 뿐이라 나머지는 한 번만 만든다.
  const base = new URLSearchParams()
  FORWARD_KEYS.forEach((k) => { if (landing.has(k)) base.set(k, landing.get(k)) })
  addImpactParams(landing, base)
  if (!base.has('utm_campaign')) base.set('c', 'homepage')
  // hl=지금 보고 있는 페이지 언어. app.aihavit.com 은 기기 언어로 QR·이동 안내 문구를 고르는데, /ja/ 를 영어 기기로
  // 보던 사람은 일본어 페이지에서 눌렀는데 영어 안내를 받는다. hl 을 기기 언어보다 먼저 쓰고 OneLink 로는 넘기지 않는다.
  if (document.documentElement.lang) base.set('hl', document.documentElement.lang)
  const ua = navigator.userAgent
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const deviceStore = isIOS ? 'app_store' : /Android/i.test(ua) ? 'google_play' : null
  const toAppLink = (a) => {
    const q = new URLSearchParams(base)
    if (deviceStore) q.set('af_adset', a.dataset.placement || 'unknown')
    a.setAttribute('href', `${APP_LINK}?${q}`)
  }
  document.querySelectorAll('a[data-cta="start-free"]').forEach((a) => {
    toAppLink(a)
    if (deviceStore) a.dataset.destination = deviceStore
  })
  if (deviceStore) document.querySelectorAll(`a[data-store="${deviceStore}"]`).forEach(toAppLink)
}

// 모바일 하단 고정 CTA — 첫 화면부터 끝까지 항상 띄운다(대표 지시 2026-11-11, 예전엔 히어로를 지나야 나타나고 최종 CTA 근처에서 숨었다).
// CSS 가 640px 이하에서만 보이게 하므로 데스크톱은 그대로다. 항상 떠 있어서 푸터 아래 여백은 style.css 의 .footer 가 확보한다.
const stickyCta = document.querySelector('.sticky-cta')
if (stickyCta) stickyCta.classList.add('is-visible')

// ChatGPT 광고 유입 전환 신호(OpenAI 픽셀). 캠페인 랜딩이 홈페이지라, 랜딩 방문과 다운로드 버튼 클릭을 보낸다.
// 유입 판정 = 이번 탭에서 oppref(OpenAI 클릭 ID) 또는 utm_source=chatgpt/openai 로 들어온 적이 있음.
// sessionStorage 에 남겨서 랜딩 이후 페이지 안에서 이동하거나 스크롤한 뒤 눌러도 잡는다. 다른 유입에는 이벤트를 보내지 않는다.
// 앱 설치·가입·결제는 AppsFlyer 연동이 서버로 보내고, 스토어 이동 직전 이벤트는 app.aihavit.com 이 보낸다.
{
  const params = new URLSearchParams(location.search)
  const src = (params.get('utm_source') || '').toLowerCase()
  const KEY = 'hv_from_chatgpt'
  let fromChatGPT = params.has('oppref') || src === 'chatgpt' || src === 'openai'
  try {
    if (fromChatGPT) sessionStorage.setItem(KEY, '1')
    else fromChatGPT = sessionStorage.getItem(KEY) === '1'
  } catch (e) { /* 저장소 차단 환경은 이번 페이지 판정만 쓴다 */ }
  if (fromChatGPT && typeof window.oaiq === 'function') {
    window.oaiq('measure', 'page_viewed', {
      type: 'contents',
      contents: [{ id: location.pathname, name: document.title, content_type: 'page' }],
    })
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[data-cta="start-free"], a[data-store]')
      if (!a) return
      window.oaiq('measure', 'custom', { type: 'custom' }, { custom_event_name: 'start_free_click' })
    })
  }
}
