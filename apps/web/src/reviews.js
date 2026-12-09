/**
 * 홈 「User Stories」 스토어 리뷰 줄 — 물 흐르듯 계속 흐르기 (2026-12-09 대표 확정).
 *
 * - 초당 90px 로 왼쪽(RTL 은 오른쪽)으로 흐른다. 카드 목록을 한 번 더 이어 붙여 끝없이 이어진다.
 * - 멈춤: 마우스를 올리면 서서히 멈춤, 끌어서 넘기는 동안, 「더 보기·원문 보기」로 펼친 카드가
 *   있는 동안, 섹션이 화면 밖이거나 탭이 숨었을 때, ⏸ 버튼(접근성 기준상 필수)으로 끈 동안.
 * - 기기에서 「동작 줄이기」를 켠 방문자는 흐르지 않고 손으로 넘기는 일반 가로 목록.
 * 카드 HTML 은 빌드 때 plugins/store-reviews.js 가 찍는다.
 */
const SPEED = 90 // px/s
const EASE = 4 // 속도가 목표값으로 따라붙는 빠르기(1/s)

function init(root) {
  const viewport = root.querySelector('.reviews__viewport')
  const track = root.querySelector('.reviews__track')
  const pauseBtn = root.querySelector('[data-reviews-pause]')
  if (!viewport || !track) return
  const L = root.dataset

  // Android 면 「리뷰 모두 보기」를 Google Play 로.
  const all = root.querySelector('[data-reviews-all]')
  if (all && /Android/i.test(navigator.userAgent) && L.playUrl) all.href = L.playUrl

  // 펼치기 버튼 — 흐름과 상관없이 동작(동작 줄이기 모드 포함).
  let openCount = 0
  track.addEventListener('click', (e) => {
    const more = e.target.closest('[data-review-more]')
    const orig = e.target.closest('[data-review-orig]')
    if (!more && !orig) return
    const card = e.target.closest('.review-card')
    if (more) {
      const open = card.classList.toggle('is-open')
      more.textContent = open ? L.labelLess : L.labelMore
      more.setAttribute('aria-expanded', String(open))
      openCount += open ? 1 : -1
    } else {
      const box = card.querySelector('.review-card__orig')
      box.hidden = !box.hidden
      orig.textContent = box.hidden ? L.labelOrig : L.labelHide
      orig.setAttribute('aria-expanded', String(!box.hidden))
      openCount += box.hidden ? -1 : 1
    }
    measure()
  })

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (reduce.matches) {
    root.classList.add('is-static')
    if (pauseBtn) pauseBtn.hidden = true
    return
  }

  // 끝없이 이어지게 카드를 한 벌 더 붙인다(보조기기·탭 이동에서는 숨김).
  for (const c of [...track.children]) {
    const copy = c.cloneNode(true)
    copy.setAttribute('aria-hidden', 'true')
    copy.setAttribute('inert', '')
    track.appendChild(copy)
  }

  const rtl = getComputedStyle(root).direction === 'rtl'
  let half = 0
  let offset = 0
  let speed = 0
  let paused = false
  let hover = false
  let focusIn = false
  let visible = true
  let drag = null
  let last = 0

  function measure() { half = track.scrollWidth / 2 }
  function wrap() { if (half > 0) offset = ((offset % half) + half) % half }
  function apply() { track.style.transform = `translate3d(${rtl ? offset : -offset}px,0,0)` }

  function frame(t) {
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0
    last = t
    const stop = paused || hover || focusIn || drag || openCount > 0 || !visible
    speed += ((stop ? 0 : SPEED) - speed) * Math.min(1, dt * EASE)
    if (!drag && speed > 0.05) { offset += speed * dt; wrap(); apply() }
    requestAnimationFrame(frame)
  }

  viewport.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hover = true })
  viewport.addEventListener('pointerleave', () => { hover = false })
  viewport.addEventListener('focusin', () => { focusIn = true })
  viewport.addEventListener('focusout', () => { focusIn = false })

  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, a')) return
    drag = { x: e.clientX, o: offset }
    viewport.setPointerCapture(e.pointerId)
    viewport.classList.add('is-dragging')
  })
  viewport.addEventListener('pointermove', (e) => {
    if (!drag) return
    const dx = e.clientX - drag.x
    offset = drag.o + (rtl ? dx : -dx)
    wrap(); apply()
  })
  const end = () => { drag = null; viewport.classList.remove('is-dragging') }
  viewport.addEventListener('pointerup', end)
  viewport.addEventListener('pointercancel', end)

  if (pauseBtn) {
    pauseBtn.addEventListener('click', () => {
      paused = !paused
      pauseBtn.setAttribute('aria-pressed', String(paused))
      pauseBtn.setAttribute('aria-label', paused ? L.labelPlay : L.labelPause)
      root.classList.toggle('is-paused', paused)
    })
  }

  if ('IntersectionObserver' in window) {
    new IntersectionObserver((es) => { visible = es[0].isIntersecting }, { rootMargin: '100px' }).observe(viewport)
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) last = 0 })
  window.addEventListener('resize', measure)
  window.addEventListener('load', measure)
  if (document.fonts?.ready) document.fonts.ready.then(measure)

  measure()
  requestAnimationFrame(frame)
}

document.querySelectorAll('[data-reviews]').forEach(init)
