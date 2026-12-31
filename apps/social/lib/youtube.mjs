// YouTube 업로드(YouTube Data API v3). 채널마다 갱신 토큰 1개: YT_REFRESH_TOKEN_<언어>.
// 문서: developers.google.com/youtube/v3/docs/videos/insert , /youtube/v3/guides/using_resumable_upload_protocol
import { envKey } from './meta.mjs';

const API = 'https://www.googleapis.com/youtube/v3';
const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];
export const ytTokenKey = (lang) => `YT_REFRESH_TOKEN_${envKey(lang)}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function readJson(res, label) {
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(`${label}: ${JSON.stringify(json.error_description || json.error || res.status)}`);
  return json;
}

const tokenCall = async (params) => readJson(await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams(params) }), 'Google 토큰');
export const exchangeCode = ({ clientId, clientSecret, code, verifier, redirectUri }) => tokenCall({
  client_id: clientId, client_secret: clientSecret, code, code_verifier: verifier, redirect_uri: redirectUri, grant_type: 'authorization_code',
});
export const accessToken = async ({ clientId, clientSecret, refreshToken }) => (await tokenCall({
  client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token',
})).access_token;

const get = async (path, params, token) => readJson(await fetch(`${API}${path}?${new URLSearchParams(params)}`, { headers: { authorization: `Bearer ${token}` } }), `GET ${path}`);

/** 토큰이 연결된 채널. expectedId 를 주면 다른 채널일 때 실패한다. */
export async function myChannel(token, expectedId) {
  const c = (await get('/channels', { part: 'snippet,contentDetails', mine: 'true' }, token)).items?.[0];
  if (!c) throw new Error('이 토큰에 연결된 YouTube 채널이 없음');
  if (expectedId && c.id !== expectedId) throw new Error(`다른 채널 토큰: ${c.snippet.title}(${c.id}) — 기대한 채널 ${expectedId}`);
  return { id: c.id, handle: c.snippet.customUrl, title: c.snippet.title, uploads: c.contentDetails.relatedPlaylists.uploads };
}

/** 최근 업로드 중 제목이 같은 영상(중복 업로드 차단). 업로드가 없는 새 채널은 목록이 404 다. */
async function findRecent(channel, title, token) {
  let items = [];
  try { items = (await get('/playlistItems', { part: 'snippet', playlistId: channel.uploads, maxResults: '50' }, token)).items || []; }
  catch (e) { if (!/playlistNotFound/.test(e.message)) throw e; }
  return items.find((i) => i.snippet.title === title)?.snippet.resourceId.videoId || null;
}

/** 영상 1건 업로드. expectedChannelId 와 다른 채널 토큰이면 올리지 않는다. */
export async function uploadYouTube({ token, expectedChannelId, video, title, description, tags = [], lang, privacy = 'private', synthetic = false, retryWaitMs = 15000 }) {
  const channel = await myChannel(token, expectedChannelId);
  const result = (id, extra) => ({ id, url: `https://www.youtube.com/watch?v=${id}`, ...extra });
  const already = await findRecent(channel, title, token);
  if (already) return result(already, { recovered: true });
  const init = await fetch(UPLOAD, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(video.length) },
    body: JSON.stringify({
      snippet: { title, description, tags, categoryId: '26', defaultLanguage: lang, defaultAudioLanguage: lang },
      status: { privacyStatus: privacy, selfDeclaredMadeForKids: false, containsSyntheticMedia: synthetic },
    }),
  });
  if (!init.ok) await readJson(init, '업로드 시작');
  const location = init.headers.get('location');
  if (!location) throw new Error('업로드 주소를 받지 못함');
  try {
    const v = await readJson(await fetch(location, { method: 'PUT', headers: { 'content-type': 'video/mp4' }, body: video }), '영상 업로드');
    // 심사 전 API 프로젝트는 public 으로 요청해도 private 로 바뀔 수 있어 실제 값을 돌려준다
    return result(v.id, { privacy: v.status?.privacyStatus });
  } catch (e) {
    // 응답만 끊기고 실제로는 올라갔을 수 있다
    await sleep(retryWaitMs);
    const hit = await findRecent(channel, title, token).catch(() => null);
    if (!hit) throw e;
    return result(hit, { recovered: true });
  }
}
