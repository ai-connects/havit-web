// 데스크톱 앱 설치 파일을 홈(www.aihavit.com)에 올린다. 홈 버튼은 latest.json 을 읽으므로 홈 재배포가 필요 없다.
//
//   node scripts/desktop-release.mjs <HAVIT-x.y.z.dmg | HAVIT-x.y.z.zip> [...]            # 검사만(AWS 에 쓰지 않음)
//   node scripts/desktop-release.mjs <파일> [...] --upload                                # 검사 + 업로드 + 확인
//     --allow-unsigned   서명 없는 Windows 설치 파일 허용
//     --allow-downgrade  지금 공개된 것보다 낮은 버전으로 되돌리기
//
// S3: downloads/desktop/<mac|windows>/<파일 이름>, downloads/desktop/mac/HAVIT-<버전>.xml, downloads/desktop/latest.json
// 순서: 파일 업로드 → 공개 주소로 내려받아 내용 비교 → 맞을 때만 latest.json 교체. 교체 전에 멈추면 홈은 이전 버전 그대로고,
// 교체 뒤 반영 확인만 실패하면 '이미 교체됨' 이라고 따로 알린다.
// 홈 배포(deploy.mjs)는 이 경로를 지우지 않는다(rules.mjs DESKTOP_PREFIX).
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DESKTOP_PREFIX } from './rules.mjs'

const STACK = 'havit-www-static'
const REGION = 'us-east-1'
const SITE = 'https://www.aihavit.com'
const LATEST_KEY = `${DESKTOP_PREFIX}latest.json`

/** 파일 이름 → 플랫폼·버전. 시험 빌드(HAVIT-0.830.6-8517-main-test.dmg)는 받지 않는다. */
export function parseName(name) {
  const m = /^HAVIT-(\d+\.\d+\.\d+)\.(dmg|zip)$/.exec(name)
  if (!m) throw new Error(`${name}: 파일 이름은 HAVIT-<버전>.dmg(Mac) 또는 HAVIT-<버전>.zip(Windows) 이어야 한다`)
  const spec = PLATFORMS[m[2]]
  return { ...spec, version: m[1], name, file: `${spec.platform}/${name}` }
}

export function compareVersions(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

/**
 * latest.json 의 플랫폼 항목. 설치된 앱은 아래 값이 있을 때만 「업데이트하기」를 보여 준다(앱 저장소 desktop_release_model.dart).
 * - mac appcast: 앱 안 업데이트(Sparkle)가 든 dmg 만. 없는 버전으로 바꾸면 그다음부터 스스로 업데이트하지 못한다
 *   build 는 앱이 읽지 않는다 — 다음에 올릴 때 빌드 번호가 올랐는지 본다(assertNoDowngrade)
 * - windows sha256: 코드 서명이 있는 파일만. 서명 없는 파일은 앱이 받아서 실행하지 않는다
 */
export function latestEntry({ platform, version, file, sha256, found = {} }) {
  if (found.selfUpdating) return { version, file, appcast: appcastFile(version), build: found.build, minimumSystem: found.minimumSystem }
  if (platform === 'windows' && found.signed) return { version, file, sha256 }
  return { version, file }
}

/** 버전마다 다른 파일이라 latest.json 을 바꾸는 순간 dmg·피드가 함께 바뀐다. */
const appcastFile = (version) => `mac/HAVIT-${version}.xml`

/** Sparkle 피드. sparkle:version 은 앱의 빌드 번호(CFBundleVersion)와 비교된다. */
export function appcastXml({ version, file, found, size }) {
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>HAVIT</title>
    <item>
      <title>${version}</title>
      <sparkle:version>${found.build}</sparkle:version>
      <sparkle:shortVersionString>${version}</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>${found.minimumSystem}</sparkle:minimumSystemVersion>
      <enclosure url="${SITE}/${DESKTOP_PREFIX}${file}" length="${size}" type="application/octet-stream"/>
    </item>
  </channel>
</rss>
`
}

/** 올린 플랫폼만 바꾸고 나머지는 그대로 둔다. */
export function mergeLatest(latest, releases) {
  return { ...latest, ...Object.fromEntries(releases.map((r) => [r.platform, latestEntry(r)])) }
}

/** 공개된 것보다 낮은 버전이면 멈춘다. Sparkle 은 빌드 번호로 비교해, 버전만 오르고 빌드 번호가 그대로면 누를 때마다 실패한다. */
export function assertNoDowngrade(latest, releases) {
  for (const r of releases) {
    const now = latest[r.platform]?.version
    if (now && compareVersions(r.version, now) < 0) throw new Error(`${r.platform}: 지금 공개된 ${now} 보다 낮은 ${r.version} 이다. 되돌리는 것이면 --allow-downgrade`)
    const nowBuild = latest[r.platform]?.build
    if (nowBuild && r.found?.build && r.version !== now && Number(r.found.build) <= Number(nowBuild)) throw new Error(`${r.platform}: 빌드 번호 ${r.found.build} 이 공개된 ${nowBuild} 보다 높아야 앱이 업데이트된다`)
  }
}

/**
 * latest.json 을 다시 읽어 올린 플랫폼만 바꾼다. 그 사이 다른 사람이 다른 플랫폼을 올렸으면 write 가 false 를 주고, 새로 읽어 다시 한다.
 * read: () → { latest, etag }, write: (다음 내용, etag) → 성공 여부
 */
export function replaceLatest({ read, write, releases, allowDowngrade }) {
  for (let i = 0; i < 5; i++) {
    const { latest, etag } = read()
    if (!allowDowngrade) assertNoDowngrade(latest, releases)
    const next = mergeLatest(latest, releases)
    if (write(next, etag)) return next
  }
  throw new Error('다른 업로드와 계속 겹쳐 latest.json 을 바꾸지 못했다. 잠시 뒤 다시 실행한다')
}

/** Windows 실행 파일(PE)에서 제품 버전과 서명 유무를 읽는다. 서명이 유효한지까지는 보지 않는다. */
export function readExe(buf) {
  const pe = buf.length > 64 ? buf.readUInt32LE(60) : 0
  if (buf.toString('latin1', 0, 2) !== 'MZ' || buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('Windows 실행 파일이 아니다')
  const dataDirs = pe + 24 + (buf.readUInt16LE(pe + 24) === 0x20b ? 112 : 96)
  const signed = buf.readUInt32LE(dataDirs + 4 * 8 + 4) > 0
  const key = Buffer.from('ProductVersion\0', 'utf16le')
  const at = buf.indexOf(key)
  const version = at < 0 ? null : /^\0*(\d+\.\d+\.\d+)/.exec(buf.toString('utf16le', at + key.length, at + key.length + 64))?.[1] ?? null
  return { version, signed }
}

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 })
const aws = (args) => run('aws', [...args, '--region', REGION])

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'havit-desktop-'))
  try { return fn(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

function readLatest(bucket) {
  return withTempDir((dir) => {
    const file = join(dir, 'latest.json')
    try {
      const { ETag } = JSON.parse(aws(['s3api', 'get-object', '--bucket', bucket, '--key', LATEST_KEY, '--output', 'json', file]))
      return { latest: JSON.parse(readFileSync(file, 'utf8')), etag: ETag }
    } catch (e) {
      if (/NoSuchKey/.test(e.stderr)) return { latest: {}, etag: null }
      throw e
    }
  })
}

/** 읽은 뒤로 바뀌지 않았을 때만 쓴다. 바뀌었으면 false. */
function writeLatest(bucket, next, etag) {
  return withTempDir((dir) => {
    const file = join(dir, 'latest.json')
    writeFileSync(file, JSON.stringify(next, null, 2) + '\n')
    try {
      aws(['s3api', 'put-object', '--bucket', bucket, '--key', LATEST_KEY, '--body', file, '--content-type', 'application/json',
        '--cache-control', 'public, max-age=0, s-maxage=60, must-revalidate', ...(etag ? ['--if-match', etag] : ['--if-none-match', '*'])])
      return true
    } catch (e) {
      if (/PreconditionFailed|ConditionalRequestConflict/.test(e.stderr)) return false
      throw e
    }
  })
}

async function uploadAppcast(bucket, release) {
  const key = DESKTOP_PREFIX + release.entry.appcast
  const xml = appcastXml(release)
  withTempDir((dir) => {
    const file = join(dir, 'appcast.xml')
    writeFileSync(file, xml)
    aws(['s3', 'cp', file, `s3://${bucket}/${key}`, '--only-show-errors', '--content-type', 'application/xml', '--cache-control', 'public, max-age=31536000, immutable'])
  })
  const res = await fetch(`${SITE}/${key}`)
  if (!res.ok || await res.text() !== xml) throw new Error(`${SITE}/${key}: 업데이트 피드를 확인하지 못했다(${res.status}). latest.json 은 바꾸지 않았다`)
}

async function waitUntilLive(distributionId, next) {
  aws(['cloudfront', 'create-invalidation', '--distribution-id', distributionId, '--paths', `/${LATEST_KEY}`])
  for (let i = 0; i < 24; i++) {
    const res = await fetch(`${SITE}/${LATEST_KEY}`)
    if (res.ok && JSON.stringify(await res.json()) === JSON.stringify(next)) return
    await new Promise((done) => setTimeout(done, 5000))
  }
  throw new Error('2분 안에 반영되지 않았다')
}

function inspectMac(path) {
  const gate = spawnSync('spctl', ['-a', '-t', 'open', '--context', 'context:primary-signature', '-vv', path], { encoding: 'utf8' })
  const notarized = gate.status === 0 && /Notarized Developer ID/.test(gate.stderr + gate.stdout)
  const app = withTempDir((dir) => {
    run('hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', dir, path])
    try {
      const name = readdirSync(dir).find((f) => f.endsWith('.app'))
      if (!name) throw new Error('dmg 안에 앱이 없다')
      const contents = join(dir, name, 'Contents')
      const info = (key) => run('plutil', ['-extract', key, 'raw', join(contents, 'Info.plist')]).trim()
      return {
        version: info('CFBundleShortVersionString'), build: info('CFBundleVersion'), minimumSystem: info('LSMinimumSystemVersion'),
        selfUpdating: existsSync(join(contents, 'Frameworks/Sparkle.framework')),
      }
    } finally { run('hdiutil', ['detach', dir]) }
  })
  return { ...app, signed: notarized }
}

function inspectWindows(path) {
  const names = run('unzip', ['-Z1', path]).trim().split('\n')
  if (names.length !== 1 || !/^[\w.-]+\.exe$/i.test(names[0])) throw new Error(`zip 안에는 설치 exe 하나만 있어야 한다: ${names.join(', ')}`)
  return readExe(execFileSync('unzip', ['-p', path, names[0]], { maxBuffer: 1 << 30 }))
}

const PLATFORMS = {
  dmg: { platform: 'mac', contentType: 'application/x-apple-diskimage', inspect: inspectMac, signature: 'Apple 공증' },
  zip: { platform: 'windows', contentType: 'application/zip', inspect: inspectWindows, signature: '코드 서명' },
}

async function sha256(stream) {
  const hash = createHash('sha256')
  for await (const chunk of stream) hash.update(chunk)
  return hash.digest('hex')
}

async function main() {
  const args = process.argv.slice(2)
  const flags = new Set(args.filter((a) => a.startsWith('--')))
  for (const f of flags) if (!['--upload', '--allow-unsigned', '--allow-downgrade'].includes(f)) throw new Error(`모르는 옵션: ${f}`)
  const files = args.filter((a) => !a.startsWith('--')).map((p) => resolve(p))
  if (!files.length) throw new Error('올릴 파일을 적는다: HAVIT-<버전>.dmg / HAVIT-<버전>.zip')

  // ── ① 검사 ──
  const releases = []
  for (const path of files) {
    const release = { path, ...parseName(basename(path)) }
    const { name, version, platform } = release
    if (releases.some((r) => r.platform === platform)) throw new Error(`${platform} 파일이 두 개다`)
    const found = release.inspect(path)
    if (found.version !== version) throw new Error(`${name}: 파일 이름은 ${version} 인데 안에 적힌 버전은 ${found.version}`)
    console.log(`${platform}: ${version}, ${release.signature} ${found.signed ? '있음' : '없음'}`)
    if (!found.signed && platform === 'mac') throw new Error(`${name}: 공증되지 않은 dmg 는 올리지 않는다(받은 사람이 열 수 없다)`)
    if (!found.signed && !flags.has('--allow-unsigned')) throw new Error(`${name}: 서명이 없어 받은 사람에게 Windows 경고가 뜬다. 그래도 올리려면 --allow-unsigned`)
    release.found = found
    release.size = statSync(path).size
    release.sha256 = await sha256(createReadStream(path))
    release.entry = latestEntry(release)
    console.log(`${platform}: 설치된 앱에 업데이트 안내 ${release.entry.appcast || release.entry.sha256 ? '보임' : '안 보임'}`)
    releases.push(release)
  }
  if (!flags.has('--upload')) return console.log('검사 통과. 올리려면 --upload 를 붙인다.')

  // ── ② 지금 공개된 버전 ──
  const outputs = Object.fromEntries(JSON.parse(aws(['cloudformation', 'describe-stacks', '--stack-name', STACK, '--output', 'json'])).Stacks[0].Outputs.map((o) => [o.OutputKey, o.OutputValue]))
  const { Bucket, DistributionId } = outputs
  const keys = new Set((JSON.parse(aws(['s3api', 'list-objects-v2', '--bucket', Bucket, '--prefix', DESKTOP_PREFIX, '--output', 'json']) || '{}').Contents ?? []).map((o) => o.Key))
  const allowDowngrade = flags.has('--allow-downgrade')
  if (!allowDowngrade) assertNoDowngrade(readLatest(Bucket).latest, releases)

  // ── ③ 파일 업로드 → 공개 주소로 확인. 같은 이름은 덮어쓰지 않는다(엣지·브라우저가 1년 보관한다) ──
  for (const r of releases) {
    const key = DESKTOP_PREFIX + r.file
    if (keys.has(key)) console.log(`${r.platform}: ${r.name} 은 이미 있다 — 내용만 비교한다`)
    else {
      console.log(`${r.platform}: 업로드 중 ${r.name}`)
      aws(['s3', 'cp', r.path, `s3://${Bucket}/${key}`, '--only-show-errors', '--content-type', r.contentType,
        '--content-disposition', `attachment; filename="${r.name}"`, '--cache-control', 'public, max-age=31536000, immutable'])
    }
    const res = await fetch(`${SITE}/${key}`)
    if (!res.ok) throw new Error(`${SITE}/${key} → ${res.status}. latest.json 은 바꾸지 않았다`)
    if (await sha256(res.body) !== r.sha256) throw new Error(`${r.name}: 공개된 파일 내용이 다르다. 같은 버전을 다시 만들었으면 버전을 올린다. latest.json 은 바꾸지 않았다`)
    if (r.entry.appcast) await uploadAppcast(Bucket, r)
    console.log(`${r.platform}: 공개 주소 내용 일치`)
  }

  // ── ④ 버전 정보 교체 ──
  const next = replaceLatest({ read: () => readLatest(Bucket), write: (content, etag) => writeLatest(Bucket, content, etag), releases, allowDowngrade })
  const versions = Object.entries(next).map(([p, v]) => `${p} ${v.version}`).join(', ')
  try {
    await waitUntilLive(DistributionId, next)
  } catch (e) {
    throw new Error(`이미 교체됨(${versions}), 반영 확인만 실패: ${(e.stderr || '').trim() || e.message}. 엣지 보관이 끝나는 1분쯤 뒤 ${SITE}/${LATEST_KEY} 를 확인한다`)
  }
  console.log(`공개 완료: ${versions}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error('중단:', (e.stderr || '').trim() || e.message); process.exit(1) })
}
