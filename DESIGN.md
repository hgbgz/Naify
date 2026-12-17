# Naify Frontend Design Guidelines

## 1. 디자인 철학
- 실용적인 이미지 생성·서버 관리 도구. 기존 VS Code 계열 다크 테마 유지.
- 정보 전달력, 편의성, 일관성 우선. 신규 UI를 기존 디자인에 맞춤.
- 동일 역할의 컴포넌트는 동일 외형과 동작 유지.

## 2. 기존 컴포넌트 우선
- 구현 전 web/index.html, web/js/components/, web/styles/ 관련 코드 및 ARCHITECTURE.md 확인.
- 기존 공통 컴포넌트 → 공통 컴포넌트 확장 → 기존 토큰을 이용한 신규 공통 컴포넌트 순으로 검토. 동일 역할의 UI 구조 독자 구현 금지.
- 동일 기능별 독립 스타일 반복 금지. 독립 디자인은 기존 방식으로 불가능한 경우에만 허용.

## 3. 디자인 토큰
web/styles/tokens.css의 :root 토큰을 사용한다.
- 배경: --bg-main, --bg-card, --bg-input, --bg-button, --bg-hover.
- 텍스트: --text-primary, --text-secondary.
- 강조: --accent-primary, --accent-secondary, --accent-hover.
- 상태: --color-success, --color-error, --color-warning, --color-favorite.
- 생성 상태: --bg-active-generation, --color-generation-fill.
- 테두리: --border-color, --control-border.
- 모서리: --radius-card, --radius-control.
- 간격 및 크기: --card-padding, --section-gap, --control-height, --text-small.
- 모션: --motion-fast, --motion-normal, --motion-slide, --motion-ease.
기존 의미의 색상과 수치를 하드코딩하지 않는다. 공통 사용이 필요한 경우에만 새 토큰 추가.

## 4. 프레임과 카드
- 일반 프레임은 data-frame 및 공통 Frame 헤더 템플릿 사용. 신규 카드 헤더 직접 구현 금지. 기존 .settings-card, .card-heading은 컴포넌트가 부여.
- 설정 행은 .aligned-fields 및 .settings-fields, 좁은 카드의 밀집 배치는 .compact-fields 사용. 일반·테스트 이미지 생성 설정 접기 시 공통 generation-summary 및 syncGenerationSummary 사용. 현재 입력 해상도·단계·샘플러 표시.
- 프레임 헤더는 data-frame-variant="default|compact|wrap", data-frame-spacing="normal|flush"의 공통 변형만 사용. 기능별 헤더 크기·간격 독자 정의 금지. 동일 계층의 여백, 테두리, 모서리, 제목 통일. 불필요한 카드 중첩 금지.
- 비활성 카드의 어두운 배경 허용. 재활성화 컨트롤은 가독성 유지.

## 5. 접기 및 펼치기
- .disclosure-button의 배경 없는 제목, SVG 화살표 및 회전 사용.
- aria-expanded, aria-controls 지정. 접힌 상태의 불필요한 내부 여백 제거.
- 접기와 비활성화 구분, 입력 보존. 일반 프롬프트 설정의 화면 방향별 동작 유지. 일반·테스트 이미지 생성 설정은 모든 화면에서 접기 가능하며 사용자 선택 유지. 좁은 테스트 화면의 초기 접힘 유지.

## 6. 버튼
- 기본 실행 버튼은 data-button="primary", 보조·위험 버튼은 secondary·danger 선언 사용. 동적 버튼은 createButton 사용. 아이콘은 data-icon 선언 및 공통 SVG 생성기 사용. 탭·접기·이미지 링크 등 역할 특화 컨트롤은 해당 컴포넌트 규칙 적용.
- 같은 계층의 버튼 높이, 글자 크기 및 여백 통일. 색상만으로 상태 구분 금지.
- 썸네일 버튼은 공통 cache-action-button 크기 및 secondary/danger 유형 사용. 삭제는 danger. 조작 배치는 공통 equal/text-icon 레이아웃 사용. 독자적인 버튼 디자인 지양.

## 7. 입력 컨트롤
- 기본 HTML 입력과 공통 스타일 우선. 일반 설정은 좌측 라벨, 우측 입력. 일반·테스트 생성 입력은 generation-fields-template 단일 정의 사용.
- 관련 입력은 한 행에 배치하고 좁은 화면에서 재배치.
- 숫자 범위 및 간격 min/max/step 명시. .range-number-controls의 슬라이더와 수치 입력 양방향 동기화.
- aria-invalid 및 오류 색상 사용, 서버 검증 유지. 임의 값 초기화 금지.

## 8. 토글 및 상태
- .state-switch 및 role="switch", aria-checked 사용. 활성 상태 기존 강조 색상.
- 표시 상태와 실제 설정 일치. 비활성화 시 값 보존.
- 일시적 조작 제한과 기능 비활성화 구분.
- .cache-meter, syncCacheMeter 및 formatCacheUsage로 단위·소수점·퍼센트·조회 실패 표시 통일. 일반·테스트 갤러리의 새로고침·전체 삭제는 단일 cache-toolbar-template 사용.

## 9. 아이콘
- SVG, currentColor, 기존 크기 및 선 굵기 사용. 기존 SVG 및 아이콘 생성 함수 재사용.
- 조작 아이콘으로 이모지·문자 기호 사용 지양. 아이콘 전용 버튼 aria-label 지정.

## 10. 안내문 및 툴팁
- 상시 필요하지 않은 안내는 .help-icon, .tooltip 및 data-tooltip 공통 동작 활용.
- 호버, 키보드 포커스, 터치 접근 지원.
- 짧고 명확한 문구, 의미별 공통 색상, 중복 설명 배제.
- 기존 상태 메시지 처리 함수 사용. 성공·경고·오류·중립은 호출자가 명시하며 문구 기반 색상 추론 금지.

## 11. 모달
- 기존 dialog 및 공통 스타일 사용. 바깥 클릭은 X/취소와 동일 경로.
- 내부 시작 드래그 제외, 신규 닫기 버튼 data-dialog-dismiss 지정.
- 이미지 상세는 공통 ImageViewer 사용. 헤더에 현재 위치, 이미지 좌우 30%의 투명 탐색 영역과 클릭 동작 없는 중앙 40%, 항상 표시되는 오버레이 화살표 및 호버한 방향에만 부드러운 어두운 그라디언트(최대 28%), 방향키 및 가로 스와이프, 목록 끝에서 순환. 개별 삭제 성공 시 다음 이미지 우선, 마지막이면 이전 이미지로 이동, 목록이 비면 닫기. 삭제 실패 또는 다른 이미지로 이미 이동한 경우 현재 선택 유지. 세로 스크롤과 핀치 확대 보존. 짧은 방향 전환 및 모션 감소 설정 준수.
- 반복 작업에 불필요한 확인창 금지, 데이터 손실 위험 작업 명시적 확인.

## 12. 반응형
- 기존 미디어 쿼리 및 레이아웃 우선. 데스크톱·모바일 모두 검증.
- 가로 스크롤, 입력 잘림, 버튼 겹침 방지. 좁은 화면에서 기능 유지하며 재배치.
- 별도 모바일 디자인 체계 구축 금지. 상단 대시보드와 탭 바 고정 유지.
- 탭 본문 스크롤바는 숨기되 휠·터치 스크롤 유지. 이미지 관리의 일반 썸네일 목록에만 독립적인 가시 스크롤바 적용. 용량 표시·관리 버튼은 스크롤 영역 밖에 유지. 일반·테스트 갤러리는 전체 이미지 수만큼 동일 크기 슬롯을 먼저 만들고 화면 주변 이미지 요청만 시작. 더 보기 버튼 사용 금지.

## 13. 애니메이션
- 공통 모션 토큰 사용. 같은 동작에는 같은 애니메이션.
- 조작을 지연시키는 장식적 모션 금지. prefers-reduced-motion 유지.

## 14. 상태 및 저장
- 기존 저장·되돌리기·변경 개수 체계에 신규 설정 연동.
- 미저장 설정 임의 서버 반영 금지. 프리셋 전환·복원·테스트 설정 동기화.
- 일반/테스트 독립성, 탭 입력 및 SSE 연결 유지.
- 공통 탭 선택과 키보드 탐색은 TabGroup 사용. Gallery 인스턴스가 슬롯과 Observer 관리.

## 15. 검증
- 기존 클래스 및 토큰 재사용, 주변 카드와 제목·여백·입력·버튼의 일관성 확인.
- 데스크톱·모바일, 호버·포커스·활성·비활성·접기·입력값 보존 확인.
- 저장·되돌리기·프리셋 전환·기존 기능 충돌·JavaScript 오류 확인.
- 자동화 테스트만으로 디자인 검증 완료 판단 금지. 실제 렌더링 확인 및 미확인 사항 명시.

## 16. 기존 UI 보호
- 요청 범위 밖 디자인 변경 및 임의 재설계 금지.
- 신규 UI를 기존 디자인에 맞추고 공통 컴포넌트 변경 시 모든 사용 화면 영향 검토.
- 디자인 규칙 변경은 사용자 승인 후 반영.
