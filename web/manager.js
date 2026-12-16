import { createCacheManager } from "./js/features/cache.js";
import { createTestManager } from "./js/features/test.js";
import { SettingsManager, presetRequest } from "./js/features/settings.js";
import { loadApiKeyStatus, saveApiKey, setApiKeyExpanded } from "./js/features/api-key.js";
import { initializeWeightCard } from "./js/components/controls.js";
import { getInput } from "./js/core/utils.js";
import { getResponseError } from "./js/core/api.js";
import { createCacheActionIcon } from "./js/components/icons.js";
import { StatusFeedback, setStatus } from "./js/components/feedback.js";
import { askAction, initializeActionDialog, initializeDialogDismissal } from "./js/components/dialog.js";
import { mountFields } from "./js/components/fields.js";
import { TabGroup } from "./js/components/tabs.js";
import { Frame, mountFrames } from "./js/components/frame.js";
import { Updater } from "./js/features/updater.js";

// 01. 공통 도우미 및 설정 입력.
// 서버와 동일한 해상도 제한 및 마지막 변경 축.

function initializeTutorial() {
    const bubble = getInput("tutorial-dialog");
    const ring = getInput("tour-ring");
    const prompt = getInput("tutorial-prompt");
    const base = getInput("base_prompt");
    const keyStatus = getInput("api-key-status");
    const launcher = getInput("tutorial-open");
    const next = getInput("tutorial-next");
    const titles = ["NovelAI API 키 등록", "기본 그림체 작성", "크랙에 출력 규칙 붙여넣기", "크랙에서 첫 그림 받기"];
    tutorialPromptTemplate = prompt.value;
    applyImageOrigin();
    let step = -1, target, copied, saving, wasCollapsed, wasKeyOpen, wasPromptCollapsed;
    let opened = false;
    let frame = 0;

    function position() {
        if (step < 0) return;
        const rect = target.getBoundingClientRect();
        const viewport = window.visualViewport;
        const top = viewport?.offsetTop || 0;
        const bottom = top + (viewport?.height || innerHeight);
        const width = document.documentElement.clientWidth;
        const clip = target.closest(".dashboard-content, #dashboard-overview")?.getBoundingClientRect();
        const y = Math.max(top, rect.top - 3, clip?.top ?? top);
        const end = Math.min(bottom, rect.bottom + 3, clip?.bottom ?? bottom);
        Object.assign(ring.style, {top: y + "px", left: rect.left - 3 + "px",
            width: rect.width + 6 + "px", height: Math.max(0, end - y) + "px"});
        const w = bubble.offsetWidth;
        const side = rect.right + w + 24 < width;
        const above = y - top, below = bottom - end;
        const space = side ? bottom - top : Math.max(above, below);
        bubble.style.maxHeight = Math.max(100, space - 24) + "px";
        const h = bubble.offsetHeight;
        const x = side ? rect.right + 12 : Math.min(rect.left + 16, width - w - 12);
        const desiredY = side ? y : above >= below ? y - h - 12 : end + 12;
        bubble.style.left = Math.max(12, x) + "px";
        bubble.style.top = Math.max(top + 8, Math.min(desiredY, bottom - h - 8)) + "px";
        const pointer = getInput("tour-pointer");
        const box = bubble.getBoundingClientRect();
        const aboveTarget = box.bottom <= y;
        pointer.hidden = !side && !aboveTarget && box.top < end;
        pointer.style.left = (side ? box.left : Math.min(box.right - 16, Math.max(box.left + 16, rect.left + rect.width / 2))) - 5 + "px";
        pointer.style.top = (side ? Math.max(box.top + 12, Math.min(box.bottom - 12, (y + end) / 2))
            : aboveTarget ? box.bottom : box.top) - 5 + "px";
    }
    function reposition() {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(position);
    }
    const observer = new ResizeObserver(reposition);
    function render(scroll = false) {
        if (step < 0) return;
        const valid = keyStatus.classList.contains("status-success");
        const messages = [
            valid ? "API 키가 연결되어 있어요." : "복사한 키를 아래에 붙여넣고 ‘API 키 변경’을 누르세요.",
            saving ? "바꾼 그림체를 적용하려면 강조된 ‘설정 저장’을 누르세요." :
                "모든 장면에 공통으로 적용할 그림체를 설정하세요. 예시를 누르면 새 프리셋이 만들어져요.",
            copied ? "크랙 대화방의 유저노트 또는 대화 프로필 정보란 한 곳에 붙여넣고 저장하세요." :
                "출력 규칙을 복사해 크랙이 대화 속 장면을 요청할 수 있게 해주세요.",
            "Naify 탭을 열어 둔 채 크랙으로 돌아가세요. 출력 규칙을 넣은 유저노트나 대화 프로필을 활성화하고 평소처럼 대화하면, 장면에 맞는 이미지가 생성돼 답변에 표시돼요."
        ];
        target = [valid ? keyStatus : keyStatus.parentElement, saving ? getInput("save-button") : base,
            getInput("tutorial-copy"), getInput("generation-queue-title").parentElement][step];
        getInput("tour-title").textContent = titles[step];
        getInput("tour-message").textContent = messages[step];
        getInput("tutorial-counter").textContent = (step + 1) + " / 4";
        getInput("tour-key-help").hidden = step !== 0 || valid;
        getInput("tour-styles").hidden = step !== 1 || saving;
        getInput("tour-placement").hidden = step !== 2;
        getInput("tour-trouble").hidden = step !== 3;
        getInput("tutorial-prev").hidden = step === 0;
        next.disabled = step === 2 && !copied;
        next.textContent = step === 3 ? "그림을 받았어요" : step === 2 ? "붙여넣었어요" : "다음";
        observer.disconnect();
        observer.observe(target);
        observer.observe(bubble);
        if (scroll) target.scrollIntoView({block: "center", behavior: "instant"});
        position();
    }
    function go(index) {
        step = index;
        saving = false;
        selectTab("settings");
        setDashboardCollapsed(step === 3 ? false : wasCollapsed);
        if (step === 0) setApiKeyExpanded(true);
        if (step === 1) {
            collapsedSettings.delete("prompt");
            syncSettingsCollapse();
            selectPromptTab("base");
        }
        render(true);
        bubble.scrollTop = 0;
        getInput("tour-title").focus({preventScroll: true});
    }
    function close(completed) {
        step = -1;
        bubble.hidden = ring.hidden = getInput("tour-pointer").hidden = true;
        observer.disconnect();
        setApiKeyExpanded(wasKeyOpen);
        if (wasPromptCollapsed) collapsedSettings.add("prompt");
        syncSettingsCollapse();
        setDashboardCollapsed(wasCollapsed);
        launcher.focus();
        if (completed) {
            getInput("tour-hint").hidden = false;
            setTimeout(() => { getInput("tour-hint").hidden = true; }, 5000);
        }
    }
    function open() {
        if (step >= 0) return;
        opened = true;
        wasCollapsed = getInput("dashboard-overview").hidden;
        wasKeyOpen = !getInput("api-key-fields").hidden;
        wasPromptCollapsed = collapsedSettings.has("prompt");
        copied = false;
        getInput("tour-example-status").textContent = "";
        prompt.hidden = true;
        bubble.querySelectorAll("details").forEach(el => { el.open = false; });
        bubble.hidden = ring.hidden = false;
        go(0);
        fetch("/tutorial/seen", {method: "POST"}).catch(console.error);
    }
    launcher.addEventListener("click", open);
    getInput("tutorial-prev").onclick = () => go(step - 1);
    getInput("tutorial-skip").onclick = () => close(false);
    next.onclick = () => {
        if (step === 3) return close(true);
        if (step === 1 && settings.savedFields && base.value !== settings.savedFields.base_prompt) {
            saving = true;
            render(true);
            getInput("save-button").focus();
            return;
        }
        go(step + 1);
    };
    getInput("tour-example").onclick = async () => {
        const status = getInput("tour-example-status");
        if (settings.busy || !settings.ready) {
            status.textContent = "설정을 불러온 뒤 다시 눌러 주세요.";
            return;
        }
        if (settings.countChangedFields()) {
            status.textContent = "편집 중인 설정이 있어요. 먼저 저장한 뒤 새 프리셋을 만들어 주세요.";
            saving = true;
            render(true);
            getInput("tour-message").textContent = status.textContent;
            return;
        }
        const button = getInput("tour-example");
        button.disabled = true;
        settings.setBusy(true);
        try {
            const result = await presetRequest("/presets/example", "POST");
            const refreshed = await settings.refresh();
            status.textContent = result.name + (refreshed ? " 프리셋을 만들고 적용했어요." : " 생성 완료 · 설정을 다시 불러와 주세요.");
        } catch (error) {
            status.textContent = "프리셋 생성 결과를 확인해 주세요. " + error.message;
            await settings.refresh();
        } finally {
            settings.setBusy(false);
            button.disabled = false;
            if (step === 1) render(true);
        }
    };
    base.addEventListener("input", () => { if (step === 1) render(); });
    new MutationObserver(() => { if (step === 0) render(); }).observe(keyStatus, {childList: true});
    new MutationObserver(() => {
        if (step === 1 && saving && settings.savedFields?.base_prompt === base.value) {
            saving = false;
            render(true);
        }
    }).observe(getInput("dirty-status"), {childList: true});
    getInput("tutorial-copy").onclick = async () => {
        try {
            await navigator.clipboard.writeText(prompt.value);
            if (step !== 2) {
                getInput("rules-manual").hidden = true;
                showTemporaryStatus(getInput("rules-status"), "출력 규칙을 복사했어요.");
                return;
            }
            copied = true;
            render();
        } catch {
            if (step !== 2) {
                const manual = getInput("rules-manual");
                manual.hidden = false;
                manual.value = prompt.value;
                manual.focus();
                manual.select();
                getInput("rules-status").textContent = "선택된 출력 규칙을 직접 복사하세요.";
                return;
            }
            prompt.hidden = false;
            prompt.focus();
            prompt.select();
            getInput("tour-message").textContent = "선택된 규칙을 직접 복사해 크랙 유저노트나 대화 프로필에 붙여넣고 저장하세요.";
        }
    };
    prompt.oncopy = () => { copied = true; render(); };
    getInput("tour-location").onchange = event => {
        const img = getInput("tour-location-image");
        img.src = "/static/tutorial/" + event.target.value + ".webp";
        img.alt = event.target.selectedOptions[0].text + "에 출력 규칙을 붙여넣은 예시";
    };
    function allowed(node) { return bubble.contains(node) || target.contains(node); }
    document.addEventListener("click", event => {
        if (step >= 0 && !allowed(event.target)) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
    document.addEventListener("focusin", event => {
        if (step >= 0 && !allowed(event.target)) getInput("tour-title").focus({preventScroll: true});
    });
    document.addEventListener("keydown", event => {
        if (step < 0) return;
        if (event.key === "Escape") close(false);
        if (event.key !== "Tab") return;
        const controls = [target, ...target.querySelectorAll("button,input,textarea"), ...bubble.querySelectorAll("button,a,summary,select,textarea")].filter(el =>
            el.matches("button,input,textarea,a,summary,select") && !el.disabled && el.getClientRects().length);
        let index = controls.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1);
        event.preventDefault();
        controls[(index + controls.length) % controls.length]?.focus();
    });
    document.addEventListener("scroll", () => { if (step >= 0) reposition(); }, true);
    window.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("scroll", reposition);
    async function firstVisit() {
        const response = await fetch("/tutorial/status", {cache: "no-store"});
        if (response.ok && !(await response.json()).seen && !opened) open();
    }
    firstVisit().catch(console.error);
}

// 02. 대시보드 및 프리셋 관리.
const TAB_NAMES = ["settings", "cache", "logs", "test"];
const dashboardTabs = new TabGroup(TAB_NAMES, "tab-", "panel-");
let currentTab = "settings";
const DASHBOARD_COLLAPSED_KEY = "naify-dashboard-collapsed";

/** 상단 대시보드 표시 및 접기 버튼의 접근성 상태 반영. */
function setDashboardCollapsed(collapsed) {
    const overview = getInput("dashboard-overview");
    const button = getInput("dashboard-toggle");
    overview.hidden = collapsed;
    button.setAttribute("aria-expanded", String(!collapsed));
    const label = collapsed ? "대시보드 펼치기" : "대시보드 접기";
    button.setAttribute("aria-label", label);
    button.title = label;
}

/** 기본 펼침 상태 및 브라우저 내 사용자 선택 보존. */
function initializeDashboard() {
    let collapsed = false;
    try {
        const saved = localStorage.getItem(DASHBOARD_COLLAPSED_KEY);
        if (saved === "true" || saved === "false") collapsed = saved === "true";
    } catch (error) {
        // 저장소 제한 환경의 기본 표시 유지.
    }
    setDashboardCollapsed(collapsed);
    getInput("dashboard-toggle").addEventListener("click", () => {
        collapsed = !collapsed;
        setDashboardCollapsed(collapsed);
        try {
            localStorage.setItem(DASHBOARD_COLLAPSED_KEY, String(collapsed));
        } catch (error) {
            // 저장소 제한 환경의 현재 화면 설정 유지.
        }
    });
}

/** Manager 연결을 유지하는 화면 내부 탭 전환. */
function selectTab(name, focus = false) {
    const previousIndex = TAB_NAMES.indexOf(currentTab);
    const nextIndex = TAB_NAMES.indexOf(name);
    if (nextIndex < 0) return;
    if (name === currentTab && !focus && name !== "settings") return;
    const direction = nextIndex - previousIndex;
    currentTab = name;
    dashboardTabs.select(name, focus, direction);
    if (name === "cache") cache.enter();
    else cache.leave(previousIndex === TAB_NAMES.indexOf("cache"));
    if (name === "settings") resizeVisiblePrompt();
    if (name === "test") test.enter();
    else if (previousIndex === TAB_NAMES.indexOf("test")) test.leave();
    settings.syncDirty();
    test.syncPlacement();
    if (direction !== 0) getInput("dashboard-content").scrollTop = 0;
    if (name === "logs" && getInput("log-autoscroll").checked) {
        const output = getInput("server-log-output");
        output.scrollTop = output.scrollHeight;
    }
}

/** 탭 키보드 탐색 및 클릭 이벤트 연결. */
function initializeTabs() {
    dashboardTabs.bind(selectTab);
}

// 세로 화면에서만 독립적인 설정 카드 접기 상태 유지.
const portraitSettingsQuery = window.matchMedia("(orientation: portrait)");
const collapsedSettings = new Set();

/** 화면 방향에 따른 설정 카드 표시 및 접근성 상태 동기화. */
function syncSettingsCollapse() {
    for (const name of ["prompt", "generation"]) {
        const button = getInput(name + "-toggle");
        const collapsed = portraitSettingsQuery.matches && collapsedSettings.has(name);
        Frame.setExpanded(button, !collapsed);
        button.closest(".collapsible-settings-card").classList.toggle("is-collapsed", collapsed);
    }
    resizeVisiblePrompt();
}

/** 모바일 카드 접기 및 화면 방향 전환 이벤트 연결. */
function initializeSettingsCollapse() {
    for (const name of ["prompt", "generation"]) {
        getInput(name + "-toggle").addEventListener("click", () => {
            if (!portraitSettingsQuery.matches) return;
            if (collapsedSettings.has(name)) collapsedSettings.delete(name);
            else collapsedSettings.add(name);
            syncSettingsCollapse();
        });
    }
    portraitSettingsQuery.addEventListener("change", syncSettingsCollapse);
    syncSettingsCollapse();
}

const PROMPT_TABS = ["base", "nega"];
const promptTabs = new Map(["", "test-"].map(prefix => [prefix, new TabGroup(PROMPT_TABS, prefix + "prompt-tab-", prefix + "prompt-panel-")]));
let currentPromptTab = "base";
let promptWidth = 0;

/** 표시 중인 프롬프트의 실제 줄바꿈 높이 반영. */
function resizeVisiblePrompt() {
    const textarea = getInput(currentPromptTab === "base" ? "base_prompt" : "negative_prompt");
    if (!textarea.clientWidth || !textarea.getClientRects().length) return;
    const style = getComputedStyle(textarea);
    const border = (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0);
    textarea.style.height = "0px";
    textarea.style.height = Math.ceil(textarea.scrollHeight + border) + "px";
}

/** 공통 프롬프트 탭의 선택 및 접근성 상태 반영. */
function syncPromptTabs(prefix, name, focus = false) {
    promptTabs.get(prefix).select(name, focus);
}

/** 일반 프롬프트 탭 선택 및 입력창 높이 반영. */
function selectPromptTab(name, focus = false) {
    currentPromptTab = name;
    syncPromptTabs("", name, focus);
    resizeVisiblePrompt();
}

/** 일반 및 테스트 프롬프트 탭의 공통 이벤트 연결. */
function bindPromptTabs(prefix, select) {
    promptTabs.get(prefix).bind(select);
}

/** 프롬프트 탭 탐색 및 가용 너비 변경 감시. */
function initializePromptTabs() {
    bindPromptTabs("", selectPromptTab);
    for (const id of ["base_prompt", "negative_prompt"]) {
        getInput(id).addEventListener("input", resizeVisiblePrompt);
    }
    const observer = new ResizeObserver(entries => {
        const width = entries[0].contentRect.width;
        if (width !== promptWidth) {
            promptWidth = width;
            if (width > 0) resizeVisiblePrompt();
        }
    });
    observer.observe(getInput("prompt-fields"));
}

// 07. 생성 요청 및 로그 영역 조작.
/** 현재 생성 작업을 제외한 대기 요청 취소. */
async function cancelPendingGenerationRequests() {
    if (cancelBusy || !queueConnected || updater.restarting || queueState.count === 0) return;
    const confirmed = await askAction("대기 요청 취소", "대기 중인 이미지 생성 요청을 모두 취소하시겠습니까?\n현재 생성 중인 이미지는 계속 처리됩니다.", {danger:true, confirm:"대기 취소"});
    if (!confirmed || cancelBusy || !queueConnected || updater.restarting || queueState.count === 0) return;

    const statusElement = getInput("cancel-pending-status");
    cancelBusy = true;
    syncCancelButton();

    try {
        const response = await fetch("/queue/cancel_pending", {
            method: "POST",
            headers: { "X-Naify-Action": "cancel-pending" }
        });

        if (!response.ok) {
            throw new Error(await getResponseError(response));
        }

        const result = await response.json();
        showTemporaryStatus(statusElement, `대기 요청 ${result.cancelled_count}건을 취소했습니다.`);
    } catch (error) {
        showTemporaryStatus(statusElement, `대기 요청 취소 결과 확인 실패: ${error.message}`);
        console.error("[Naify] 대기 요청 취소 실패:", error);
    } finally {
        cancelBusy = false;
        syncCancelButton();
    }
}

// 로그 영역 높이 조절 손잡이.
/** 포인터 이벤트 기반 로그 영역 높이 조절. */
function enableLogResize() {
    const output = getInput("server-log-output");
    const handle = getInput("server-log-resize");
    const container = output.parentElement;

    handle.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();

        const startY = event.clientY;
        const startHeight = container.offsetHeight;
        handle.setPointerCapture(event.pointerId);

        function onMove(moveEvent) {
            container.style.height = Math.max(160, startHeight + moveEvent.clientY - startY) + "px";
        }

        function onEnd() {
            handle.removeEventListener("pointermove", onMove);
            handle.removeEventListener("pointerup", onEnd);
            handle.removeEventListener("pointercancel", onEnd);
        }

        handle.addEventListener("pointermove", onMove);
        handle.addEventListener("pointerup", onEnd);
        handle.addEventListener("pointercancel", onEnd);
    });
}

// 08. 실제 대기열 상태 시각화.
let queueState = { active: null, waiting: [], count: 0, cache_revision: 0 };
const QUEUE_DISPLAY_LIMIT = 6;
let queueLayoutKey = null;
let queueConnected = false;
let cancelBusy = false;

/** 연결 상태와 대기 요청 존재 여부에 따른 취소 버튼 갱신. */
function syncCancelButton() {
    getInput("cancel-pending-button").disabled = cancelBusy || !queueConnected || updater.restarting || queueState.count === 0;
}

/** 서버의 생성 시작 시각을 기준으로 경과 시간 표시. */
function updateGenerationTimer() {
    if (!queueState.active || !queueConnected || document.hidden) return;
    const label = getInput("generation-queue-elapsed");
    if (!label) return;
    const elapsed = Math.max(0, Date.now() / 1000 - queueState.active.started_at);
    label.textContent = elapsed.toFixed(2) + "sec";
}

/** 현재 생성 작업과 실제 대기 요청의 슬롯 렌더링. */
function renderGenerationQueue() {
    const slots = getInput("generation-queue-slots");
    const summary = getInput("generation-queue-summary");
    const active = queueState.active;
    const count = Math.max(0, queueState.count);
    summary.textContent = active ? "생성 진행 중" : count ? "생성 대기" : "유휴 상태";
    getInput("overview-active").textContent = active ? "1" : "0";
    getInput("overview-active").classList.toggle("is-active", active !== null);
    getInput("overview-waiting").textContent = String(count);
    syncCancelButton();

    // 진행률 변경 시 동일한 DOM 유지 및 채움 애니메이션의 연속성 보장.
    const layoutKey = JSON.stringify([active?.id, active?.started_at, queueState.waiting]);
    if (layoutKey === queueLayoutKey) {
        if (active) {
            const running = slots.querySelector(".running");
            running.setAttribute("aria-valuenow", String(active.progress));
            running.querySelector(".generation-queue-fill").style.width = active.progress + "%";
        }
        updateGenerationTimer();
        return;
    }
    queueLayoutKey = layoutKey;

    const elements = [];
    if (active) {
        const running = document.createElement("div");
        running.className = "generation-queue-slot running";
        running.title = "생성 중: " + active.id;
        running.setAttribute("role", "progressbar");
        running.setAttribute("aria-valuemin", "0");
        running.setAttribute("aria-valuemax", "100");
        running.setAttribute("aria-valuenow", String(active.progress));
        running.setAttribute("aria-label", "이미지 " + active.id.slice(0, 6) + " 생성 진행률");
        const fill = document.createElement("div");
        fill.className = "generation-queue-fill";
        fill.style.width = active.progress + "%";
        const elapsed = document.createElement("span");
        elapsed.id = "generation-queue-elapsed";
        elapsed.className = "generation-queue-elapsed";
        running.append(fill, elapsed);
        elements.push(running);
    }

    const remainingSlots = Math.max(0, QUEUE_DISPLAY_LIMIT - elements.length);
    const visibleWaiting = Math.max(0, Math.min(count, count > remainingSlots ? remainingSlots - 1 : remainingSlots));
    for (let i = 0; i < visibleWaiting; i++) {
        const waiting = document.createElement("div");
        waiting.className = "generation-queue-slot waiting";
        const id = queueState.waiting[i] || "···";
        waiting.textContent = id.slice(0, 6);
        waiting.title = id === "···" ? "로그 기록 이전에 등록된 요청" : "대기 중: " + id;
        elements.push(waiting);
    }
    if (count > visibleWaiting) {
        const more = document.createElement("div");
        more.className = "generation-queue-slot waiting overflow";
        more.textContent = "+" + (count - visibleWaiting);
        elements.push(more);
    }
    if (!elements.length) {
        const empty = document.createElement("div");
        empty.className = "generation-queue-empty";
        empty.textContent = "대기 중인 이미지가 없습니다.";
        elements.push(empty);
    }
    slots.replaceChildren(...elements);
    updateGenerationTimer();
}

setInterval(updateGenerationTimer, 100);

// 09. SSE 연결 및 로그 전송.
let serverLogStream = null;
let managerTabId;
const CONNECTION_TIMEOUT_MS = 10000;
let connectionTimeout = null;
let lastRenderedId = 0;
let lastCacheRevision = null;

/** 현재 SSE 연결 종료. */
function closeServerLogs() {
    clearTimeout(connectionTimeout);
    connectionTimeout = null;
    if (serverLogStream !== null) {
        serverLogStream.close();
        serverLogStream = null;
    }
}

/** 서버 로그 문자열 표시 및 재연결 중복 제거. */
function renderServerLog(event) {
    const id = Number(event.lastEventId);
    if (Number.isSafeInteger(id) && id > 0 && id <= lastRenderedId) return;

    let message;
    try {
        message = JSON.parse(event.data);
    } catch (error) {
        console.error("[Naify] 잘못된 로그 데이터:", error);
        return;
    }

    const output = getInput("server-log-output");
    if (typeof message !== "string") return;
    const line = document.createElement("div");
    line.textContent = message;
    const category = classifyLog(message);
    line.dataset.category = category;
    line.className = "log-" + category;
    const filter = getInput("log-filter").value;
    line.hidden = filter !== "all" && filter !== category;
    output.appendChild(line);

    while (output.childElementCount > 300) {
        output.firstElementChild.remove();
    }

    if (Number.isSafeInteger(id) && id > 0) lastRenderedId = id;
    if (currentTab === "logs" && getInput("log-autoscroll").checked) output.scrollTop = output.scrollHeight;
}

/** 기존 로그 형식을 보존하는 메시지 유형 분류. */
function classifyLog(message) {
    const content = message.split(" | ").slice(1).join(" | ");
    let category = "server";
    if (/^Warning\b/i.test(content)) category = "warning";
    else if (/failed|error|invalid|timeout|NovelAI HTTP/i.test(content)) category = "error";
    else if (/^Generated\b|Cache hit|Config saved|API key saved/i.test(content)) category = "success";
    else if (/^Queued\b|^Generating\b|^Regenerate\b/i.test(content)) category = "generation";

    return category;
}

/** 필터 선택에 따른 기존 로그 표시 갱신. */
function applyLogFilter() {
    const filter = getInput("log-filter").value;
    const output = getInput("server-log-output");
    for (const line of output.children) line.hidden = filter !== "all" && line.dataset.category !== filter;
    if (getInput("log-autoscroll").checked) output.scrollTop = output.scrollHeight;
}

/** 현재 필터에 표시되는 로그 복사. */
async function copyVisibleLogs() {
    const lines = Array.from(getInput("server-log-output").children).filter(line => !line.hidden);
    try {
        await navigator.clipboard.writeText(lines.map(line => line.textContent).join("\n"));
        showTemporaryStatus(getInput("log-action-status"), "로그 복사 완료");
    } catch (error) {
        showTemporaryStatus(getInput("log-action-status"), "로그 복사 실패");
    }
}

/** SSE 대기열 스냅샷의 필수 자료형과 값 범위 확인. */
function isValidQueueSnapshot(snapshot) {
    const active = snapshot?.active;
    const validActive = active === null || (
        typeof active?.id === "string"
        && Number.isFinite(active.started_at)
        && Number.isFinite(active.progress)
        && active.progress >= 0 && active.progress <= 100
    );
    const valid = validActive && Array.isArray(snapshot?.waiting)
        && snapshot.waiting.every(id => typeof id === "string")
        && Number.isInteger(snapshot.count) && snapshot.count === snapshot.waiting.length
        && Number.isInteger(snapshot.cache_revision) && snapshot.cache_revision >= 0;

    return valid;
}

/** 구조화된 대기열 스냅샷 반영 및 캐시 변경 감지. */
function receiveQueueSnapshot(event) {
    let snapshot;
    try {
        snapshot = JSON.parse(event.data);
        if (!isValidQueueSnapshot(snapshot)) throw new Error("잘못된 대기열 응답");
    } catch (error) {
        console.error("[Naify] 잘못된 대기열 데이터:", error);
        return;
    }

    const previousActive = queueState.active;
    const reconnected = !queueConnected;
    queueConnected = true;
    queueState = snapshot;
    renderGenerationQueue();
    cache.syncLive();
    test.syncControls();
    test.syncProgress();
    if (reconnected) cache.syncControls();

    const finished = previousActive !== null && (snapshot.active === null ||
        previousActive.id !== snapshot.active.id || previousActive.started_at !== snapshot.active.started_at);
    if (finished || (lastCacheRevision !== null && snapshot.cache_revision !== lastCacheRevision)) {
        cache.refresh();
        if (currentTab === "test") test.refresh();
    }
    lastCacheRevision = snapshot.cache_revision;
}

/** 실시간 로그 및 대기열 상태 SSE 연결. */
function connectServerLogs() {
    if (updater.restarting) return;
    closeServerLogs();
    const status = getInput("log-connection-status");
    const help = getInput("connection-help");
    setStatus(status, "● 연결 중...");
    help.hidden = true;
    managerTabId = crypto.randomUUID();
    const stream = new EventSource("/logs/stream?tab=" + managerTabId);
    serverLogStream = stream;

    stream.onopen = () => {
        if (serverLogStream !== stream) return;
        clearTimeout(connectionTimeout);
        connectionTimeout = null;
        setStatus(status, "● 실행 중", "success");
        help.hidden = true;
        cache.refresh();
        if (currentTab === "test") test.refresh();

        // 최초 동기화 실패 또는 재연결 이후 설정 복구.
        if (!settings.ready && !settings.busy) {
            settings.setBusy(true);
            settings.refresh().finally(() => settings.setBusy(false));
        }
    };
    stream.onmessage = renderServerLog;
    stream.addEventListener("queue", receiveQueueSnapshot);
    stream.onerror = () => {
        if (serverLogStream !== stream) return;
        if (stream.readyState === EventSource.CLOSED) {
            clearTimeout(connectionTimeout);
            connectionTimeout = null;
            setStatus(status, "● 응답 없음", "error");
            help.hidden = false;
        } else if (connectionTimeout === null && help.hidden) {
            setStatus(status, "● 재연결 중...", "warning");
            connectionTimeout = setTimeout(() => {
                connectionTimeout = null;
                if (serverLogStream !== stream) return;
                setStatus(status, "● 응답 없음", "error");
                help.hidden = false;
            }, CONNECTION_TIMEOUT_MS);
        }
        queueConnected = false;
        test.syncControls();
        test.syncProgress();
        cache.disconnect();
        getInput("overview-active").textContent = "—";
        getInput("overview-active").classList.remove("is-active");
        getInput("overview-waiting").textContent = "—";
        getInput("generation-queue-summary").textContent = "마지막 상태";
        syncCancelButton();
    };
}

// 12. 서버 포트 상태 및 화면 초기화.
let imageOrigin = window.location.origin;
let tutorialPromptTemplate = "";
let portPollBusy = false;

/** 실제 바인딩 상태에 맞춘 복사 프롬프트 및 테스트 URL 갱신. */
function applyImageOrigin() {
    if (tutorialPromptTemplate) getInput("tutorial-prompt").value = tutorialPromptTemplate.replace("http://127.0.0.1/", imageOrigin + "/");
    test.updateUrl();
}

/** 80번 포트 복구 상태 조회 및 안전한 8000번 대체 주소 제공. */
async function refreshServerPort() {
    if (portPollBusy || updater.restarting) return;
    portPollBusy = true;
    const status = getInput("overview-port-status");
    try {
        const response = await fetch("/server/status", {cache: "no-store"});
        if (!response.ok) throw new Error("Port status unavailable");
        const data = await response.json();
        if (data.development) {
            const label = "Naify - dev 😎";
            getInput("brand-title").textContent = label;
            document.title = label;
        }
        const compact = data.compact_available === true;
        const nextOrigin = data.image_origin || window.location.origin;
        const changed = imageOrigin !== nextOrigin;
        imageOrigin = nextOrigin;
        setStatus(status, compact ? "이미지 포트 80 · 정상" :
            `80번 포트 사용 불가 · ${window.location.port || "80"}번 사용 중` + (data.compact_error ? " (" + data.compact_error + ")" : ""), compact ? "success" : "warning");
        getInput("tutorial-port-note").hidden = compact;
        if (changed) applyImageOrigin();
    } catch (error) {
        const changed = imageOrigin !== window.location.origin;
        imageOrigin = window.location.origin;
        setStatus(status, "포트 상태 확인 실패 · 현재 주소 사용", "warning");
        getInput("tutorial-port-note").hidden = false;
        if (changed) applyImageOrigin();
    } finally {
        portPollBusy = false;
    }
}

window.addEventListener("pagehide", () => {
    if (serverLogStream && !updater.restarting) {
        navigator.sendBeacon("/manager/closed?tab=" + managerTabId, "");
    }
    closeServerLogs();
});
window.addEventListener("pageshow", (event) => {
    if (event.persisted) connectServerLogs();
});

const feedback = new StatusFeedback(element => {
    if (element.id === "save-status") settings.syncDirty();
});
function showTemporaryStatus(element, message, delay) {
    feedback.show(element, message, delay);
}
const settings = new SettingsManager({
    isTestTab: () => currentTab === "test",
    resizePrompt: resizeVisiblePrompt,
    onBusyChanged: () => test.syncControls(),
    onConfigLoaded: () => {
        test.onSettingsLoaded();
        cache.updateMeter();
    },
    refreshCache: () => cache.refresh(),
    showStatus: showTemporaryStatus,
    revealInvalid: tab => {
        selectTab(tab);
        if (tab === "settings") {
            collapsedSettings.delete("generation");
            syncSettingsCollapse();
        }
    }
});
const updater = new Updater({
    canInstall: () => settings.ready && !settings.busy && settings.countChangedFields() === 0,
    setSettingsBusy: busy => settings.setBusy(busy),
    onRestart: () => {
        closeServerLogs();
        test.syncControls();
        cache.syncControls();
        syncCancelButton();
    }
});
mountFrames();
mountFields();
const cache = createCacheManager({settings, feedback, showStatus: showTemporaryStatus,
    active: () => currentTab === "cache", connected: () => queueConnected, queue: () => queueState,
    restarting: () => updater.restarting});
const test = createTestManager({settings, showStatus: showTemporaryStatus,
    active: () => currentTab === "test", connected: () => queueConnected, queue: () => queueState,
    restarting: () => updater.restarting, imageOrigin: () => imageOrigin, selectTab});

for (const id of ["image-dialog-favorite", "test-image-favorite"]) {
    getInput(id).appendChild(createCacheActionIcon("favorite"));
}
for (const prefix of ["cache", "test-cache"]) getInput(prefix + "-filter-favorite").prepend(createCacheActionIcon("favorite"));
initializeActionDialog();
initializeDialogDismissal();
initializeWeightCard("", () => settings.syncDirty());
initializeWeightCard("test-");
test.bind();
initializeTabs();
initializeDashboard();
initializePromptTabs();
initializeSettingsCollapse();
settings.bind();
document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (document.querySelector("dialog[open]")) return;
        if (!getInput("save-button").closest(".save-actions").hidden && !getInput("save-button").disabled) settings.save();
    }
});
cache.bind();
getInput("log-filter").addEventListener("change", applyLogFilter);
getInput("copy-logs").addEventListener("click", copyVisibleLogs);
getInput("log-autoscroll").addEventListener("change", applyLogFilter);
for (const [id, action] of [
    ["action-close", "close"],
    ["test-image-close", "close"],
    ["test-cache-refresh", "original"],
    ["test-cache-clear", "delete"],
    ["image-dialog-close", "close"],
    ["update-check", "original"],
    ["preset-create", "create"],
    ["preset-rename", "rename"],
    ["preset-delete", "delete"],
    ["image-regenerate-original", "original"],
    ["image-regenerate-current", "current"],
    ["image-delete", "delete"],
    ["refresh-cache", "original"],
    ["clear-cache", "delete"]
]) {
    getInput(id).prepend(createCacheActionIcon(action));
}
getInput("api-key-toggle").addEventListener("click", () => setApiKeyExpanded(getInput("api-key-fields").hidden));
getInput("save-api-key").addEventListener("click", () => saveApiKey(showTemporaryStatus));
getInput("cancel-pending-button").addEventListener("click", cancelPendingGenerationRequests);
settings.setBusy(true);
settings.refresh().finally(() => settings.setBusy(false));
loadApiKeyStatus();
initializeTutorial();
refreshServerPort();
setInterval(refreshServerPort, 3000);
getInput("update-check").addEventListener("click", () => updater.check());
getInput("update-install").addEventListener("click", () => updater.install());
updater.check();
connectServerLogs();
enableLogResize();
