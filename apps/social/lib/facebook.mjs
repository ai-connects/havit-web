// Facebook 페이지 릴스 게시(Graph API). 페이지마다 토큰 1개: FB_PAGE_TOKEN_<언어>.
// 문서: developers.facebook.com/docs/video-api/guides/reels-publishing
import { envKey, sameVideoCaption } from './meta.mjs';

const API = `https://graph.facebook.com/${process.env.FB_API_VERSION || 'v23.0'}`;
export const FB_SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'business_management'];
export const fbTokenKey = (lang) => `FB_PAGE_TOKEN_${envKey(lang)}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function readJson(res, label) {
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(`${label}: ${JSON.stringify(json.error?.message || json.error || res.status)}`);
  return json;
}
const auth = (token) => ({ authorization: `Bearer ${token}` });
const get = async (path, params, token) => readJson(await fetch(`${API}${path}?${new URLSearchParams(params)}`, { headers: auth(token) }), `GET ${path}`);
const post = async (path, params, token) => readJson(await fetch(`${API}${path}`, { method: 'POST', headers: auth(token), body: new URLSearchParams(params) }), `POST ${path}`);

/** 단기 사용자 토큰 → 장기 사용자 토큰. 장기 토큰으로 받은 페이지 토큰은 정해진 만료일이 없다. */
export const longLivedUserToken = async ({ appId, appSecret, token }) => (await readJson(await fetch(`${API}/oauth/access_token`, {
  method: 'POST', body: new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: token }),
}), '장기 토큰')).access_token;

export async function grantedScopes(userToken) {
  return ((await get('/me/permissions', {}, userToken)).data || []).filter((p) => p.status === 'granted').map((p) => p.permission);
}
/** 관리하는 페이지 목록. /me/accounts 에서 빠지는 페이지가 있어, 토큰에 허용된 페이지 ID 도 하나씩 조회해 합친다. */
export async function managedPages(userToken, { appId, appSecret }) {
  const fields = 'id,name,access_token';
  const pages = (await get('/me/accounts', { fields, limit: '100' }, userToken)).data || [];
  const { data } = await get('/debug_token', { input_token: userToken }, `${appId}|${appSecret}`);
  const ids = new Set((data?.granular_scopes || []).filter((g) => g.scope.startsWith('pages_')).flatMap((g) => g.target_ids || []));
  for (const p of pages) ids.delete(p.id);
  const extra = await Promise.all([...ids].map((id) => get(`/${id}`, { fields }, userToken).catch(() => null)));
  return [...pages, ...extra.filter((p) => p?.access_token)];
}
export const isExpectedPage = (page, account) => Boolean(account?.page_name) && page.name.toLowerCase().startsWith(account.page_name.toLowerCase());
/** 토큰이 연결된 페이지. 기대한 페이지가 아니면 실패한다. */
export async function myPage(pageToken, account) {
  const page = await get('/me', { fields: 'id,name' }, pageToken);
  if (!isExpectedPage(page, account)) throw new Error(`다른 페이지 토큰: ${page.name} — 기대한 페이지 ${account?.page_name}`);
  return page;
}

const failed = (s = {}) => s.video_status === 'error' || [s.uploading_phase, s.processing_phase, s.publishing_phase].some((p) => p?.status === 'error');

/** 최근 릴스 중 설명이 같은 것(중복 게시 차단). 처리에 실패한 릴스는 빼고, 처리 중인 것은 포함한다. */
async function findRecent(pageId, description, token) {
  const { data = [] } = await get(`/${pageId}/video_reels`, { fields: 'id,description,status', limit: '25' }, token);
  return data.find((r) => sameVideoCaption(r.description, description) && !failed(r.status))?.id || null;
}

/** 릴스 1건을 공개로 게시한다. 토큰이 다른 페이지 것이면 올리지 않는다. 처리가 끝날 때까지 최대 100×waitMs 기다린다. */
export async function publishFacebookReel({ token, account, video, description, synthetic = false, waitMs = 3000, retryWaitMs = 15000 }) {
  const page = await myPage(token, account);
  const result = (id, extra) => ({ id, url: `https://www.facebook.com/reel/${id}`, ...extra });
  const already = await findRecent(page.id, description, token);
  if (already) return result(already, { recovered: true });

  const { video_id: id, upload_url: uploadUrl } = await post(`/${page.id}/video_reels`, { upload_phase: 'start' }, token);
  if (new URL(uploadUrl).hostname !== 'rupload.facebook.com') throw new Error('예상하지 못한 업로드 주소');
  await readJson(await fetch(uploadUrl, { method: 'POST', headers: { authorization: `OAuth ${token}`, offset: '0', file_size: String(video.length) }, body: video }), '영상 업로드');
  try {
    await post(`/${page.id}/video_reels`, { upload_phase: 'finish', video_id: id, video_state: 'PUBLISHED', description, is_ai_generated: String(synthetic) }, token);
  } catch (e) {
    // 응답만 실패하고 실제로는 게시됐을 수 있다
    await sleep(retryWaitMs);
    const hit = await findRecent(page.id, description, token).catch(() => null);
    if (!hit) throw e;
    return result(hit, { recovered: true });
  }
  for (let i = 0; i < 100; i++) {
    const { status = {} } = await get(`/${id}`, { fields: 'status' }, token);
    if (failed(status)) throw new Error(`영상 처리 오류 ${id}: ${JSON.stringify(status)}`);
    if (status.publishing_phase?.status === 'complete') return result(id, { published: true });
    await sleep(waitMs);
  }
  return result(id, { published: false });
}
