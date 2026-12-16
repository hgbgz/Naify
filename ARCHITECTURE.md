# Naify Manager Architecture

## 계약
백엔드 Python, HTTP/SSE 계약, 데이터 형식 유지. Vanilla JS ES Modules와 HTML Template 사용. 기존 regression-check에서 단계별 검증, 최종 목표 v1.4.0 dev. 미완료 단계의 개발 EXE 배포 금지.

## 계층
- manager.js: 의존성 조립 및 초기화가 최종 목표. 마이그레이션 중 기존 기능 로직 잔존 허용.
- js/core/: DOM 조회 도우미와 HTTP 오류 처리. 향후 서버 연결 관리.
- js/components/: 표준 구조, UI 동작, 관찰 자원. 서버 API 직접 호출 금지.
- js/features/: 기능별 상태·통신. 서로의 내부 상태 직접 수정 및 순환 import 금지.
- styles/: tokens, base, components, layout, responsive. 공통 컴포넌트 외형은 기능별로 재정의하지 않음.

## 현재 구현
Frame 선언(data-frame, data-frame-heading, data-frame-title)은 단일 header template으로 마운트. 기존 ID와 입력 노드 유지. Field 선언은 공통 field-template 사용. 일반/테스트 가중치는 단일 weight-card-template 사용, test- 접두사로 독립 상태 유지. Frame.setExpanded로 aria-expanded와 콘텐츠 표시 동기화. Gallery는 각 인스턴스가 슬롯·Observer를 소유하며 콜백으로 기능에 연결. TabGroup은 일반/테스트 프롬프트와 상단 탭의 키보드 탐색을 공통 처리. Updater는 private 상태와 공개 check/install/restarting 사용. 단순 유틸리티·모달·아이콘·피드백 함수 별도 모듈.

## 설정 화면 마이그레이션
SettingsManager가 프리셋 및 저장의 결합된 트랜잭션, 저장 스냅샷, 변경 상태를 소유. 외부 읽기는 복사본, 수정은 공개 메서드. API 키 작업 분리. 공통 가중치 컨트롤 및 StatusFeedback 분리.

## 캐시 및 테스트 마이그레이션
일반 캐시와 테스트 생성은 각각 클로저 기반 상태 소유자(createCacheManager/createTestManager)로 분리. 외부에는 동결한 명시적 인터페이스만 제공. Gallery와 Favorites는 별도 인스턴스로 독립 관리. 공통 상태는 주입된 조회 콜백으로 읽음.

## 실시간 통신 및 화면 마이그레이션
Connection은 SSE 연결·타임아웃·페이지 생명주기만 관리하고 DOM을 직접 조작하지 않는다. Queue는 대기열 스냅샷·취소·진행 타이머를 소유하고 외부 조회에는 복사본을 반환한다. Logs, Dashboard, Tutorial, ServerStatus는 각각 독립적인 클로저 상태 소유자. manager.js는 인스턴스 조립, 명시적인 콜백 연결 및 시작만 담당한다. 페이지 이탈 및 BFCache 복귀 시 연결과 폴링 타이머를 정리·복원한다.

## 공통 UI 선언
일반·테스트 생성 설정은 generation-fields-template에서 복제하고 ID 접두사로 상태를 구분한다. 버튼의 data-button 유형 및 data-icon은 mountControls에서 적용하며 동적 조작 버튼은 createButton 사용. 도움말은 data-tooltip 선언 사용. 구조 테스트로 로컬 모듈 경로, 계층 경계, 순환 의존성 및 템플릿 계약을 검증한다. 6개 화면 크기의 4개 탭 렌더링을 CI 산출물로 보관한다.

## 남은 검증
모든 버튼·입력·툴팁의 공통 구조 적용 범위, 시각 기준선 비교 및 패키징 실행 검증. 검증 완료 전 전체 완료로 취급하지 않는다.

## 검증
기준 a5be179 빌드 #17 성공. 기존 Python/Chromium 검증 유지. 구조 검사 및 렌더링 비교 추가, 백엔드 diff 금지. 모든 단계 통과 후 버전 메타데이터 v1.4.0 적용 및 배포.
