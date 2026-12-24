# Naify Manager Architecture

## 계약
FastAPI와 Vanilla JS ES Modules, HTML Template 사용. 배포와 검증 절차는 [기여 안내](CONTRIBUTING.md) 참조.

## 계층
- manager.js: 의존성 조립 및 초기화 전용.
- js/core/: DOM 조회 도우미, HTTP 오류 처리 및 SSE 연결.
- js/components/: 표준 구조, UI 동작, 관찰 자원. 서버 API 직접 호출 금지.
- js/features/: 기능별 상태·통신. 서로의 내부 상태 직접 수정 및 순환 import 금지.
- styles/: tokens, base, components, layout, responsive. 공통 컴포넌트 외형은 기능별로 재정의하지 않음.

## 현재 구현
Frame 선언(data-frame, data-frame-heading, data-frame-title)은 단일 header template으로 마운트. 기존 ID와 입력 노드 유지. Field 선언은 공통 field-template 사용. 일반/테스트 가중치는 단일 weight-card-template 사용, test- 접두사로 독립 상태 유지. setFrameExpanded로 aria-expanded와 콘텐츠 표시 동기화. Gallery는 각 인스턴스가 슬롯·Observer를 소유하며 콜백으로 기능에 연결. TabGroup은 일반/테스트 프롬프트와 상단 탭의 키보드 탐색을 공통 처리. Updater는 private 상태와 공개 check/install/restarting 사용. 단순 유틸리티·모달·아이콘·피드백 함수 별도 모듈.

## 설정 화면 마이그레이션
SettingsManager가 프리셋 및 저장의 결합된 트랜잭션, 저장 스냅샷, 변경 상태를 소유. 외부 읽기는 복사본, 수정은 공개 메서드. API 키 작업 분리. 공통 가중치 컨트롤 및 StatusFeedback 분리.

## 캐시 및 테스트 마이그레이션
일반 캐시와 테스트 생성은 각각 클로저 기반 상태 소유자(createCacheManager/createTestManager)로 분리. 외부에는 동결한 명시적 인터페이스만 제공. Gallery와 Favorites는 별도 인스턴스로 독립 관리. 즐겨찾기 서버 요청은 features/favorites.js에서 처리. 공통 상태는 주입된 조회 콜백으로 읽음.

## 실시간 통신 및 화면 마이그레이션
Connection은 SSE 연결·타임아웃·페이지 생명주기만 관리하고 DOM을 직접 조작하지 않는다. Queue는 대기열 스냅샷·취소·진행 타이머를 소유하고 외부 조회에는 동결된 스냅샷을 반환한다. Logs, Dashboard, Tutorial, ServerStatus는 각각 독립적인 클로저 상태 소유자. manager.js는 인스턴스 조립, 명시적인 콜백 연결 및 시작만 담당한다. 페이지 이탈 및 BFCache 복귀 시 연결과 폴링 타이머를 정리·복원한다.

## 공통 UI 선언
일반·테스트 생성 설정은 generation-fields-template에서 복제하고 ID 접두사로 상태를 구분한다. 버튼의 data-button 유형 및 data-icon은 mountControls에서 적용하며 동적 조작 버튼은 createButton 사용. 도움말은 data-tooltip 선언 사용. 구조 테스트로 로컬 모듈 경로, 계층 경계, 순환 의존성 및 템플릿 계약을 검증한다. 6개 화면 크기의 4개 탭 렌더링을 CI 산출물로 보관한다.

## 레거시 정리 및 빌드 자산
동적 이미지 버튼과 즐겨찾기 버튼도 공통 생성기를 사용한다. 설정 저장 단축키는 SettingsManager 소유. 프론트엔드 구성 요소에서 직접 fetch 호출 금지. 빌드 시 scripts/stamp_manager_assets.py로 HTML과 ES 모듈 참조에 동일한 내용 기반 버전을 반영한다. 소스 실행은 기존 정적 파일 제공 및 HTTP 재검증 사용.

## 동시 편집과 연결 복구

- GET /config의 ETag는 활성 프리셋 이름과 저장된 설정 전체를 반영한다. X-Naify-Preset은 URL 인코딩한 이름이며 목록과의 일치 여부를 확인한다. PUT /config는 같은 잠금 안에서 If-Match를 비교하고 저장한다. 누락 또는 불일치 시 409로 거부한다.
- SettingsManager는 충돌과 응답 유실 시 화면의 초안을 유지한다. 서버 설정을 다시 불러오기 전 사용자 확인을 받는다.
- SSE의 instance 이벤트가 로그보다 먼저 서버 인스턴스를 알린다. Logs는 인스턴스가 바뀔 때만 중복 제거 기준을 초기화한다. 서버가 모바일 환경이면 /server/status의 manual_shutdown이 true이며 탭 연결 종료로 서버를 중단하지 않는다. PC에서 마지막 탭의 종료 신호는 0.8초, 예기치 않은 연결 단절은 8초의 유예 시간을 사용한다.
- 일반·테스트 캐시의 변경 번호는 캐시 잠금 안에서 갱신한다. Queue가 cache_revision과 test_cache_revision을 비교해 필요한 목록만 갱신한다.

## 컴포넌트별 상태

Queue 스냅샷은 수신 시 한 번 동결하고 동일한 읽기 전용 참조 제공. 프레임은 상태 없는 마운트 함수와 공통 헤더 변형. 아이콘 이름 오류는 즉시 검출.
Gallery는 기존 슬롯을 유지하고 populateThumbnail으로 일반·테스트 썸네일 구성. live-preview는 일반 생성 카드 및 프리뷰 자원, test-result는 테스트 결과 자원을 독립 소유.

모의 생성 브라우저 회귀는 NovelAI 호출 없이 다중 테스트 생성, 지연 프리뷰, 일반 재생성 탭 전환 및 SSE 연결 복구를 검증. HTML 속성 파싱 및 정적 import 검사 범위 확대. CSS 내부 import에도 동일 자산 리비전 적용.

ImageViewer는 일반·테스트 상세의 순환 탐색, 포인터 제스처 및 이미지 전환 자원을 공통 관리. 각 Feature는 현재 필터·정렬 목록 및 선택 ID를 제공하고 최신 이미지가 준비된 후 상세 정보와 조작 대상을 함께 갱신.

일반·테스트 이미지 생성 설정의 접기 요약은 fields.js의 syncGenerationSummary와 공통 generation-summary 스타일 사용. 각 화면의 접기 상태 소유권 유지, 생성 설정은 모든 화면에서 접기 가능. 테스트 좁은 화면 초기 접힘 유지.

일관성 후속 리뷰 반영: 공통 GENERATION_IDS, validGeneration, setFieldValue, collectGeneration 및 setGenerationExpanded 사용. 캐시 툴바는 단일 템플릿, 용량 문자열은 formatCacheUsage, 상태 심각도는 호출자가 명시. 일반·테스트 프리뷰의 Blob 디코딩과 객체 URL 소유권 이전은 decodeImageBlob으로 통합. 테스트 이미지 상세의 작업 대상과 선택 시점 분리, 삭제 성공 시 목록 즉시 반영, 외부 삭제 경고 및 필터 외 결과 열기 시 전체 목록으로 전환. 모의 브라우저 회귀와 실제 계산 스타일 비교 추가.

## NovelAI 이미지 설정 가져오기

`core/naify_novelai_metadata.py`는 공식 NovelAI PNG 텍스트, WebP EXIF UserComment 및 stealth_pngcomp 알파 메타데이터를 부분 생성 옵션으로 변환한다. Naify XPComment/재생성 파서와 분리하며 읽기 전용 `POST /novelai/metadata`는 Manager Origin 및 작업 헤더, 파일 크기 제한을 적용한다. `features/novelai-import.js`는 활성 탭별 파일 선택·드롭·붙여넣기와 진행 상태를 관리하고 탭 이탈/편집 불가 시 요청을 취소한다. SettingsManager와 TestManager의 공개 메서드가 각자의 미저장 입력에 반영하며 캐시 및 설정 파일 변경을 수행하지 않는다.

테스트의 단축 Markdown 예시는 공통/캐릭터 슬롯만 태그 단위로 정리해 공백을 언더바로 바꾸고 마지막 빈 슬롯을 생략한다. 기존 주소 복구 및 URL 특수문자 인코딩을 유지한다. 일반·테스트 프롬프트의 실제 줄바꿈 높이는 fields.js의 resizeTextarea로 공통 계산하며 TestManager는 입력·불러오기·가시성·너비 변화에 맞춰 동기화한다.
