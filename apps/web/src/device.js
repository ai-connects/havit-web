// 접속한 기기의 스토어. 휴대폰·태블릿이 아니면 null. iPadOS 는 Mac 으로 보이므로 터치 지점 수로 가른다.
const ua = navigator.userAgent
const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const deviceStore = isIOS ? 'app_store' : /Android/i.test(ua) ? 'google_play' : null
