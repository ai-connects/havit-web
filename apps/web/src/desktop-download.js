// 히어로의 데스크톱 앱 다운로드 버튼. 접속한 컴퓨터(Mac·Windows)용을 큰 버튼으로, 다른 쪽을 작은 링크로 보여준다.
// 어느 컴퓨터인지 모르면 둘 다 큰 버튼으로 보여주고, 설치할 수 없는 휴대폰·태블릿에서는 숨긴다.
// 버전·파일은 latest.json 이 정본이고 플랫폼마다 따로 적힌다 — 새 버전을 올려도 홈을 다시 배포하지 않는다
// (apps/static-site/scripts/desktop-release.mjs). 정보를 못 읽거나 이 컴퓨터용 파일이 없으면 숨긴다.
const BASE = '/downloads/desktop/'
const PLATFORMS = ['mac', 'windows']

const ua = navigator.userAgent
// iPadOS 는 Mac 으로 보이므로 터치 지점 수로 가른다(main.js 와 같은 기준).
const isMobile = /iPhone|iPad|iPod|Android/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const platform = /Windows NT/.test(ua) ? 'windows' : /Macintosh/.test(ua) ? 'mac' : null
const mainPlatforms = platform ? [platform] : PLATFORMS

const box = document.querySelector('[data-desktop-download]')
if (box && !isMobile) {
  const linkFor = (name, role) => box.querySelector(`[data-desktop="${name}"][data-desktop-role="${role}"]`)
  mainPlatforms.forEach((name) => { linkFor(name, 'main').hidden = false })
  box.classList.add('is-loading')
  box.hidden = false

  fetch(`${BASE}latest.json`)
    .then((res) => {
      if (!res.ok) throw new Error(`latest.json ${res.status}`)
      return res.json()
    })
    .then((latest) => {
      if (!mainPlatforms.some((name) => latest[name])) throw new Error('이 컴퓨터용 설치 파일 없음')
      PLATFORMS.forEach((name) => {
        const isMain = mainPlatforms.includes(name)
        const link = linkFor(name, isMain ? 'main' : 'alt')
        link.hidden = !latest[name]
        if (!latest[name]) return
        link.href = BASE + latest[name].file
        if (isMain) link.querySelector('[data-desktop-version]').textContent = latest[name].version
      })
      box.classList.remove('is-loading')
    })
    .catch(() => { box.hidden = true })
}
