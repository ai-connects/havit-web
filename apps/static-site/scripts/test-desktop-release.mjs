// desktop-release 단위 시험: node scripts/test-desktop-release.mjs
import assert from 'node:assert/strict'
import { compareVersions, mergeLatest, parseName, readExe, replaceLatest } from './desktop-release.mjs'

assert.equal(parseName('HAVIT-0.834.3.dmg').platform, 'mac')
assert.equal(parseName('HAVIT-0.834.3.zip').platform, 'windows')
for (const bad of ['HAVIT-0.830.6-8517-main-test.dmg', 'HAVIT-Setup.exe', 'HAVIT-0.834.dmg']) assert.throws(() => parseName(bad))
assert.ok(compareVersions('0.834.10', '0.834.9') > 0)
assert.equal(compareVersions('1.0.0', '1.0.0'), 0)
// 한쪽만 올리면 다른 쪽 버전은 그대로
const before = { mac: { version: '0.834.3', file: 'mac/HAVIT-0.834.3.dmg' }, windows: { version: '0.834.3', file: 'windows/HAVIT-0.834.3.zip' } }
assert.deepEqual(mergeLatest(before, [parseName('HAVIT-0.835.0.zip')]),
  { mac: before.mac, windows: { version: '0.835.0', file: 'windows/HAVIT-0.835.0.zip' } })
// 올리는 사이 다른 사람이 Mac 을 올렸으면 새로 읽어 그 버전을 지킨다
const windowsNew = [parseName('HAVIT-0.835.0.zip')]
const macNew = { ...before, mac: { version: '0.835.0', file: 'mac/HAVIT-0.835.0.dmg' } }
const reads = [{ latest: before, etag: 'e1' }, { latest: macNew, etag: 'e2' }]
const result = replaceLatest({ read: () => reads.shift(), write: (_, etag) => etag === 'e2', releases: windowsNew, allowDowngrade: false })
assert.equal(result.mac.version, '0.835.0'); assert.equal(result.windows.version, '0.835.0')
// 낮은 버전은 허용했을 때만
const old = { read: () => ({ latest: before, etag: 'e1' }), write: () => true, releases: [parseName('HAVIT-0.834.2.dmg')] }
assert.throws(() => replaceLatest({ ...old, allowDowngrade: false }), /allow-downgrade/)
assert.equal(replaceLatest({ ...old, allowDowngrade: true }).mac.version, '0.834.2')
assert.throws(() => readExe(Buffer.alloc(100)))
console.log('test-desktop-release: ok')
