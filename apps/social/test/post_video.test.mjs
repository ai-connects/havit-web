import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { PROFILE_LINK } from '../lib/meta.mjs';
import { ENV_FILE, config, readJson } from '../lib/source.mjs';
import { CHANNELS, caption, copyErrors, findVideos, postedResult, until } from '../post_video.mjs';

const langs = Object.keys(config('video').ai_voice);
const copy = { title: 'T', body: 'Hello', hashtags: '#HAVIT' };
const account = { channel_id: 'x', page_name: 'Havit' };

test('영상 찾기: 언어마다 정확히 1개여야 한다', () => {
  const r = findVideos(['a_33s_en.mp4', 'a_33s_pt-br.mp4', 'b_ko.mp4', 'c_ko.mp4', '로고없음'], ['en', 'pt-br', 'ko', 'ja']);
  assert.deepEqual(r.videos, { en: 'a_33s_en.mp4', 'pt-br': 'a_33s_pt-br.mp4' });
  assert.equal(r.errors.length, 2);
});

test('설명글: AI 음성 안내는 모든 채널, 프로필 링크 안내는 Instagram·Threads 만', () => {
  for (const c of CHANNELS) {
    const t = caption({ channel: c, lang: 'en', copy });
    assert.ok(t.includes(config('video').ai_voice.en), c);
    assert.equal(t.includes(PROFILE_LINK.en), ['instagram', 'threads'].includes(c), c);
    assert.ok(t.endsWith('#HAVIT'));
  }
});

test('문구 검사: 빈칸·금지어·Threads 500자를 막는다', () => {
  const check = (channel, c) => copyErrors({ channel, lang: 'en', copy: c, account, file: 'a.mp4' });
  assert.deepEqual(check('youtube', copy), []);
  assert.equal(check('youtube', undefined).length, 1);
  const banned = config('channels').banned.en[0];
  assert.match(check('facebook', { ...copy, body: `This is ${banned} now` }).join(), /금지어/);
  assert.match(check('threads', { ...copy, body: 'a'.repeat(500) }).join(), /500자/);
});

test('videos/*.json 은 9개 언어 모두 모든 채널 검사를 통과한다', () => {
  for (const f of readdirSync(new URL('../videos/', import.meta.url)).filter((x) => x.endsWith('.json'))) {
    const copies = readJson(new URL(`../videos/${f}`, import.meta.url));
    for (const lang of langs) for (const channel of CHANNELS) {
      assert.deepEqual(copyErrors({ channel, lang, copy: copies[lang], account, file: 'a.mp4' }), [], `${f} ${channel} ${lang}`);
    }
  }
});

test('GitHub 로그에서 새 게시와 이미 있던 게시물을 구분한다', () => {
  assert.equal(postedResult('x\t2026 게시됨: https://a.b/1\n'), '게시됨 https://a.b/1');
  assert.match(postedResult('x 게시됨(이미 올라가 있던 게시물): https://a.b/2\n'), /^이미 있음.* https:\/\/a\.b\/2$/);
  assert.match(postedResult('게시됨: 주소 조회 실패\n'), /^게시됨 \(주소는/);
  assert.equal(postedResult('드라이런: 게시하지 않음'), null);
});

test('기다리는 동안의 일시 오류는 넘어가고, 끝까지 안 되면 null', async () => {
  let n = 0;
  assert.equal(await until(async () => { if (++n < 3) throw new Error('502'); return 'ok'; }, 5, 1), 'ok');
  assert.equal(await until(async () => { throw new Error('502'); }, 2, 1), null);
});

test('비밀값 파일(.env)은 git 에서 제외된다', () => {
  assert.equal(path.basename(ENV_FILE), '.env');
  execFileSync('git', ['check-ignore', '-q', '--no-index', ENV_FILE], { cwd: path.dirname(ENV_FILE) }); // 제외가 아니면 예외
  assert.equal(execFileSync('git', ['ls-files', '.env'], { cwd: path.dirname(ENV_FILE), encoding: 'utf8' }), '');
});
