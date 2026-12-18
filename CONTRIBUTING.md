# Naify 개발 및 기여 안내

코드 작성과 AI 협업 규칙은 [AGENTS.md](AGENTS.md), 사용자용 설명은 [README.md](README.md)를 참조한다.

## 개발 환경과 브랜치

Python 3.13, FastAPI, Uvicorn, httpx, Pydantic, HTML, CSS, JavaScript 사용. Windows 공식 지원, Termux 비공식 지원.

개발 기준은 `regression-check`, 정식 배포 기준은 `main`이다. 개발 EXE는 8001번과 Naify-dev 폴더, 정식 EXE와 소스는 8000번과 Naify 폴더를 사용한다. 개발 소스의 dev 표시는 실제 Git 브랜치 이름 `regression-check`로 판별된다.

```cmd
git clone https://github.com/hgbgz/Naify.git
cd Naify
git switch regression-check
python -m pip install -r requirements.txt
python main.py
```

기존 체크아웃에서는 수정 전 `git fetch origin`, `git status`, `git branch --show-current`, `git diff origin/regression-check --`로 확인한다. 사용자 작업을 임의로 reset하거나 덮어쓰지 않는다.

## 코드 구성

- `main.py`: FastAPI 라우팅과 앱 초기화
- `core/naify_server.py`: 포트 바인딩, Manager 실행, 안전 종료
- `core/naify_logger.py`: 실시간 로그 이력 및 SSE 대기
- `core/naify_file_io.py`: 원자적 파일 저장
- `core/naify_image_fetcher.py`: 단일 Worker와 생성 대기열
- `core/naify_api_work.py`: NovelAI API 및 스트리밍 응답
- `core/naify_config.py`: 설정 모델과 프리셋
- `core/naify_cache.py`, `naify_image_optimizer.py`, `naify_regeneration.py`: 캐시, 압축 및 재생성 정보
- `core/naify_paths.py`: 데이터 및 리소스 경로
- `core/naify_updater.py`: Windows 정식·개발 빌드 확인 및 검증 교체
- `web/`: HTML Template, 역할별 CSS, JavaScript ES Modules 기반 Manager. [ARCHITECTURE.md](ARCHITECTURE.md) 참조.

## 테스트

```cmd
python -m unittest discover -s tests -v
```

| 변경 영역 | 추가 검증 |
| --- | --- |
| 서버 | 요청, Worker, 안전 종료 |
| 캐시 | 저장, 삭제, 즐겨찾기, 용량 제한, 재생성 |
| API | 요청 구성, 스트리밍, 오류 응답 |
| 설정 | 저장, 불러오기, 기존 설정 호환성 |
| UI | 데스크톱·모바일 Chromium |
| 업데이트 | 패키징 EXE 교체 및 복원 |
| 배포 | 실행, 종료, 채널 분리 |

Windows CI는 requirements-windows-build.txt의 고정 의존성을 사용한다. 브라우저 스모크 테스트는 Playwright 1.51.0과 Chromium 설치 후 `python tests/browser_smoke.py`로 실행한다. 실제 EXE 업데이트 통합 테스트는 워크플로의 격리된 fixture 빌드 및 `tests/frozen_update_integration.py` 절차를 따른다. 교체된 EXE의 Manager를 Chromium으로 열어 초기화, 탭 및 버전이 부여된 정적 자산도 검증한다. 실제 NovelAI 생성 검증은 Anlas 소비 가능성을 고려한다.

## 로컬 EXE 빌드

```cmd
python -m pip install -r requirements-windows-build.txt
python scripts/stamp_manager_assets.py
python -m PyInstaller --onefile --windowed --add-data "web;web" --name Naify main.py
```

결과는 dist/Naify.exe이다. 직접 빌드한 EXE에는 공식 자동 업데이트가 적용되지 않는다.

## 설정·데이터 회귀 검사

설정 저장 클라이언트는 GET /config에서 받은 ETag를 PUT /config의 If-Match로 전달한다. 409 발생 시 자동 재시도하지 않는다. 임시 폴더에서 다중 편집, 구형 설정 백업, 캐시 외부 파일 보존, 연결 복구를 검사한다. 브라우저 테스트에서는 저장 통신 실패와 서버 교체 후 로그 표시도 확인한다.

## CI 및 배포

현재 [Windows EXE 워크플로](.github/workflows/windows-exe.yml)는 main, regression-check, feature/favorite-filter의 push 및 수동 실행을 지원한다.

- regression-check: 개발 EXE Naify-dev.exe, 현재 빌드 버전 v1.4.0, dev-regression-<7자리 커밋 해시> 사전 릴리스.
- 정식 준비 시 [CHANGELOG.md](CHANGELOG.md)에 해당 버전의 `## vX.Y.Z` 절을 작성한다. 워크플로가 본문 아래에 업데이트 검증 정보를 추가한다. 내용이 없거나 중복된 업데이트 정보가 있으면 게시를 중단한다.
- main: 커밋 제목이 정확히 Release vX.Y.Z 형식일 때만 정식 Naify.exe 및 정식 릴리스 게시. 일반 main push는 정식 릴리스를 게시하지 않으며 현재 워크플로상 개발 릴리스 게시 대상도 아니다.
- feature/favorite-filter: CI 빌드 대상, 릴리스 게시 대상 아님.
- 전체 단위 회귀 테스트, 데스크톱·모바일 Chromium 스모크 테스트 및 본체 EXE 빌드 수행. EXE 업데이트 통합 테스트는 정식 빌드에서 항상 실행하고, 개발 push에서는 변경 파일이 web/ 또는 README.md에만 해당하면 생략 가능.
- CI는 Manager CSS/ES 모듈 참조에 내용 기반 리비전을 적용하고 6개 해상도·4개 탭의 렌더링 결과를 별도 산출물로 보관한다. `refactor:` 커밋은 검증 및 빌드만 수행하고 개발 릴리스 게시를 생략한다.
- CI는 pip 캐시를 사용하고 튜토리얼 이미지 자산을 최대 960픽셀, WebP Q85로 준비한다. Actions 빌드 산출물은 30일 보관.
- 배포 메타데이터에 빌드 번호, 커밋, 크기, SHA-256 포함. 정식 릴리스 덮어쓰기 금지.
- 배포 전 Windows에서 직접 실행, 이미지 생성, 안전 종료를 확인한다. 정식 배포는 사용자 승인 후에만 진행한다.

코드 및 문서 변경 후 diff와 테스트 결과를 검토한다. 문서만 변경하고 자동 개발 빌드를 원하지 않을 때는 커밋 제목에 [skip ci]를 사용한다. 이 경우 해당 커밋의 CI 검증 및 릴리스는 생성되지 않는다.

브라우저 스모크 테스트는 Windows 캐시 fixture에서 모의 생성·재생성 및 SSE 연결 복구 검증도 수행한다. 실제 NovelAI 호출은 하지 않는다.
