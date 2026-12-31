# HAVIT SNS 초안 생성기

블로그의 **검증된 글**을 9개 언어 Threads · Instagram 포스트로 바꾸고, 기계 검사 → AI 리뷰어(예외만 사람) → 자동 발행한다. 물량·포맷·후킹·카피·검색 최적화 전략은 [STRATEGY.md](STRATEGY.md).

```
plan.mjs      계정(채널×언어)별 주당 빈도로 2주 계획 → queue/plan-<시작일>.json
generate.mjs  계획 슬롯마다 Claude 로 초안 → 검사(실패 시 1회 재생성) → queue/<날짜>/*.json (approved:false)
lint.mjs      사람이 고친 초안 재검사
approve.mjs   (수동) 검토 후 일괄 승인(PASS 만, --except/--only)
reviewer.mjs  AI 리뷰어(글+이미지) → 자동 발행 게이트(lib/gate.mjs)
digest.mjs    매일 요약(SLACK_WEBHOOK_URL 이 있으면 Slack)
render.mjs    초안 → 이미지(PNG 1080×1350): IG 는 슬라이드마다, 나머지는 카드 1장
review_html.mjs  이미지 포함 검토 페이지
```

이미지는 설치된 Chrome 헤드리스로 렌더한다(추가 의존성 없음, `CHROME_BIN` 으로 경로 변경). 재료는 브랜드 컬러(라임 #D4FF50·검정)·HAVI 캐릭터(`web/public/cta`)·블로그 대표 사진(앱 아티클 사진 라이브러리)뿐이고, 이미지 속 글은 lint 를 통과한 초안 문구만 쓴다. AI 이미지 생성은 쓰지 않는다(건강 콘텐츠의 사실성·브랜드 일관성).

API 키 없이 돌릴 때(에이전트·사람이 초안을 쓰는 경우): `dump_prompts.mjs` 로 슬롯별 프롬프트를 떨구고, 출력 JSON 을 `<id>.out.json` 으로 둔 뒤 `import_drafts.mjs` 로 큐에 넣는다.

```bash
cd apps/social
npm install
node plan.mjs 2026-10-26 2
node generate.mjs queue/plan-2026-10-26.json --date 2026-10-26
node generate.mjs queue/plan-2026-10-26.json --dry   # 프롬프트만 확인
npm test
```

## 계정 매트릭스 (config/channels.json)

| 채널 | 언어 | 주당 |
|---|---|---|
| Threads | 블로그 10개 언어(ko·ja·en·zh-tw·zh·es·pt-br·id·de·fr) 언어별 계정 | 7(매일) |
| Instagram | 같은 10개 언어별 계정 (ko = `havit_app`) | 7(매일) |
| Facebook 페이지 | en | 3 |
| LinkedIn 회사 페이지 | en | 2 |
| LinkedIn 창업자 개인 | ko · en | 2 |

한 포스트에 여러 언어를 섞지 않는다(이용자 패널 6명 전원 반대, 모르는 언어가 섞이면 언팔).

## 소스 게이트 (config/sources.json)

오래된 블로그 글에는 지어낸 연구 인용이 섞여 있다. SNS 는 **인용 검증이 끝난 글만** 쓴다(참고문헌 파일럿, AI 노출 상위 인용 교정, 명상 시리즈). 인용 교정을 마친 글을 이 목록에 추가한다. 목록 밖 글은 `loadSource` 가 거부한다.

## 기계 검사 (lib/lint.mjs)

| 검사 | 결과 |
|---|---|
| 같은 언어판 원문에 없는 숫자(1~10·2026 제외) | FAIL |
| 언어별 금지어(효능 단정·완치·디톡스 등, 영어는 단어 경계) | FAIL |
| 면책 문구 누락/위치(Threads 는 첫 답글, 나머지는 본문) | FAIL |
| 길이·포스트 수·캐러셀 장수 | FAIL |
| 링크 위치(Threads·LinkedIn 첫 답글/댓글, IG 링크 금지, FB 본문) + UTM | FAIL |
| 해시태그 개수, 일본어 だ/である 체 비율 | 경고 |

## 자동 발행 게이트 (대표 결정 2026-10-24: AI 리뷰어 자동 + 예외만 사람)

기계 검사 PASS → AI 리뷰어(`SOCIAL_REVIEW_MODEL`, 기본 opus — 생성보다 강한 모델) 가 글·이미지를 판정 → 아래 예외가 없으면 `auto_approved`.

| 사람 검토로 넘기는 경우 (코드로 고정, AI 판단 아님) |
|---|
| 약물 언급(GLP-1·성분명·브랜드명·medication 등 10개 언어) |
| `config/accounts.json` 에 첫 발행일이 없는 계정, 첫 발행 후 7일 |
| 리뷰어 verdict=human 또는 확신 0.85 미만 |

- `revise` = 재작성 필요, `rejected` = 기계 검사 FAIL — 둘 다 발행 안 함
- 긴급 중지: `config/control.json` 의 `publishing_paused: true` → 모든 판정이 `paused`
- 매일 `digest.mjs` 로 결과 요약. 자동 승인 → Buffer API 예약은 다음 단계에서 붙인다.

## Meta 직접 발행 (Instagram·Threads)

```
publish.mjs   approved 초안 → 이미지 S3 공개 URL(JPEG) → Instagram 캐러셀 / Threads(카드 이미지 + 이어 답글 + 첫 답글 링크·면책)
tokens.mjs    threads <lang> | ig <lang> | check | refresh — 토큰은 .env 에만, 화면 출력 없음
```

준비(한 번): Meta 앱 「HAVIT Social Publisher」(개발 모드 유지)
1. Threads 이용 사례 설정 → 리디렉션 콜백 URL `https://www.aihavit.com/`
2. 앱 역할 → Instagram 테스터·Threads 테스터에 9개 계정 추가 → 각 계정에서 초대 수락
3. `.env.example` → 저장소 맨 위 폴더의 `.env`, 앱 ID·시크릿 입력, `aws login`
4. 본인 터미널에서 `node tokens.mjs th ko`(Threads 사용자 토큰 생성기 값) / `node tokens.mjs ig ko` … → `node tokens.mjs check`
5. 50일마다 `node tokens.mjs refresh`(만료 60일)

발행은 재실행해도 안전(이미 published 면 건너뜀), 긴급 중지가 켜져 있으면 아무것도 하지 않는다.

## 주간 영상 한 번에 올리기 (YouTube·Facebook·Instagram·Threads × 9개 언어)

Claude Code 를 이 저장소에서 열고 `/post-video ~/Desktop/week02` 라고 하면 문구 작성 → 확인 → 승인 → 게시까지 안내한다([스킬](../../.claude/skills/post-video/SKILL.md)). 직접 실행할 때:

```bash
node post_video.mjs --dir ~/Desktop/week02 --copy videos/week02.json            # 확인만
node post_video.mjs --dir ~/Desktop/week02 --copy videos/week02.json --upload   # 전체 공개로 게시
```

- 영상 파일 이름은 `_<언어>.mp4` 로 끝나야 한다(언어 목록은 `config/video.json`). 문구 파일 형식은 `videos/week01.json` 참고.
- AI 음성 안내(`config/video.json`)와 프로필 링크 문구는 자동으로 붙는다.
- `--channels facebook --langs es,fr` 로 일부만, `--skip-missing` 으로 아직 연결 안 된 계정을 빼고 진행. 다시 실행하면 이미 올라간 것은 건너뛴다(Instagram·Threads 는 최근 2주·50개 글까지 확인).
- TikTok·X 는 사람이 직접 올린다.

### 처음 쓰는 사람 준비 (1회)

코드만 받아서는 올릴 수 없다. 계정 권한은 저장소에 없으므로 담당자에게 따로 받는다.

1. Node.js 22 이상 설치 → 이 폴더에서 `npm install`
2. **GitHub**: 이 저장소 쓰기 권한을 받고 `gh auth login`. 긴급 중지(`SOCIAL_PAUSED`) 확인에 쓰므로 모든 채널에 필요하다.
3. **YouTube·Facebook**: 담당자에게 `.env` 파일을 회사 비밀번호 관리 도구로 받아 저장소 맨 위 폴더(`havit-web/.env`)에 둔다(메신저·이메일·채팅 금지). 이 파일이 있으면 모든 채널에 글을 올릴 수 있다.
4. **Instagram·Threads**: `s3://havit-prod-us-east/image/sns/reels/` 업로드 권한이 있는 AWS 계정으로 `aws login`(루트 계정 사용 금지). 토큰은 GitHub Secrets 에 있어 따로 받지 않는다.
5. 위 확인 명령으로 모든 계정이 `확인` 으로 나오는지 본다.

## YouTube 수동 업로드

1. Google Cloud 프로젝트에서 YouTube Data API v3 사용 설정 → OAuth 클라이언트(데스크톱 앱) 생성 → `.env` 에 `YT_CLIENT_ID`·`YT_CLIENT_SECRET`
2. `node youtube_auth.mjs en` → 브라우저에서 해당 채널 선택·허용(채널마다 1회, 다른 채널이면 저장하지 않음)
3. `node post_youtube.mjs --lang en --video a.mp4 --title "..." --description-file d.txt` → 확인만. `--upload` 를 붙이면 업로드(기본 비공개, `--privacy public` 으로 공개, `--ai` 는 AI 생성 콘텐츠 표시)

## Facebook 페이지 수동 업로드

1. Meta 앱 「Havit Page Publisher」(라이브 모드 — 개발 모드에서 올린 글은 외부에 안 보임)에 `pages_show_list`·`pages_read_engagement`·`pages_manage_posts`·`business_management` 추가(마지막 권한이 없으면 비즈니스 계정에 연결된 페이지가 목록에서 빠짐)
2. 본인 터미널에서 `node facebook_auth.mjs` → 앱 ID·시크릿·사용자 토큰(그래프 API 탐색기, 권한 4개·페이지 전체 선택) 입력(페이지 토큰만 `.env` 에 저장, 새 페이지를 만들면 다시 실행)
3. `node post_facebook.mjs --lang en --video a.mp4 --description-file d.txt` → 확인만. `--upload` 를 붙이면 바로 공개(`--ai` 는 AI 생성 표시)

## 완전 자동 운영 (GitHub Actions — 컴퓨터 꺼져 있어도 동작)

| 워크플로 | 시각 | 하는 일 |
|---|---|---|
| `social-daily` | 매일 23:00 KST | 다음 날 하루치(9개 언어 × IG·Threads = 18건) 계획 → 생성 → 검사 → 이미지 렌더(자동 QA) → S3 호스팅 → AI 리뷰 → 사람 검토 이슈 → 요약 |
| `social-publish` | 매시 15분 | 승인된 초안 중 현지 발행 시각(IG 12시·Threads 20시)이 지난 것 발행 |
| `social-approve` | 이슈 댓글 | 레이블 `social-review` 이슈에 소유자·멤버가 `/approve` 또는 `/reject` → 반영 후 이슈 닫기 |
| `social-refresh-tokens` | 매주 월 | 장기 토큰 갱신 → GitHub Secrets 덮어쓰기 |

- 사람 검토는 **중요한 것만**: 약물 언급, AI 리뷰어 확신 < 0.85(또는 human 판정). 새 계정 7일 규칙은 끔.
- 이미지 자동 QA(`render.mjs`): 글자 캔버스 밖 넘침·캐릭터 겹침·폰트 미로드·이미지 로드 실패 → FAIL 이면 발행 제외. 표지 사진은 글 주제와 맞을 때만, 아니면 브랜드 표지.
- 큐는 공개 레포에 두지 않고 `s3://havit-prod-us-east/social-queue/`(비공개)와 동기화.
- 긴급 중지: 레포 Settings → Variables `SOCIAL_PAUSED=true`.
- 1회 설정: 대표님 Terminal 에서 `node setup.mjs` (토큰 18개·Anthropic 키·AWS 업로드 전용 키·갱신용 PAT 를 GitHub Secrets 로, 값은 화면에 안 남김).

## 미확정

- Instagram 해시태그 상한(정책 변경 중) · Buffer 연결 · HAVI 캐릭터 고해상도 원본(현재 210px)
- 명상 음원·앱 운동 영상은 권리 확인 전까지 SNS 에 쓰지 않는다
