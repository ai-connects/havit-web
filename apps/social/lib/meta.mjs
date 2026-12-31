// Meta 직접 발행: Instagram API(Instagram 로그인) + Threads API.
// 토큰은 .env 의 IG_TOKEN_<언어> / THREADS_TOKEN_<언어> (언어 코드 대문자, '-' → '_': ZH_TW, PT_BR).
// 문서: developers.facebook.com/documentation/instagram-platform/content-publishing , /docs/threads
const IG = `https://graph.instagram.com/${process.env.IG_API_VERSION || 'v23.0'}`;
const TH = 'https://graph.threads.net/v1.0';

export const envKey = (lang) => lang.toUpperCase().replace(/-/g, '_');
export const igToken = (lang) => process.env[`IG_TOKEN_${envKey(lang)}`];
export const threadsToken = (lang) => process.env[`THREADS_TOKEN_${envKey(lang)}`];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(base, method, path, params, token) {
  const body = new URLSearchParams({ ...params, access_token: token });
  const url = method === 'GET' ? `${base}${path}?${body}` : `${base}${path}`;
  const res = await fetch(url, method === 'GET' ? {} : { method, body });
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(`${method} ${path}: ${JSON.stringify(json.error || json)}`);
  return json;
}

// 컨테이너가 FINISHED 가 될 때까지 기다린다(이미지 처리). 문서 권장: 게시 전 상태 확인.
async function waitReady(base, id, token, fields = 'status_code', tries = 20) {
  for (let i = 0; i < tries; i++) {
    const s = await call(base, 'GET', `/${id}`, { fields }, token);
    if (s.status_code === 'FINISHED' || s.status === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status === 'ERROR') throw new Error(`컨테이너 오류 ${id}: ${JSON.stringify(s)}`);
    await sleep(3000);
  }
  throw new Error(`컨테이너 시간 초과 ${id}`);
}

export async function whoami(channel, token) {
  return channel === 'threads'
    ? call(TH, 'GET', '/me', { fields: 'id,username' }, token)
    : call(IG, 'GET', '/me', { fields: 'user_id,username' }, token);
}

// 같은 글이 이미 계정에 올라가 있는지(캡션 앞부분 + 최근 시각). 중복 발행 차단용.
// 2026-10-28~11-02: media_publish 가 「Application request limit reached」(code 4)·「Media ID is not available」(9007) 를 돌려줘도
// 실제로는 게시돼 있었다 → 미발행으로 남아 매시 재시도 → 같은 글이 계정마다 최대 3번(IG 44건 × 3).
const capHead = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 80);
export const sameCaption = (a, b) => capHead(a).length >= 10 && capHead(a) === capHead(b);
/** 영상 설명글 비교: 첫 문장만 같은 다른 주 영상과 헷갈리지 않게 길게 본다. '#' 은 채널이 바꿀 수 있어 뺀다. */
const videoHead = (t) => String(t || '').replace(/[#\s]+/g, ' ').trim().slice(0, 300);
export const sameVideoCaption = (a, b) => videoHead(a).length >= 10 && videoHead(a) === videoHead(b);
// 주간 영상은 며칠 뒤 다시 실행해도 중복되지 않게 넓게 본다
const VIDEO_MATCH = { hours: 24 * 14, limit: '50', same: sameVideoCaption };
async function findRecentIg(uid, token, caption, { hours = 12, limit = '10', same = sameCaption } = {}) {
  const { data = [] } = await call(IG, 'GET', `/${uid}/media`, { fields: 'id,caption,permalink,timestamp', limit }, token);
  return data.find((m) => same(m.caption, caption) && Date.now() - Date.parse(m.timestamp) < hours * 3600e3) || null;
}
async function findRecentThreads(uid, token, text, { hours = 12, limit = '15', same = sameCaption } = {}) {
  const { data = [] } = await call(TH, 'GET', `/${uid}/threads`, { fields: 'id,text,permalink,timestamp', limit }, token);
  return data.find((m) => same(m.text, text) && Date.now() - Date.parse(m.timestamp) < hours * 3600e3) || null;
}

/** Instagram 캐러셀(이미지 2~10장) 또는 단일 이미지. imageUrls 는 공개 JPEG URL. */
export async function publishInstagram({ token, imageUrls, caption, firstComment }) {
  const me = await whoami('instagram', token);
  const uid = me.user_id || me.id;
  // 이전 시도가 오류를 받았지만 실제로는 올라간 경우 — 다시 올리지 않고 그 게시물을 발행 기록으로 쓴다
  const already = await findRecentIg(uid, token, caption);
  if (already) return { id: already.id, url: already.permalink, recovered: true };
  let creation;
  if (imageUrls.length === 1) {
    creation = (await call(IG, 'POST', `/${uid}/media`, { image_url: imageUrls[0], caption }, token)).id;
  } else {
    const children = [];
    for (const u of imageUrls.slice(0, 10)) {
      children.push((await call(IG, 'POST', `/${uid}/media`, { image_url: u, is_carousel_item: 'true' }, token)).id);
    }
    for (const c of children) await waitReady(IG, c, token);
    creation = (await call(IG, 'POST', `/${uid}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption }, token)).id;
  }
  await waitReady(IG, creation, token);
  let pub;
  try { pub = await call(IG, 'POST', `/${uid}/media_publish`, { creation_id: creation }, token); }
  catch (e) {
    // 오류여도 게시됐을 수 있다 — 잠시 뒤 계정에서 확인되면 성공으로 둔다(재시도하면 중복)
    await sleep(15000);
    const hit = await findRecentIg(uid, token, caption, { hours: 1 }).catch(() => null);
    if (!hit) throw e;
    return { id: hit.id, url: hit.permalink, recovered: true };
  }
  // 브랜드 첫 댓글(참여 유도 + 앱 안내). 실패해도 게시물은 이미 올라갔으니 발행 성공으로 둔다.
  if (firstComment) {
    try { await call(IG, 'POST', `/${pub.id}/comments`, { message: firstComment }, token); }
    catch (e) { console.log(`IG 첫 댓글 실패: ${String(e.message).slice(0, 120)}`); }
  }
  const info = await call(IG, 'GET', `/${pub.id}`, { fields: 'permalink' }, token);
  return { id: pub.id, url: info.permalink };
}

/** 게시물 주소. 이미 게시된 뒤라 조회가 실패해도 게시 실패로 보지 않는다(null). */
const permalink = (base, id, token) => call(base, 'GET', `/${id}`, { fields: 'permalink' }, token).then((r) => r.permalink, () => null);

/** 이미 올라가 있는 같은 영상의 주소. 없으면 null. */
export async function findPostedVideo(channel, token, caption) {
  const me = await whoami(channel, token);
  const hit = channel === 'threads' ? await findRecentThreads(me.id, token, caption, VIDEO_MATCH) : await findRecentIg(me.user_id || me.id, token, caption, VIDEO_MATCH);
  return hit?.permalink || null;
}

/** Instagram 릴스 1건. videoUrl 은 Instagram 서버가 내려받을 수 있는 공개 MP4 URL. 영상 처리가 길어 최대 10분 기다린다. */
export async function publishInstagramReel({ token, videoUrl, caption }) {
  const me = await whoami('instagram', token);
  const uid = me.user_id || me.id;
  const already = await findRecentIg(uid, token, caption, VIDEO_MATCH);
  if (already) return { id: already.id, url: already.permalink, recovered: true };
  const creation = (await call(IG, 'POST', `/${uid}/media`, { media_type: 'REELS', video_url: videoUrl, caption, share_to_feed: 'true' }, token)).id;
  await waitReady(IG, creation, token, 'status_code', 200);
  let pub;
  try { pub = await call(IG, 'POST', `/${uid}/media_publish`, { creation_id: creation }, token); }
  catch (e) {
    await sleep(15000);
    const hit = await findRecentIg(uid, token, caption, { ...VIDEO_MATCH, hours: 1 }).catch(() => null);
    if (!hit) throw e;
    return { id: hit.id, url: hit.permalink, recovered: true };
  }
  return { id: pub.id, url: await permalink(IG, pub.id, token) };
}

async function threadsPost(uid, token, params, tries) {
  const c = await call(TH, 'POST', `/${uid}/threads`, params, token);
  await waitReady(TH, c.id, token, 'status', tries);
  return (await call(TH, 'POST', `/${uid}/threads_publish`, { creation_id: c.id }, token)).id;
}

/** 첫 글 1건. 이미 있거나, 오류를 받았지만 실제로는 게시된 글이면 그 글을 recovered 로 돌려준다(다시 올리면 중복). */
async function threadsPostOnce(uid, token, params, { tries, match } = {}) {
  const found = (m) => ({ id: m.id, url: m.permalink, recovered: true });
  const already = await findRecentThreads(uid, token, params.text, match);
  if (already) return found(already);
  try { return { id: await threadsPost(uid, token, params, tries) }; }
  catch (e) {
    await sleep(15000);
    const hit = await findRecentThreads(uid, token, params.text, { ...match, hours: 1 }).catch(() => null);
    if (!hit) throw e;
    return found(hit);
  }
}

export const PROFILE_LINK = { ko: '앱 링크는 프로필에 있어요', ja: 'アプリのリンクはプロフィールから', en: 'App link in bio', 'zh-tw': 'App 連結在個人簡介', zh: 'App 链接在个人简介', es: 'Enlace a la app en la bio', 'pt-br': 'Link do app na bio', id: 'Link aplikasi di bio', de: 'App-Link in der Bio', fr: "Lien de l'app dans la bio" };

/** Threads: posts[0](카드 이미지 첨부 가능) → posts[1..] 를 이어 답글로 → first_reply(링크·면책)를 첫 포스트 답글로. */
export async function publishThreads({ token, posts, imageUrl, linkUrl, firstReply, lang }) {
  const me = await whoami('threads', token);
  const first = await threadsPostOnce(me.id, token, imageUrl
    ? { media_type: 'IMAGE', image_url: imageUrl, text: posts[0] }
    : { media_type: 'TEXT', text: posts[0], ...(linkUrl ? { link_attachment: linkUrl } : {}) });
  if (first.recovered) return first;
  const head = first.id;
  let prev = head;
  for (const p of posts.slice(1)) prev = await threadsPost(me.id, token, { media_type: 'TEXT', text: p, reply_to_id: prev });
  // 본문은 이미 올라갔다 — 첫 댓글이 실패해도 예외를 던지지 않는다(던지면 미발행으로 남아 다음 시각에 본문이 중복 발행됨, 2026-10-25).
  if (firstReply) {
    try { await threadsPost(me.id, token, { media_type: 'TEXT', text: firstReply, reply_to_id: head }); }
    catch (e) {
      // 「Invalid Link Attachment」(id·zh-tw 계정에서 발생) → 링크를 빼고 프로필 링크 안내로 재시도
      const noLink = firstReply.replace(/\s*👉?\s*https?:\/\/\S+/g, '').trim();
      console.log(`Threads 첫 댓글 실패 — 링크 빼고 재시도: ${String(e.message).slice(0, 100)}`);
      try { if (noLink) await threadsPost(me.id, token, { media_type: 'TEXT', text: `${noLink}\n👉 ${PROFILE_LINK[lang] || PROFILE_LINK.en}`, reply_to_id: head }); }
      catch (e2) { console.log(`Threads 첫 댓글 재시도도 실패: ${String(e2.message).slice(0, 100)}`); }
    }
  }
  const info = await call(TH, 'GET', `/${head}`, { fields: 'permalink' }, token);
  return { id: head, url: info.permalink };
}

/** Threads 영상 1건. videoUrl 은 Threads 서버가 내려받을 수 있는 공개 MP4 URL. 영상 처리가 길어 최대 10분 기다린다. */
export async function publishThreadsVideo({ token, videoUrl, text }) {
  const me = await whoami('threads', token);
  const r = await threadsPostOnce(me.id, token, { media_type: 'VIDEO', video_url: videoUrl, text }, { tries: 200, match: VIDEO_MATCH });
  if (r.recovered) return r;
  return { id: r.id, url: await permalink(TH, r.id, token) };
}

// ── 토큰 ────────────────────────────────────────────────────────────────
/** 장기 토큰 갱신(60일). 발급 24시간 뒤부터 가능, 만료 전에 해야 한다. */
export async function refreshToken(channel, token) {
  const url = channel === 'threads'
    ? `${TH.replace('/v1.0', '')}/refresh_access_token?grant_type=th_refresh_token&access_token=${token}`
    : `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${token}`;
  const json = await (await fetch(url)).json();
  if (json.error) throw new Error(JSON.stringify(json.error));
  return json; // { access_token, expires_in }
}

/** Threads OAuth: 인가 코드 → 단기 토큰 → 장기 토큰. */
export async function threadsExchange(code, redirectUri) {
  const short = await (await fetch('https://graph.threads.net/oauth/access_token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: process.env.THREADS_APP_ID, client_secret: process.env.THREADS_APP_SECRET,
      grant_type: 'authorization_code', redirect_uri: redirectUri, code,
    }),
  })).json();
  if (short.error || !short.access_token) throw new Error(JSON.stringify(short));
  const long = await (await fetch(`https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=${process.env.THREADS_APP_SECRET}&access_token=${short.access_token}`)).json();
  if (long.error || !long.access_token) throw new Error(JSON.stringify(long));
  return long; // { access_token, expires_in }
}
