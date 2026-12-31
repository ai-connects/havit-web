// YouTube 업로드: 요청 형식, 채널 확인, 중복 차단, 응답 끊김 복구, 입력 검사.
import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadYouTube } from '../lib/youtube.mjs';
import { youtubeInputErrors } from '../post_youtube.mjs';

const base = { token: 't', expectedChannelId: 'UC1', video: Buffer.from('abc'), title: 'New Year', description: 'd', lang: 'en', retryWaitMs: 0 };
function fakeYouTube({ recent = [], emptyChannel = false, putFails = false, appears = false } = {}) {
  const calls = [];
  const items = recent.map((title) => ({ snippet: { title, resourceId: { videoId: 'old' } } }));
  globalThis.fetch = async (url, opt = {}) => {
    const u = new URL(url); const method = opt.method || 'GET';
    calls.push({ method, path: u.pathname, body: opt.body });
    const reply = (j, status = 200, headers = {}) => new Response(JSON.stringify(j), { status, headers });
    if (u.pathname.endsWith('/channels')) return reply({ items: [{ id: 'UC1', snippet: { title: 'Havit', customUrl: '@havit_app' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] });
    if (u.pathname.endsWith('/playlistItems')) return emptyChannel ? reply({ error: { errors: [{ reason: 'playlistNotFound' }] } }, 404) : reply({ items });
    if (method === 'POST') return reply({}, 200, { location: 'https://up.example.com/session' });
    if (appears) items.push({ snippet: { title: base.title, resourceId: { videoId: 'v9' } } });
    if (putFails) throw new Error('socket hang up');
    return reply({ id: 'v1', status: { privacyStatus: 'private' } });
  };
  return calls;
}
const posts = (calls) => calls.filter((c) => c.method !== 'GET');

test('새 채널에도 지정한 정보로 올리고 실제 공개 범위를 돌려준다', async () => {
  const calls = fakeYouTube({ emptyChannel: true });
  const r = await uploadYouTube({ ...base, privacy: 'public', synthetic: true });
  const meta = JSON.parse(posts(calls)[0].body);
  assert.equal(meta.snippet.title, 'New Year');
  assert.deepEqual(meta.status, { privacyStatus: 'public', selfDeclaredMadeForKids: false, containsSyntheticMedia: true });
  assert.deepEqual(r, { id: 'v1', url: 'https://www.youtube.com/watch?v=v1', privacy: 'private' });
});
test('다른 채널 토큰이면 올리지 않는다', async () => {
  const calls = fakeYouTube();
  await assert.rejects(uploadYouTube({ ...base, expectedChannelId: 'UC2' }), /다른 채널/);
  assert.equal(posts(calls).length, 0);
});
test('같은 제목이 이미 있으면 올리지 않는다', async () => {
  const calls = fakeYouTube({ recent: ['New Year'] });
  assert.equal((await uploadYouTube(base)).recovered, true);
  assert.equal(posts(calls).length, 0);
});
test('응답이 끊겨도 실제로 올라갔으면 성공, 아니면 실패', async () => {
  fakeYouTube({ putFails: true, appears: true });
  assert.equal((await uploadYouTube(base)).id, 'v9');
  fakeYouTube({ putFails: true });
  await assert.rejects(uploadYouTube(base), /socket hang up/);
});
test('입력 검사', () => {
  const good = { account: { channel_id: 'x' }, video: 'a.mp4', title: 'T', description: 'd', privacy: 'private' };
  assert.deepEqual(youtubeInputErrors(good), []);
  assert.equal(youtubeInputErrors({ ...good, account: null, video: 'a.mov', title: 'x'.repeat(101), description: '', privacy: 'x' }).length, 5);
});
