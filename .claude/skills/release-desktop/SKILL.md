---
name: release-desktop
description: HAVIT 데스크톱 앱 설치 파일(Mac dmg, Windows zip)을 S3 에 올려 www.aihavit.com 다운로드 버튼을 새 버전으로 바꾼다. "맥 새 버전 올려줘", "윈도우 앱 배포해줘", "HAVIT-0.835.0.dmg 올려줘", "데스크톱 이전 버전으로 되돌려줘"처럼 설치 파일을 홈에 공개하거나 되돌릴 때 사용.
argument-hint: "[설치 파일 경로...]"
---

# 데스크톱 앱 새 버전 공개

홈 버튼은 `downloads/desktop/latest.json` 을 읽는다. 스크립트가 파일과 이 정보를 함께 바꾸므로 홈 코드 수정·재배포는 필요 없다. Mac 과 Windows 버전은 따로 관리된다 — 한쪽만 올리면 다른 쪽은 그대로다.

명령은 `apps/static-site` 에서 실행한다. Mac 에서만 된다(dmg 공증 검사).

## 지킬 것

- **업로드하면 바로 전체 공개다.** 플랫폼과 버전을 사용자에게 보여 주고 승인받은 뒤에만 `--upload` 를 붙인다. 사용자가 파일과 버전을 짚어 "올려줘"라고 했으면 그것이 승인이다.
- `--allow-unsigned`(서명 없는 Windows 파일)와 `--allow-downgrade`(이전 버전으로 되돌리기)는 사용자가 그 내용을 알고 정했을 때만 붙인다.
- S3 파일이나 `latest.json` 을 `aws` 명령으로 직접 고치지 않는다. 스크립트가 멈추면 이유를 알리고 우회하지 않는다.
- 액세스 키·세션 토큰을 출력하거나 채팅으로 받지 않는다.

## 1. 파일 확인

경로를 받지 않았으면 `~/Downloads` 에서 `HAVIT-<버전>.dmg`(Mac), `HAVIT-<버전>.zip`(Windows, 안에 설치 exe 하나)를 찾아 어느 것인지 확인한다. `-main-test` 가 붙은 시험 빌드는 올리지 않는다.

```bash
node scripts/desktop-release.mjs <파일> [<파일>]
```

AWS 에 쓰지 않고 이름과 안에 적힌 버전이 같은지, Mac 공증과 Windows 서명이 있는지 본다.

## 2. AWS 로그인 확인

```bash
aws cloudformation describe-stacks --stack-name havit-www-static --region us-east-1 --query 'Stacks[0].StackStatus'
```

거부되면 MFA 세션이 없는 것이다. 사용자에게 본인 터미널에서 MFA 세션을 받아 달라고 부탁하고, 프로필 이름을 받아 명령 앞에 `AWS_PROFILE=<이름>` 을 붙인다.

## 3. 올리기

```bash
node scripts/desktop-release.mjs <파일> [<파일>] --upload
```

파일을 올리고 공개 주소로 다시 받아 내용을 비교한 뒤에만 버전 정보를 바꾼다. 그 전에 `중단` 되면 홈은 이전 버전 그대로다. `이미 교체됨` 이 나오면 **새 버전이 공개된 것**이고 반영 확인만 못 한 것이니, 1분쯤 뒤 https://www.aihavit.com/downloads/desktop/latest.json 을 직접 확인한다. 같은 버전을 다시 빌드했으면 덮어쓰지 말고 버전을 올린다.

홈 배포가 설치 파일을 지우지 않게 하는 수정(QA-1801, `rules.mjs` 의 `deleteSyncArgs`)이 `main` 에 없으면, 올린 파일이 다음 홈·블로그 배포 때 지워진다. `git fetch && git grep -q deleteSyncArgs origin/main -- apps/static-site/scripts/deploy.mjs` 가 실패하면 머지와 배포가 끝난 뒤에 올린다.

## 4. 알리기

`공개 완료` 가 나왔거나 `latest.json` 에서 새 버전을 직접 확인했을 때만 끝났다고 말한다. 플랫폼별 공개 버전과 https://www.aihavit.com 을 알려 준다. 이미 설치한 사람에게는 검사 때 「업데이트 안내 보임」 이 나온 플랫폼만 프로필에 「업데이트하기」 카드가 뜬다(QA-1806). 누르면 앱이 받아 설치한다.

- Mac: 앱 안 업데이트(Sparkle)가 든 dmg 여야 한다. QA-1806 전 버전을 쓰는 사람은 홈에서 한 번 직접 받아야 한다.
- Windows: 코드 서명이 있는 파일이어야 한다. `--allow-unsigned` 로 올린 버전은 앱에 안내가 뜨지 않는다.

되돌리기는 이전 버전 파일로 `--upload --allow-downgrade` 를 실행한다.
