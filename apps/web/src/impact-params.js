// impact.com 제휴 클릭 값 → app.aihavit.com 이 읽는 이름으로 옮긴다.
// impact 의 웹 도착 링크는 클릭 번호를 irclickid 가 아니라 im_ref 로 붙인다(캠페인 56311 추적 템플릿):
//   im_ref={clickid}&irpid={파트너 번호}&af_sub1={파트너 이름}&af_sub2={sharedid}&af_sub3={시각}&af_sub4={국가}&af_ad_type=…
// app.aihavit.com 은 irclickid 가 있어야 pid=impactradius_int 로 판정하고, 서버는 파트너 번호를 af_siteid 에서 읽는다.
// 이름을 맞춰 주지 않으면 PC → 홈페이지 → QR → 설치가 홈페이지 유입으로 잡혀 파트너 수수료가 빠진다.
// 클릭 번호가 없으면 아무것도 하지 않는다 — 광고·일반 방문의 af_* 값은 건드리지 않는다.
export function addImpactParams(landing, out) {
  const clickId = landing.get('irclickid') || landing.get('im_ref')
  if (!clickId) return
  out.set('irclickid', clickId)
  const partnerId = landing.get('af_siteid') || landing.get('irpid')
  if (partnerId) out.set('af_siteid', partnerId)
  ;['af_sub1', 'af_sub2', 'af_sub3', 'af_sub4', 'af_ad_type'].forEach((k) => {
    if (landing.get(k)) out.set(k, landing.get(k))
  })
}
