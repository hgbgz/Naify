import { SettingsManager, presetRequest } from "./js/features/settings.js";
import { loadApiKeyStatus, saveApiKey, setApiKeyExpanded } from "./js/features/api-key.js";
import { WEIGHT_IDS, WEIGHT_NUMBER_IDS, syncWeightCard, loadWeightFields, collectWeights, initializeWeightCard } from "./js/components/controls.js";
import { getInput } from "./js/core/utils.js";
import { getResponseError } from "./js/core/api.js";
import { createCacheActionIcon } from "./js/components/icons.js";
import { StatusFeedback, setStatus, syncCacheMeter } from "./js/components/feedback.js";
import { askAction, initializeActionDialog, initializeDialogDismissal } from "./js/components/dialog.js";
import { MIN_RESOLUTION, MAX_RESOLUTION, RESOLUTION_STEP, MAX_RESOLUTION_SUM, normalizeResolutionFields, initializeResolutionControls, mountFields } from "./js/components/fields.js";
import { Gallery, loadThumbnail } from "./js/components/gallery.js";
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
    if (name === "cache") {
        updateGalleryHeight();
        updateCacheColumns();
        syncLiveGeneration();
        loadCacheGallery();
    } else {
        // 숨긴 갤러리의 이전 요청 및 썸네일 DOM 정리.
        cacheGalleryVersion += 1;
        if (previousIndex === TAB_NAMES.indexOf("cache")) resetCacheGallery();
    }
    if (name === "settings") resizeVisiblePrompt();
    if (name === "test") {
        if (!testInitialized) loadSavedTestSettings();
        loadTestCache();
        syncTestControls();
        syncTestProgress();
    } else if (previousIndex === TAB_NAMES.indexOf("test")) {
        testCacheVersion += 1;
        testGallery.clear();
    }
    settings.syncDirty();
    syncTestResultPlacement();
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

// 05. 캐시 갤러리.
let cacheGalleryVersion = 0;
let cacheImages = [];
let cacheImageIndex = new Map();

/** 정렬용 배열 및 ID별 이미지 인덱스의 동기화. */
function setCacheImages(images) {
    cacheImages = images;
    cacheImageIndex = new Map(images.map(image => [image.id, image]));
}
let cacheSize = null;
let galleryRenderKey = null;
let cacheSummaryVersion = 0;
let cacheImagesLoaded = false;
let cacheGallery;
let testGallery;
const MIN_CACHE_CELL_WIDTH = 72;
const COMPACT_CACHE_CELL_WIDTH = 64;
const DEFAULT_CACHE_CELL_WIDTH = 180;
const MOBILE_CACHE_COLUMNS = 4;
let preferredCacheColumns = null;
let cacheColumnObserver = null;

/** 가용 너비 및 간격 기반 열 개수 제한과 기본값 산정. */
function calculateCacheColumns(width, gap, mobile, preferred) {
    let maximum = Math.max(1, Math.floor((width + gap) / (MIN_CACHE_CELL_WIDTH + gap)));
    // 좁은 휴대폰에서도 조작 가능한 범위 내 4열 선택 유지.
    if (mobile && width >= MOBILE_CACHE_COLUMNS * COMPACT_CACHE_CELL_WIDTH + (MOBILE_CACHE_COLUMNS - 1) * gap) {
        maximum = Math.max(maximum, MOBILE_CACHE_COLUMNS);
    }
    const defaultColumns = mobile ? MOBILE_CACHE_COLUMNS
        : Math.max(1, Math.floor((width + gap) / (DEFAULT_CACHE_CELL_WIDTH + gap)));
    const columns = Math.max(1, Math.min(maximum, preferred ?? defaultColumns));
    const layout = { maximum, columns };

    return layout;
}

/** 현재 본문 가용 높이에 따른 썸네일 전용 스크롤 영역 크기 보정. */
function updateGalleryHeight() {
    if (currentTab !== "cache") return;
    const content = getInput("dashboard-content");
    const gallery = getInput("cache-gallery-scroll");
    const height = Math.max(120, Math.floor(content.clientHeight * 0.65));
    const value = height + "px";
    if (gallery.style.getPropertyValue("--gallery-max-height") !== value) {
        gallery.style.setProperty("--gallery-max-height", value);
    }
}

/** 선택한 열 개수와 현재 갤러리의 가용 공간 동기화. */
function updateCacheColumns() {
    const gallery = getInput("cache-gallery");
    const width = gallery.clientWidth;
    if (width <= 0 || currentTab !== "cache") return;

    const gap = Number.parseFloat(getComputedStyle(gallery).columnGap) || 0;
    const mobile = window.matchMedia("(max-width: 768px)").matches;
    const layout = calculateCacheColumns(width, gap, mobile, preferredCacheColumns);
    const slider = getInput("thumbnail-columns");
    slider.max = String(layout.maximum);
    slider.value = String(layout.columns);
    slider.disabled = layout.maximum <= 1;
    slider.setAttribute("aria-valuetext", layout.columns + "열");
    getInput("thumbnail-columns-value").textContent = layout.columns + "열";
    if (gallery.style.getPropertyValue("--cache-columns") !== String(layout.columns)) {
        gallery.style.setProperty("--cache-columns", String(layout.columns));
    }
}

/** 슬라이더 입력과 갤러리 크기 변화 감시. */
function initializeCacheColumns() {
    getInput("thumbnail-columns").addEventListener("input", () => {
        preferredCacheColumns = Number(getInput("thumbnail-columns").value);
        updateCacheColumns();
    });

    cacheColumnObserver = new ResizeObserver(updateCacheColumns);
    cacheColumnObserver.observe(getInput("cache-gallery-scroll"));
    const galleryHeightObserver = new ResizeObserver(updateGalleryHeight);
    galleryHeightObserver.observe(getInput("dashboard-content"));
    window.addEventListener("resize", updateCacheColumns);
}
const regeneratedImageVersions = new Map();
const unavailableRegeneration = new Map();

/** 탭 표시와 브라우저 페인트 이후 후속 작업 실행. */
async function afterCachePaint() {
    await new Promise(resolve => {
        if (document.hidden) {
            setTimeout(resolve, 0);
        } else {
            requestAnimationFrame(() => requestAnimationFrame(resolve));
        }
    });
}

/** 전체 목록을 조회하지 않는 상단 캐시 용량 갱신. */
async function loadCacheSummary() {
    const version = ++cacheSummaryVersion;
    let refreshed = false;
    try {
        const response = await fetch("/cache/summary", { cache: "no-store" });
        if (!response.ok) throw new Error(await getResponseError(response));
        const data = await response.json();
        if (version !== cacheSummaryVersion) {
            const superseded = null;
            return superseded;
        }
        if (!Number.isFinite(data?.cache_size) || data.cache_size < 0) throw new Error("잘못된 캐시 용량 응답");
        cacheSize = data.cache_size;
        updateCacheMeter();
        refreshed = true;
    } catch (error) {
        if (version === cacheSummaryVersion) {
            cacheSize = null;
            updateCacheMeter();
            console.error("[Naify] 캐시 용량 조회 실패:", error);
        }
    }

    return refreshed;
}

/** 저장된 캐시 용량 정책 기준 사용량 표시. */
function updateCacheMeter() {
    const meter = getInput("cache-meter");
    const label = getInput("cache-meter-label");
    const usage = cacheSize === null ? null : cacheSize / (1024 * 1024);
    const limit = settings.savedCacheLimit === null ? null : settings.savedCacheLimit / (1024 * 1024);
    const ratio = usage === null || limit === null || limit <= 0 ? 0 : usage / limit * 100;
    getInput("overview-cache").textContent = usage === null ? "—" : usage.toFixed(1) + " MB";
    getInput("overview-cache-limit").textContent = limit === null ? "/ — MB" : "/ " + Number(limit.toFixed(2)) + " MB";
    const overviewMeter = getInput("overview-cache-meter");
    for (const [bar, fill] of [[meter, "cache-meter-fill"], [overviewMeter, "overview-cache-fill"]]) {
        syncCacheMeter(bar, fill, usage === null || limit === null ? null : ratio);
    }
    label.textContent = usage === null || limit === null ? "저장된 용량 확인 중..."
        : `${usage.toFixed(2)} / ${limit.toFixed(2)} MB · ${ratio.toFixed(1)}%`;
}

// 일반 및 테스트 캐시의 독립적인 갤러리 필터.
let cacheFavoritesOnly = false;
let testFavoritesOnly = false;
function updateFavoriteFilter(prefix, images, only) {
    const all = getInput(prefix + "-filter-all");
    const favorite = getInput(prefix + "-filter-favorite");
    all.textContent = "전체 " + images.length;
    const count = images.filter(image => image.favorite === true).length;
    const label = "즐겨찾기 " + count;
    if (favorite.textContent !== label) favorite.replaceChildren(createCacheActionIcon("favorite"), document.createTextNode(label));
    all.setAttribute("aria-pressed", String(!only));
    favorite.setAttribute("aria-pressed", String(only));
}

/** 선택한 기준의 캐시 이미지 정렬. */
function sortedCacheImages() {
    const sort = getInput("cache-sort").value;
    const images = cacheImages.filter(image => !cacheFavoritesOnly || image.favorite === true).sort((a, b) => {
        if (sort === "oldest") return a.modified_at - b.modified_at;
        if (sort === "size") return b.size - a.size || b.modified_at - a.modified_at;
        return b.modified_at - a.modified_at;
    });

    return images;
}

/** 갤러리 표시 상태 및 파일 변경 기반 썸네일 렌더링. */
function renderVisibleCache() {
    if (currentTab !== "cache" || !cacheImagesLoaded) return;
    updateFavoriteFilter("cache", cacheImages, cacheFavoritesOnly);
    const images = sortedCacheImages();
    const key = JSON.stringify([cacheFavoritesOnly, images.map(image => [image.id, image.modified_at, image.size, regeneratedImageVersions.get(image.id) ?? 0])]);
    if (key !== galleryRenderKey) {
        renderCacheGallery(images, key);
    } else {
        finishedLiveCards.clear();
        syncGalleryRegeneration();
    }
}

/** 썸네일과 상세창의 공통 조작 상태 갱신. */
function syncCacheItem(item) {
    const id = item.dataset.imageId;
    const busy = !queueConnected || updater.restarting || regeneratingImages.has(id) || deletingImages.has(id) || clearingCache || queueState.active?.id === id;
    item.hidden = liveCard?.dataset.liveId === id;
    const unavailable = unavailableRegeneration.get(id) === item.dataset.imageUrl;
    item.classList.toggle("regenerating", regeneratingImages.has(id));
    const image = cacheImageIndex.get(id);
    const favoriteButton = item.querySelector(".cache-favorite-button");
    if (image && favoriteButton) syncFavoriteButton(favoriteButton, image);
    for (const button of item.querySelectorAll("[data-cache-action]")) {
        button.disabled = busy || (button.dataset.cacheAction === "delete" ? image?.favorite === true || favoriteRequests.has("cache:" + id) : unavailable);
    }
}

/** 렌더링된 개별 이미지의 조작 상태 갱신. */
function syncGalleryRegeneration() {
    for (const item of getInput("cache-gallery").querySelectorAll("figure[data-image-id]:not(.cache-placeholder)")) {
        syncCacheItem(item);
    }
    getInput("clear-cache").disabled = !queueConnected || updater.restarting || clearingCache || regeneratingImages.size > 0 || deletingImages.size > 0;
}

/** 선택 이미지와 정렬된 갤러리 순서의 탐색 상태 동기화. */
function syncImageNavigation() {
    const images = sortedCacheImages();
    const index = images.findIndex(image => image.id === selectedCacheImage?.id);
    getInput("image-prev").disabled = index <= 0;
    getInput("image-next").disabled = index < 0 || index >= images.length - 1;
    getInput("image-position").textContent = index < 0 ? "—" : `${index + 1} / ${images.length}`;
}

/** 현재 정렬 순서의 인접 캐시 이미지 선택. */
function navigateImage(offset) {
    const images = sortedCacheImages();
    const index = images.findIndex(image => image.id === selectedCacheImage?.id);
    const target = images[index + offset];
    if (index >= 0 && target) showImageDialog(target);
}


/** 파일 수정 시각을 이용한 동일 이미지 ID의 브라우저 캐시 우회. */
function getCacheImageUrl(image) {
    const revision = regeneratedImageVersions.get(image.id) ?? 0;
    const imageUrl = `/cache/image/${encodeURIComponent(image.id)}?v=${encodeURIComponent(image.modified_at)}-${revision}`;

    return imageUrl;
}

// 동일한 벡터 아이콘의 썸네일 및 상세창 재사용.
const CACHE_ACTION_LABELS = {
    original: "원본 설정으로 재생성",
    current: "현재 저장된 설정으로 재생성",
    delete: "이미지 삭제"
};

/** 썸네일용 접근 가능한 아이콘 버튼 생성. */
function createCacheActionButton(image, action) {
    const button = document.createElement("button");
    const label = CACHE_ACTION_LABELS[action];
    button.type = "button";
    button.className = "cache-action-button";
    button.dataset.cacheAction = action;
    button.title = label;
    button.setAttribute("aria-label", label + " · " + image.id.slice(0, 6));
    button.appendChild(createCacheActionIcon(action));
    button.addEventListener("click", () => {
        const current = cacheImageIndex.get(image.id);
        if (!current) return;
        if (action === "delete") deleteCachedImage(current);
        else regenerateImage(current, action);
    });

    return button;
}

// 이미지별 즐겨찾기 변경 중 중복 요청 방지.
const favoriteRequests = new Set();

/** 즐겨찾기 버튼의 표시 및 접근성 상태 동기화. */
function syncFavoriteButton(button, image, test = false) {
    const favorite = image?.favorite === true;
    const icon = button.querySelector("svg");
    icon.setAttribute("fill", favorite ? "currentColor" : "none");
    button.classList.toggle("is-favorite", favorite);
    button.setAttribute("aria-pressed", String(favorite));
    button.title = favorite ? "즐겨찾기 해제" : "즐겨찾기 추가";
    button.setAttribute("aria-label", button.title);
    const key = (test ? "test:" : "cache:") + image?.id;
    button.disabled = !image || !queueConnected || updater.restarting || favoriteRequests.has(key) ||
        (test ? testCacheBusy : clearingCache || deletingImages.has(image.id));
}

/** 일반 및 테스트 캐시의 공통 즐겨찾기 변경. */
async function toggleCacheFavorite(image, test = false) {
    const key = (test ? "test:" : "cache:") + image.id;
    if (favoriteRequests.has(key) || !queueConnected || updater.restarting) return;
    favoriteRequests.add(key);
    if (test) syncTestControls();
    else syncRegenerationButtons();
    const dialog = getInput(test ? "test-image-dialog" : "image-dialog");
    const status = getInput(dialog.open ? (test ? "test-image-status" : "image-dialog-status") :
        (test ? "test-cache-action-status" : "cache-action-status"));
    try {
        const prefix = test ? "/test-cache" : "/cache";
        const response = await fetch(prefix + "/image/" + encodeURIComponent(image.id) + "/favorite", {
            method: "PUT", headers: {"Content-Type": "application/json", "X-Naify-Action": "set-favorite"},
            body: JSON.stringify({favorite: !image.favorite})
        });
        if (!response.ok) throw new Error(await getResponseError(response));
        const result = await response.json();
        image.favorite = result.favorite;
        const index = test ? testCacheImageIndex : cacheImageIndex;
        const current = index.get(image.id);
        if (current) current.favorite = result.favorite;
        if (test) {
            if (testSelectedImage?.id === image.id) testSelectedImage.favorite = result.favorite;
            if (currentTab === "test") renderTestCache();
            if (testFavoritesOnly && !result.favorite && testSelectedImage?.id === image.id && dialog.open) dialog.close();
            await loadTestCache();
        } else {
            if (selectedCacheImage?.id === image.id) selectedCacheImage.favorite = result.favorite;
            renderVisibleCache();
            syncImageNavigation();
            if (cacheFavoritesOnly && !result.favorite && selectedCacheImage?.id === image.id && dialog.open) dialog.close();
            await loadCacheGallery();
        }
    } catch (error) {
        showTemporaryStatus(status, "즐겨찾기 변경 실패: " + error.message);
    } finally {
        favoriteRequests.delete(key);
        if (test) syncTestControls();
        else syncRegenerationButtons();
    }
}

/** 썸네일에 독립된 즐겨찾기 버튼 구성. */
function createFavoriteButton(image, test = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cache-favorite-button";
    button.appendChild(createCacheActionIcon("favorite"));
    syncFavoriteButton(button, image, test);
    button.addEventListener("click", () => {
        const index = test ? testCacheImageIndex : cacheImageIndex;
        const current = index.get(image.id);
        if (current) toggleCacheFavorite(current, test);
    });

    return button;
}

/** 이미지와 독립된 세 개의 캐시 조작 버튼 구성. */
function createCacheImageElement(image) {
    const completed = finishedLiveCards.get(image.id);
    const item = completed ?? document.createElement("figure");
    if (completed) {
        finishedLiveCards.delete(image.id);
        item.replaceChildren();
        delete item.dataset.liveId;
        item.className = "cache-generation-finished";
    }
    item.dataset.imageId = image.id;
    item.dataset.imageUrl = getCacheImageUrl(image);
    const thumbnail = document.createElement("div");
    thumbnail.className = "cache-thumbnail";
    const preview = document.createElement("img");
    const openImage = document.createElement("button");
    openImage.type = "button";
    openImage.className = "cache-image-link";
    openImage.title = "이미지 상세 보기";
    openImage.setAttribute("aria-label", `이미지 ${image.id.slice(0, 8)} 상세 보기`);
    openImage.addEventListener("click", () => {
        const current = cacheImageIndex.get(image.id);
        if (current) showImageDialog(current);
    });
    preview.alt = `이미지 ${image.id.slice(0, 8)}`;
    loadThumbnail(preview, item.dataset.imageUrl);
    openImage.appendChild(preview);

    const regenerationLabel = document.createElement("span");
    regenerationLabel.className = "regeneration-label";
    regenerationLabel.textContent = "재생성 중";
    thumbnail.append(openImage, regenerationLabel, createFavoriteButton(image));
    const actions = document.createElement("div");
    actions.className = "cache-thumbnail-actions";
    for (const action of ["original", "current", "delete"]) {
        actions.appendChild(createCacheActionButton(image, action));
    }
    item.append(thumbnail, actions);
    syncCacheItem(item);

    return item;
}

// 단일 활성 생성 카드와 최신 프리뷰 객체 URL.
let liveCard = null;
const finishedLiveCards = new Map();
let liveToken = null;
let livePreviewRevision = 0;
let livePreviewUrl = null;
let livePreviewRequest = 0;

/** 이전 작업 프리뷰의 요청 무효화 및 메모리 정리. */
function clearLiveGeneration() {
    livePreviewRequest += 1;
    if (livePreviewUrl !== null) URL.revokeObjectURL(livePreviewUrl);
    livePreviewUrl = null;
    livePreviewRevision = 0;
    liveToken = null;
    if (liveCard) {
        const id = liveCard.dataset.liveId;
        liveCard.remove();
        const slot = getInput("cache-gallery").querySelector(`figure[data-image-id="${CSS.escape(id)}"]`);
        if (slot) slot.hidden = false;
    }
    liveCard = null;
    const empty = getInput("cache-gallery").querySelector(":scope > p");
    if (empty) empty.hidden = false;
}

/** 활성 작업에만 할당되는 고정 크기 썸네일 구성. */
function createLiveGenerationCard(active) {
    const item = document.createElement("figure");
    item.className = "live-generation-card";
    item.dataset.liveId = active.id;
    const preview = document.createElement("div");
    preview.className = "live-generation-preview";
    const image = document.createElement("img");
    image.alt = "생성 중인 이미지 미리보기";
    image.hidden = true;
    const spinner = document.createElement("div");
    spinner.className = "live-generation-spinner";
    spinner.appendChild(createCacheActionIcon("original"));
    const status = document.createElement("span");
    status.className = "live-generation-status";
    status.setAttribute("role", "status");
    preview.append(image, spinner, status);
    const progress = document.createElement("div");
    progress.className = "live-generation-progress";
    progress.appendChild(document.createElement("div"));
    const actions = document.createElement("div");
    actions.className = "cache-thumbnail-actions";
    for (const action of ["original", "current", "delete"]) {
        const button = createCacheActionButton(active, action);
        button.disabled = true;
        actions.appendChild(button);
    }
    preview.appendChild(progress);
    item.append(preview, actions);

    return item;
}

/** 최신 프리뷰만 로드하고 이전 작업의 지연 응답 무시. */
async function loadLivePreview(revision, token) {
    const requestId = ++livePreviewRequest;
    let url = null;
    try {
        const response = await fetch("/generation/preview/" + revision, {
            cache:"no-store", headers:{"X-Naify-Action":"read-preview"}
        });
        if (!response.ok) {
            if (requestId === livePreviewRequest && token === liveToken) livePreviewRevision = 0;
            return;
        }
        const blob = await response.blob();
        if (requestId !== livePreviewRequest || token !== liveToken || !liveCard) return;
        url = URL.createObjectURL(blob);
        const loader = new Image();
        loader.src = url;
        await loader.decode();
        if (requestId !== livePreviewRequest || token !== liveToken || !liveCard) return;
        const image = liveCard.querySelector("img");
        image.src = url;
        image.hidden = false;
        liveCard.querySelector(".live-generation-spinner").hidden = true;
        if (livePreviewUrl !== null) URL.revokeObjectURL(livePreviewUrl);
        livePreviewUrl = url;
        url = null;
    } catch (error) {
        // 중간 프레임 오류의 최종 이미지 생성과 분리.
        if (requestId === livePreviewRequest && token === liveToken) livePreviewRevision = 0;
        console.debug("[Naify] 프리뷰 조회 실패");
    } finally {
        if (url !== null) URL.revokeObjectURL(url);
    }
}

/** 대기 요청 제외 및 활성 작업 한 장의 상태 갱신. */
function syncLiveGeneration() {
    if (cacheFavoritesOnly) return;
    const active = queueConnected ? queueState.active : null;
    if (currentTab !== "cache" || !active) return;
    if (active.test_token) {
        if (liveCard) preserveFinishedLiveCard();
        return;
    }
    const token = active.id + ":" + active.started_at;
    if (token !== liveToken) {
        preserveFinishedLiveCard();
        liveToken = token;
        liveCard = createLiveGenerationCard(active);
        getInput("cache-gallery").prepend(liveCard);
        const slot = getInput("cache-gallery").querySelector(`figure[data-image-id="${CSS.escape(active.id)}"]`);
        if (slot) slot.hidden = true;
        const empty = getInput("cache-gallery").querySelector(":scope > p");
        if (empty) empty.hidden = true;
        syncRegenerationButtons();
    }
    const status = liveCard.querySelector(".live-generation-status");
    const stage = active.stage || (active.progress > 0 ? "streaming" : "requesting");
    status.textContent = stage === "saving" ? "저장 중..." : stage === "requesting"
        ? "API 응답 대기" : active.progress + "%";
    liveCard.querySelector(".live-generation-progress > div").style.width = active.progress + "%";
    if (Number.isInteger(active.preview_revision) && active.preview_revision > 0
        && active.preview_revision !== livePreviewRevision) {
        livePreviewRevision = active.preview_revision;
        loadLivePreview(active.preview_revision, token);
    }
}

/** 작업 전환 시 이전 카드 보존 및 프리뷰 자원 해제. */
function preserveFinishedLiveCard() {
    if (liveCard) {
        finishedLiveCards.set(liveCard.dataset.liveId, liveCard);
        if (finishedLiveCards.size > 48) finishedLiveCards.delete(finishedLiveCards.keys().next().value);
    }
    clearLiveGeneration();
}

/** 완료된 작업의 카드와 서버 캐시 목록 동기화. */
function settleLiveGeneration(images) {
    if (!queueState.active && liveCard) preserveFinishedLiveCard();
    const ids = new Set(images.map(image => image.id));
    for (const id of finishedLiveCards.keys()) {
        if (!ids.has(id)) finishedLiveCards.delete(id);
    }
    syncRegenerationButtons();
}

/** 탭 이탈 시 관찰 및 썸네일 DOM 정리, 목록 데이터 유지. */
function resetCacheGallery() {
    galleryRenderKey = null;
    clearLiveGeneration();
    finishedLiveCards.clear();
    cacheGallery.clear();
    getInput("cache-gallery-scroll").scrollTop = 0;
}

/** 모든 캐시 슬롯의 순서 및 렌더링 상태 반영. */
function renderCacheGallery(images, key) {
    cacheGallery.setImages(images, {leading: liveCard, emptyText: cacheFavoritesOnly ? "즐겨찾기 이미지가 없습니다." : "생성된 이미지가 없습니다."});
    galleryRenderKey = key;
    syncGalleryRegeneration();
}

/** 캐시 목록 조회 및 최신 요청의 응답만 반영. */
async function loadCacheGallery() {
    if (currentTab !== "cache") {
        await loadCacheSummary();
        const deferred = null;
        return deferred;
    }

    const version = ++cacheGalleryVersion;
    const statusElement = getInput("cache-status");
    let refreshed = false;
    if (!cacheImagesLoaded) setStatus(statusElement, "이미지 목록을 불러오는 중...");
    await afterCachePaint();
    if (version !== cacheGalleryVersion || currentTab !== "cache") {
        const superseded = null;
        return superseded;
    }
    cacheSummaryVersion += 1;
    // 이전 목록은 화면 표시 이후 필요한 묶음만 복원.
    if (cacheImagesLoaded && galleryRenderKey === null) {
        renderVisibleCache();
    }

    try {
        const response = await fetch("/cache/status", { cache: "no-store" });
        if (!response.ok) {
            throw new Error(`캐시 조회 실패: HTTP ${response.status}`);
        }

        const data = await response.json();
        if (version !== cacheGalleryVersion) {
            const superseded = null;
            return superseded;
        }
        const valid = Number.isFinite(data?.cache_size) && data.cache_size >= 0
            && Number.isInteger(data.image_count) && data.image_count >= 0
            && Array.isArray(data.images) && data.images.every(image =>
                typeof image?.id === "string" && typeof image.path === "string"
                && Number.isFinite(image.size) && Number.isFinite(image.modified_at));
        if (!valid) throw new Error("잘못된 캐시 응답");

        setStatus(statusElement, `저장된 이미지 ${data.image_count}개`);
        setCacheImages(data.images);
        settleLiveGeneration(cacheImages);
        cacheImagesLoaded = true;
        cacheSize = data.cache_size;
        for (const id of unavailableRegeneration.keys()) {
            const image = cacheImageIndex.get(id);
            if (!image || getCacheImageUrl(image) !== unavailableRegeneration.get(id)) unavailableRegeneration.delete(id);
        }
        updateCacheMeter();
        renderVisibleCache();
        syncImageNavigation();

        // 상세 화면의 선택 이미지와 갱신된 캐시 파일 정보 동기화.
        if (selectedCacheImage) {
            const updatedImage = cacheImageIndex.get(selectedCacheImage.id);
            if (updatedImage && updatedImage.modified_at !== selectedCacheImage.modified_at) {
                if (regeneratingImages.has(updatedImage.id)) {
                    // 재생성 요청 완료 경로의 상세 메타데이터 갱신과 중복 방지.
                    selectedCacheImage = updatedImage;
                } else {
                    showImageDialog(updatedImage);
                }
            } else if (!updatedImage) {
                imageDialogVersion += 1;
                selectedImageRegenerable = false;
                getInput("copy-metadata").disabled = true;
                getInput("image-metadata").textContent = "이미지가 삭제되었거나 존재하지 않습니다.";
                syncRegenerationButtons();
                setStatus(getInput("image-dialog-status"), "캐시에 이미지가 없습니다.", "warning");
            }
        }
        refreshed = true;
    } catch (error) {
        if (version !== cacheGalleryVersion) {
            const superseded = null;
            return superseded;
        }
        setStatus(statusElement, "이미지 목록을 불러오지 못했습니다.", "error");
        if (!queueState.active) {
            clearLiveGeneration();
            syncGalleryRegeneration();
        }
        renderVisibleCache();
        cacheSize = null;
        updateCacheMeter();
        console.error("[Naify] 캐시 조회 실패:", error);
    }

    return refreshed;
}

// 06. 이미지 상세 및 재생성.
let selectedCacheImage = null;
let imageDialogVersion = 0;
let selectedImageRegenerable = false;
const regeneratingImages = new Set();
const deletingImages = new Set();
let clearingCache = false;

/** 재생성 버튼의 활성 상태 변경. */
function setRegenerationButtonsDisabled(disabled) {
    getInput("image-regenerate-original").disabled = disabled;
    getInput("image-regenerate-current").disabled = disabled;
}

/** 선택 이미지의 재생성 가능 여부 및 개별 요청 상태에 따른 버튼 활성화. */
function syncRegenerationButtons() {
    const id = selectedCacheImage?.id;
    const exists = id !== undefined && cacheImageIndex.has(id);
    const busy = !queueConnected || updater.restarting || clearingCache || regeneratingImages.has(id) || deletingImages.has(id) || queueState.active?.id === id;
    const image = cacheImageIndex.get(id);
    syncFavoriteButton(getInput("image-dialog-favorite"), image);
    const disabled = !exists || busy || !selectedImageRegenerable;
    setRegenerationButtonsDisabled(disabled);
    getInput("image-delete").disabled = !exists || busy || cacheImageIndex.get(id)?.favorite === true || favoriteRequests.has("cache:" + id);
    syncGalleryRegeneration();
}

/** 선택 이미지 상세 표시 및 재생성 정보 조회. */
async function showImageDialog(image) {
    const version = ++imageDialogVersion;
    selectedCacheImage = image;
    selectedImageRegenerable = false;
    const imageId = image.id;
    getInput("image-dialog-preview").src = getCacheImageUrl(image);
    getInput("image-dialog-path").value = image.path;
    const date = new Date(image.modified_at * 1000);
    getInput("image-date").textContent = date.toLocaleDateString("ko-KR");
    getInput("image-time").textContent = date.toLocaleTimeString("ko-KR");
    getInput("image-size").textContent = (image.size / 1024).toFixed(1) + " KB";
    feedback.cancel(getInput("image-dialog-status"));
    setStatus(getInput("image-dialog-status"), "재생성 정보 확인 중...");
    syncRegenerationButtons();
    syncImageNavigation();
    getInput("image-metadata").textContent = "조회 중...";
    getInput("copy-metadata").disabled = true;
    const dialog = getInput("image-dialog");
    if (!dialog.open) dialog.showModal();
    try {
        const response = await fetch(`/cache/image/${encodeURIComponent(imageId)}/metadata`, {
            cache: "no-store", headers: { "X-Naify-Action": "read-metadata" }
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (version !== imageDialogVersion || selectedCacheImage?.id !== imageId) return;
        selectedImageRegenerable = data.available === true && data.metadata !== null
            && typeof data.metadata === "object";
        if (selectedImageRegenerable) unavailableRegeneration.delete(imageId);
        else if (data.available === false) unavailableRegeneration.set(imageId, getCacheImageUrl(image));
        getInput("image-metadata").textContent = selectedImageRegenerable
            ? JSON.stringify(data.metadata, null, 2) : "생성 당시 정보가 없습니다.";
        getInput("copy-metadata").disabled = !selectedImageRegenerable;
        syncRegenerationButtons();
        setStatus(getInput("image-dialog-status"), regeneratingImages.has(imageId)
            ? "재생성 대기 또는 진행 중..."
            : data.available ? "" : "이 이미지에는 Naify 재생성 정보가 없습니다.", data.available ? "neutral" : "warning");
    } catch (error) {
        if (version === imageDialogVersion && selectedCacheImage?.id === imageId) {
            setStatus(getInput("image-dialog-status"), "재생성 정보를 읽지 못했습니다.", "error");
            getInput("image-metadata").textContent = "메타데이터 조회 실패";
        }
    }
}

/** 갤러리 및 상세창의 공통 이미지 재생성 요청. */
async function regenerateImage(image, mode) {
    const imageId = image.id;
    if (!queueConnected || updater.restarting || clearingCache || regeneratingImages.has(imageId) || deletingImages.has(imageId)
        || queueState.active?.id === imageId || unavailableRegeneration.get(imageId) === getCacheImageUrl(image)) return;

    const status = getInput("image-dialog-status");
    const galleryStatus = getInput("cache-action-status");
    regeneratingImages.add(imageId);
    syncRegenerationButtons();
    const pending = imageId.slice(0, 6) + " · 재생성 대기 또는 진행 중...";
    setStatus(galleryStatus, pending);
    if (selectedCacheImage?.id === imageId) setStatus(status, "재생성 대기 또는 진행 중...");
    let receivedResponse = false;
    try {
        const response = await fetch(`/cache/image/${encodeURIComponent(imageId)}/regenerate/${mode}`, {
            method: "POST",
            headers: { "X-Naify-Action": "regenerate-image" }
        });
        receivedResponse = true;
        if (!response.ok) {
            const message = await getResponseError(response);
            if (response.status === 409 && message.includes("no Naify regeneration metadata")) {
                unavailableRegeneration.set(imageId, getCacheImageUrl(image));
            }
            throw new Error(message);
        }
        const revision = regeneratedImageVersions.get(imageId) ?? 0;
        regeneratedImageVersions.set(imageId, revision + 1);
        unavailableRegeneration.delete(imageId);
        const refreshed = await loadCacheGallery();
        const message = refreshed === false ? "재생성 완료 · 목록 갱신 실패" : "재생성 완료!";
        showTemporaryStatus(galleryStatus, imageId.slice(0, 6) + " · " + message);
        if (selectedCacheImage?.id === imageId) {
            const updatedImage = cacheImageIndex.get(imageId);
            if (updatedImage && refreshed !== false) {
                await showImageDialog(updatedImage);
            } else {
                getInput("image-dialog-preview").src = getCacheImageUrl(selectedCacheImage);
            }
            if (selectedCacheImage?.id === imageId) showTemporaryStatus(status, message);
        }
    } catch (error) {
        await loadCacheGallery();
        const prefix = receivedResponse ? "재생성 실패" : "재생성 결과 확인 실패";
        showTemporaryStatus(galleryStatus, imageId.slice(0, 6) + " · " + prefix + ": " + error.message, 7000);
        if (selectedCacheImage?.id === imageId) {
            showTemporaryStatus(status, prefix + ": " + error.message, 7000);
        }
    } finally {
        regeneratingImages.delete(imageId);
        syncRegenerationButtons();
    }
}

/** 상세창 선택 이미지의 공통 재생성 경로 연결. */
async function regenerateSelectedImage(mode) {
    if (!selectedCacheImage || !selectedImageRegenerable) return;
    await regenerateImage(selectedCacheImage, mode);
}

/** 갤러리와 상세창의 공통 개별 삭제 및 목록 갱신. */
async function deleteCachedImage(image) {
    const imageId = image.id;
    if (cacheImageIndex.get(imageId)?.favorite || favoriteRequests.has("cache:" + imageId)) return;
    if (!queueConnected || updater.restarting || clearingCache || deletingImages.has(imageId) || regeneratingImages.has(imageId) || queueState.active?.id === imageId) return;
    deletingImages.add(imageId);
    syncRegenerationButtons();
    const status = getInput("cache-action-status");
    try {
        const response = await fetch(`/cache/image/${encodeURIComponent(imageId)}`, {
            method: "DELETE", headers: { "X-Naify-Action": "delete-image" }
        });
        if (!response.ok) throw new Error(await getResponseError(response));
        if (selectedCacheImage?.id === imageId) getInput("image-dialog").close();
        setCacheImages(cacheImages.filter(entry => entry.id !== imageId));
        unavailableRegeneration.delete(imageId);
        regeneratedImageVersions.delete(imageId);
        renderVisibleCache();
        const refreshed = await loadCacheGallery();
        if (refreshed === false) {
            showTemporaryStatus(status, "이미지 삭제 완료 · 목록 갱신 실패");
        }
    } catch (error) {
        await loadCacheGallery();
        const message = "삭제 결과 확인 실패: " + error.message;
        showTemporaryStatus(status, message, 7000);
        if (selectedCacheImage?.id === imageId) showTemporaryStatus(getInput("image-dialog-status"), message, 7000);
    } finally {
        deletingImages.delete(imageId);
        syncRegenerationButtons();
    }
}

/** 사용자 확인 후 전체 캐시 삭제. */
async function clearAllCache() {
    if (!queueConnected || updater.restarting || clearingCache || regeneratingImages.size || deletingImages.size) return;
    const confirmed = await askAction("이미지 전체 삭제", "생성된 이미지를 모두 삭제하시겠습니까?\n삭제된 이미지는 다음 요청 시 다시 생성됩니다.", {danger:true, confirm:"즐겨찾기 제외 전체 삭제", favorites:true});
    if (!confirmed || clearingCache || regeneratingImages.size || deletingImages.size || !queueConnected || updater.restarting) return;

    const statusElement = getInput("cache-action-status");
    clearingCache = true;
    syncRegenerationButtons();

    try {
        const response = await fetch("/cache?include_favorites=" + String(confirmed === "include-favorites"), {
            method: "DELETE",
            headers: { "X-Naify-Action": "clear-cache" }
        });
        if (!response.ok) {
            throw new Error(await getResponseError(response));
        }

        const result = await response.json();
        if (getInput("image-dialog").open) getInput("image-dialog").close();
        setCacheImages(confirmed === "include-favorites" ? [] : cacheImages.filter(image => image.favorite));
        unavailableRegeneration.clear();
        regeneratedImageVersions.clear();
        renderVisibleCache();
        const refreshed = await loadCacheGallery();
        const suffix = refreshed === false ? " · 목록 갱신 실패" : "";
        showTemporaryStatus(statusElement, `이미지 ${result.deleted_count}개 삭제 완료${suffix}`);
    } catch (error) {
        await loadCacheGallery();
        showTemporaryStatus(statusElement, `이미지 삭제 결과 확인 실패: ${error.message}`);
        console.error("[Naify] 캐시 삭제 실패:", error);
    } finally {
        clearingCache = false;
        syncRegenerationButtons();
    }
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
    syncLiveGeneration();
    syncTestControls();
    syncTestProgress();
    if (reconnected) syncRegenerationButtons();

    const finished = previousActive !== null && (snapshot.active === null ||
        previousActive.id !== snapshot.active.id || previousActive.started_at !== snapshot.active.started_at);
    if (finished || (lastCacheRevision !== null && snapshot.cache_revision !== lastCacheRevision)) {
        loadCacheGallery();
        if (currentTab === "test") loadTestCache();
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
        loadCacheGallery();
        if (currentTab === "test") loadTestCache();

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
        syncTestControls();
        syncTestProgress();
        clearLiveGeneration();
        syncRegenerationButtons();
        cacheSummaryVersion += 1;
        cacheGalleryVersion += 1;
        cacheSize = null;
        updateCacheMeter();
        getInput("overview-active").textContent = "—";
        getInput("overview-active").classList.remove("is-active");
        getInput("overview-waiting").textContent = "—";
        getInput("generation-queue-summary").textContent = "마지막 상태";
        syncCancelButton();
    };
}

// 11. 독립 테스트 생성 및 테스트 이미지 관리.
const TEST_GENERATION_IDS = ["model", "width", "height", "steps", "prompt_guidance", "sampler", "prompt_guidance_rescale", "noise_schedule"];
const TEST_PROMPT_IDS = ["base_prompt", "negative_prompt"];
const TEST_SCENE_IDS = ["prompt", "char1", "char2", "char3"];
let testInitialized = false;
let testPresetBusy = false;
let testDimension = "height";
const testRequests = new Map();
let testRequestSequence = 0;
let testDisplayedSequence = 0;
let testPreviewRevision = 0;
let testResultUrl = null;
let testResultImageId = null;
let testResultResolution = null;
let testCacheVersion = 0;
let testCacheImages = [];
let testCacheImageIndex = new Map();

/** 테스트 이미지 목록 및 ID별 인덱스의 동기화. */
function setTestCacheImages(images) {
    testCacheImages = images;
    testCacheImageIndex = new Map(images.map(image => [image.id, image]));
}
let testCacheBusy = false;
let testSelectedImage = null;
const testCompactQuery = window.matchMedia("(max-width: 900px)");
let testSettingsExpanded = !testCompactQuery.matches;

/** 입력값에 맞춘 단축 Markdown URL 예시 구성. */
function updateTestUrlExample() {
    const slots = TEST_SCENE_IDS.map(id => getInput("test-" + id).value);
    while (slots.length > 1 && slots[slots.length - 1] === "") slots.pop();
    const valid = slots[0].trim() !== "";
    if (!valid) slots[0] = "scene_prompt";
    // 슬롯 구분자와 URL 특수문자의 보존, 일반 쉼표 및 공백의 가독성 확보.
    const encoded = slots.map(value => encodeURIComponent(value.toWellFormed())
        .replace(/[!'()*]/g, char => "%" + char.charCodeAt(0).toString(16).toUpperCase())
        .replace(/%2C/g, ",").replace(/%20/g, "+"));
    const markdown = "![](" + imageOrigin + "/?" + encoded.join(";") + ")";
    getInput("test-url-preview").textContent = markdown;
    getInput("test-url-copy").disabled = !valid;
    getInput("test-url-hint").textContent = valid
        ? "첫 번째 슬롯에는 공통 장면, 다음 세 슬롯에는 캐릭터별 프롬프트를 넣어요."
        : "Prompt에 공통 장면을 입력하면 실제 슬롯 구조가 표시돼요.";
    setStatus(getInput("test-url-status"), "");
}

/** 테스트 생성 설정의 접기 상태와 현재 옵션 요약 갱신. */
function syncTestSettingsSummary() {
    const sampler = getInput("test-sampler");
    const samplerName = sampler.selectedOptions[0]?.textContent || sampler.value || "—";
    const width = getInput("test-width").value || "—";
    const height = getInput("test-height").value || "—";
    const steps = getInput("test-steps").value || "—";
    if (testResultResolution === null && Number(width) >= MIN_RESOLUTION && Number(height) >= MIN_RESOLUTION &&
        Number(width) % RESOLUTION_STEP === 0 && Number(height) % RESOLUTION_STEP === 0 &&
        Number(width) + Number(height) <= MAX_RESOLUTION_SUM) {
        setTestPreviewRatio(Number(width), Number(height));
    }
    getInput("test-settings-summary").textContent = width + " × " + height + " · " + steps + " steps · " + samplerName;
    Frame.setExpanded(getInput("test-settings-toggle"), testSettingsExpanded);
    getInput("test-settings-summary").hidden = testSettingsExpanded;
}

/** 결과 영역의 종횡비 및 최대 높이 제한에 사용할 비율 설정. */
function setTestPreviewRatio(width, height) {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    const preview = getInput("test-result-card").querySelector(".test-result-preview");
    preview.style.setProperty("--test-preview-ratio", String(width / height));
}

/** 표시할 대기 또는 생성 요청의 해상도 스냅샷 적용. */
function showTestRequest(request) {
    testDisplayedSequence = request.sequence;
    testPreviewRevision = 0;
    testResultResolution = {width: request.width, height: request.height};
    setTestPreviewRatio(request.width, request.height);
    setTestResult(null);
}

/** 좁은 화면에서 생성 조작 영역만 본문 외부의 하단으로 이동. */
function syncTestResultPlacement() {
    const footer = getInput("test-actions-footer");
    const actions = getInput("test-generation-actions");
    const compact = testCompactQuery.matches;
    const target = compact ? footer : getInput("test-actions-home");
    if (actions.parentElement !== target) target.appendChild(actions);
    footer.hidden = currentTab !== "test" || !compact;
}

/** 테스트 입력 초기값과 조작 가능 상태 동기화. */
function syncTestControls() {
    const connected = queueConnected && !updater.restarting;
    const generate = getInput("test-generate");
    generate.disabled = !connected || !testInitialized;
    generate.textContent = testRequests.size > 0 ? "테스트 생성 추가" : "테스트 생성";
    const presetUnavailable = !connected || !settings.savedFields || !settings.ready || settings.busy || testPresetBusy;
    getInput("test-load-preset").disabled = presetUnavailable;
    getInput("test-export-preset").disabled = presetUnavailable || !testInitialized;
    getInput("test-cache-refresh").disabled = !connected || testCacheBusy;
    getInput("test-cache-clear").disabled = !connected || testCacheBusy || testCacheImages.length === 0;
    for (const item of getInput("test-cache-gallery").querySelectorAll("figure[data-test-image-id]:not(.cache-placeholder)")) {
        const image = testCacheImageIndex.get(item.dataset.testImageId);
        if (!image) continue;
        const favoriteButton = item.querySelector(".cache-favorite-button");
        if (favoriteButton) syncFavoriteButton(favoriteButton, image, true);
        for (const button of item.querySelectorAll("[data-test-action]")) {
            button.disabled = !connected || testCacheBusy || (button.dataset.testAction === "delete" && (image.favorite || favoriteRequests.has("test:" + image.id)));
        }
    }
    const resultAvailable = testResultImageId !== null && testCacheImageIndex.has(testResultImageId);
    getInput("test-result-open").disabled = !resultAvailable;
    syncFavoriteButton(getInput("test-image-favorite"), testSelectedImage, true);
    getInput("test-image-restore").disabled = !connected || testCacheBusy || testSelectedImage === null;
    getInput("test-image-delete").disabled = !connected || testCacheBusy || testSelectedImage === null ||
        testSelectedImage?.favorite === true || favoriteRequests.has("test:" + testSelectedImage?.id);
}

/** 저장된 프리셋의 복사본 또는 이미지 메타데이터의 선택값 반영. */
function setTestField(id, value) {
    const field = getInput("test-" + id);
    const normalized = String(value);
    if (field.tagName === "SELECT" && !Array.from(field.options).some(option => option.value === normalized)) {
        field.add(new Option(normalized, normalized));
    }
    field.value = normalized;
    field.removeAttribute("aria-invalid");
}

/** 영구 설정과 독립된 테스트 필드의 초기화 및 명시적 복원. */
function loadSavedTestSettings() {
    if (!settings.savedFields) return;
    for (const id of [...TEST_GENERATION_IDS, ...TEST_PROMPT_IDS]) setTestField(id, settings.savedFields[id]);
    loadWeightFields("test-", {url_prompt_weight_enabled: settings.savedFields[WEIGHT_IDS[0]] === "true", url_prompt_weight: settings.savedFields[WEIGHT_IDS[1]], url_character_weight: settings.savedFields[WEIGHT_IDS[2]]});
    testDimension = settings.savedDimension;
    testInitialized = true;
    syncTestSettingsSummary();
    syncTestControls();
}

/** 활성 상태를 변경하지 않는 저장 프리셋 선택 및 테스트 입력 복사. */
async function loadTestPreset() {
    if (getInput("test-load-preset").disabled) return;
    const status = getInput("test-generation-status");
    testPresetBusy = true;
    syncTestControls();
    try {
        const response = await fetch("/presets", {cache: "no-store"});
        if (!response.ok) throw new Error(await getResponseError(response));
        const data = await response.json();
        if (!Array.isArray(data.names) || !data.names.every(name => typeof name === "string") ||
            !data.names.includes(data.active_preset)) throw new Error("잘못된 프리셋 목록");
        const names = [...data.names].sort((a, b) => a.localeCompare(b, "ko", {
            sensitivity: "variant", numeric: false
        }));
        const name = await askAction("프리셋 불러오기", "테스트 설정에 복사할 프리셋을 선택하세요.", {
            presets: names, selectedPreset: data.active_preset, confirm: "불러오기"
        });
        if (name === null) return;
        const presetResponse = await fetch("/presets/config?name=" + encodeURIComponent(name), {
            cache: "no-store", headers: {"X-Naify-Action": "read-preset"}
        });
        if (!presetResponse.ok) throw new Error(await getResponseError(presetResponse));
        const preset = await presetResponse.json();
        const valid = TEST_GENERATION_IDS.every(id => typeof preset.generation?.[id] ===
            (["model", "sampler", "noise_schedule"].includes(id) ? "string" : "number") &&
            (typeof preset.generation[id] !== "number" || Number.isFinite(preset.generation[id]))) &&
            TEST_PROMPT_IDS.every(id => typeof preset.prompt?.[id] === "string");
        if (!valid) throw new Error("잘못된 프리셋 설정");
        for (const id of TEST_GENERATION_IDS) setTestField(id, preset.generation[id]);
        for (const id of TEST_PROMPT_IDS) setTestField(id, preset.prompt[id]);
        loadWeightFields("test-", preset.prompt);
        testDimension = "height";
        testInitialized = true;
        syncTestSettingsSummary();
        showTemporaryStatus(status, "프리셋 불러오기 완료!");
    } catch (error) {
        setStatus(status, "프리셋 불러오기 실패: " + error.message, "error");
    } finally {
        testPresetBusy = false;
        syncTestControls();
    }
}

/** 테스트 설정의 활성 프리셋 편집 화면 복사 및 미저장 상태 유지. */
async function exportTestPreset() {
    if (getInput("test-export-preset").disabled) return;
    normalizeResolutionFields("test-", testDimension, true);
    const {data, invalid} = collectTestInput("");
    if (invalid) {
        testSettingsExpanded = true;
        syncTestSettingsSummary();
        invalid.focus();
        setStatus(getInput("test-generation-status"), "잘못된 숫자 입력값을 확인하세요.", "error");
        return;
    }
    const ids = [...TEST_GENERATION_IDS, ...TEST_PROMPT_IDS, ...WEIGHT_IDS];
    const target = settings.activePreset;
    const dirty = ids.some(id => getInput(id).value !== settings.savedFields[id]);
    testPresetBusy = true;
    syncTestControls();
    try {
        if (dirty) {
            const confirmed = await askAction("프리셋으로 내보내기",
                "'" + target + "'의 저장되지 않은 생성 및 프롬프트 설정을 테스트 값으로 바꿀까요?\n설정 저장 전에는 실제 프리셋에 반영되지 않아요.",
                {confirm: "내보내기"});
            if (!confirmed) return;
        }
        if (!settings.ready || settings.busy || settings.activePreset !== target || !queueConnected || updater.restarting) return;
        selectTab("settings");
        settings.applyDraft(data, ids, testDimension);
        showTemporaryStatus(getInput("save-status"), "'" + target + "' 편집 화면으로 내보냈어요. 설정 저장을 눌러 반영하세요.");
    } finally {
        testPresetBusy = false;
        syncTestControls();
    }
}

/** 입력한 테스트 값의 스냅샷 구성 및 수치 검증. */
function collectTestInput(token) {
    const generation = {};
    let invalid = null;
    for (const id of TEST_GENERATION_IDS) {
        const field = getInput("test-" + id);
        const numeric = field.type === "number";
        const value = numeric ? field.valueAsNumber : field.value;
        const valid = !numeric || (Number.isFinite(value) &&
            (!["width", "height", "steps"].includes(id) || Number.isSafeInteger(value)));
        field.setAttribute("aria-invalid", String(!valid));
        if (!valid && invalid === null) invalid = field;
        generation[id] = value;
    }
    for (const id of WEIGHT_NUMBER_IDS) {
        const field = getInput("test-" + id);
        const valid = field.value !== "" && field.validity.valid;
        field.setAttribute("aria-invalid", String(!valid));
        if (!valid && invalid === null) {
            syncWeightCard("test-", true);
            invalid = field;
        }
    }
    const data = {
        token, generation,
        prompt_settings: {...Object.fromEntries(TEST_PROMPT_IDS.map(id => [id, getInput("test-" + id).value])), ...collectWeights("test-")},
        ...Object.fromEntries(TEST_SCENE_IDS.map(id => [id, getInput("test-" + id).value]))
    };
    const result = {data, invalid};

    return result;
}

/** 이전 이미지 URL 해제 및 최신 결과 표시. */
function setTestResult(blob, imageId = null) {
    const image = getInput("test-result-image");
    const open = getInput("test-result-open");
    open.hidden = true;
    image.removeAttribute("src");
    if (testResultUrl !== null) URL.revokeObjectURL(testResultUrl);
    testResultUrl = blob === null ? null : URL.createObjectURL(blob);
    testResultImageId = imageId;
    if (testResultUrl !== null) image.src = testResultUrl;
    open.hidden = testResultUrl === null;
    getInput("test-result-empty").hidden = testResultUrl !== null;
    syncTestControls();
}

/** 현재 테스트 요청에 해당하는 최신 중간 프리뷰만 반영. */
async function loadTestPreview(revision, token) {
    try {
        const response = await fetch("/generation/preview/" + revision, {
            cache: "no-store", headers: {"X-Naify-Action": "read-preview"}
        });
        if (!response.ok) return;
        const blob = await response.blob();
        const request = testRequests.get(token);
        if (testResultImageId === null && request?.sequence === testDisplayedSequence &&
            testPreviewRevision === revision && queueConnected &&
            queueState.active?.test_token === token) setTestResult(blob);
    } catch (error) {
        // 중간 프리뷰 오류와 최종 생성 결과의 분리.
    }
}

/** 공유 대기열에서 이 화면의 활성 테스트 요청 표시. */
function syncTestProgress() {
    const active = queueConnected && testRequests.has(queueState.active?.test_token) ? queueState.active : null;
    if (active === null) {
        if (testResultResolution === null) {
            const next = testRequests.values().next().value;
            if (next && next.sequence > testDisplayedSequence) showTestRequest(next);
        }
        return;
    }
    const request = testRequests.get(active.test_token);
    if (request.sequence > testDisplayedSequence) showTestRequest(request);
    if (request.sequence === testDisplayedSequence && active.preview_revision > 0 && active.preview_revision !== testPreviewRevision) {
        testPreviewRevision = active.preview_revision;
        loadTestPreview(testPreviewRevision, active.test_token);
    }
}

/** 임시 입력 스냅샷으로 신규 생성 요청 등록 및 순차 결과 표시. */
async function generateTestImage() {
    if (getInput("test-generate").disabled) return;
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
    normalizeResolutionFields("test-", testDimension, true);
    syncTestSettingsSummary();
    const {data, invalid} = collectTestInput(token);
    const status = getInput("test-generation-status");
    if (invalid) {
        testSettingsExpanded = true;
        syncTestSettingsSummary();
        invalid.focus();
        setStatus(status, "잘못된 숫자 입력값을 확인하세요.", "error");
        return;
    }
    const quality = getInput("test_webp_quality");
    const qualityValue = quality.valueAsNumber;
    const qualityValid = Number.isInteger(qualityValue) && qualityValue >= 1 && qualityValue <= 100;
    quality.setAttribute("aria-invalid", String(!qualityValid));
    if (!qualityValid) {
        quality.focus();
        setStatus(getInput("test-cache-action-status"), "WebP 압축 품질은 1~100의 정수로 입력하세요.", "error");
        return;
    }
    data.webp_quality = qualityValue;
    const sequence = ++testRequestSequence;
    const request = {sequence, width: data.generation.width, height: data.generation.height};
    const firstPending = testRequests.size === 0;
    testRequests.set(token, request);
    if (firstPending) showTestRequest(request);
    setStatus(status, "");
    syncTestControls();
    syncTestProgress();
    try {
        const response = await fetch("/test/generate", {
            method: "POST", headers: {
                "Content-Type": "application/json",
                "X-Naify-Action": "test-generate",
                "X-Naify-Resolution-Priority": testDimension
            }, body: JSON.stringify(data)
        });
        if (!response.ok) throw new Error(await getResponseError(response));
        const blob = await response.blob();
        const imageId = response.headers.get("X-Naify-Image-Id");
        if (!/^[0-9a-f]{64}$/.test(imageId ?? "")) throw new Error("잘못된 이미지 ID");
        // 다음 작업의 중간 프리뷰를 이전 작업의 지연 응답으로 덮어쓰는 상황 방지.
        if (sequence >= testDisplayedSequence) {
            testDisplayedSequence = sequence;
            testPreviewRevision = 0;
            testResultResolution = {width: request.width, height: request.height};
            setTestPreviewRatio(request.width, request.height);
            setTestResult(blob, imageId);
        }
    } catch (error) {
        setStatus(status, "테스트 생성 실패: " + error.message, "error");
        if (sequence === testDisplayedSequence) {
            testResultResolution = null;
            setTestResult(null);
            syncTestSettingsSummary();
        }
    } finally {
        testRequests.delete(token);
        syncTestControls();
        syncTestProgress();
        if (currentTab === "test") loadTestCache();
    }
}

/** 테스트 캐시 전용 이미지 URL 구성. */
function getTestImageUrl(image) {
    const url = "/test-cache/image/" + encodeURIComponent(image.id) + "?v=" + encodeURIComponent(image.modified_at);
    return url;
}

/** 테스트 이미지 상세 모달 및 선택 상태 반영. */
function showTestImage(image) {
    testSelectedImage = image;
    getInput("test-image-preview").src = getTestImageUrl(image);
    setStatus(getInput("test-image-status"), "");
    const dialog = getInput("test-image-dialog");
    if (!dialog.open) dialog.showModal();
    syncTestControls();
}

/** 테스트 캐시 썸네일과 설정 불러오기 및 삭제 버튼 구성. */
function createTestImageCard(image) {
    const item = document.createElement("figure");
    item.dataset.testImageId = image.id;
    item.dataset.imageUrl = getTestImageUrl(image);
    const open = document.createElement("button");
    open.type = "button";
    open.className = "test-thumbnail-open";
    open.setAttribute("aria-label", "테스트 이미지 상세 보기");
    const preview = document.createElement("img");
    preview.alt = "테스트 이미지";
    loadThumbnail(preview, item.dataset.imageUrl);
    open.appendChild(preview);
    open.addEventListener("click", () => {
        const current = testCacheImageIndex.get(image.id);
        if (current) showTestImage(current);
    });
    const actions = document.createElement("div");
    actions.className = "test-thumbnail-actions";
    const restore = document.createElement("button");
    restore.type = "button";
    restore.className = "cache-action-button";
    restore.textContent = "설정 불러오기";
    restore.dataset.testAction = "restore";
    restore.addEventListener("click", () => {
        const current = testCacheImageIndex.get(image.id);
        if (current) restoreTestImage(current);
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "cache-action-button";
    remove.dataset.testAction = "delete";
    remove.title = "이미지 삭제";
    remove.setAttribute("aria-label", "테스트 이미지 삭제");
    remove.appendChild(createCacheActionIcon("delete"));
    remove.addEventListener("click", () => {
        const current = testCacheImageIndex.get(image.id);
        if (current) deleteTestImage(current);
    });
    actions.append(restore, remove);
    const thumbnail = document.createElement("div");
    thumbnail.className = "test-favorite-thumbnail";
    thumbnail.append(open, createFavoriteButton(image, true));
    item.append(thumbnail, actions);

    return item;
}

/** 테스트 캐시 전체 슬롯 및 독립 필터 반영. */
function renderTestCache() {
    updateFavoriteFilter("test-cache", testCacheImages, testFavoritesOnly);
    const images = testCacheImages.filter(image => !testFavoritesOnly || image.favorite === true);
    testGallery.setImages(images, {emptyText: testFavoritesOnly ? "즐겨찾기 이미지가 없습니다." : "생성된 테스트 이미지가 없습니다."});
    syncTestControls();
}

/** 테스트 캐시 목록과 독립적인 사용량 조회. */
async function loadTestCache() {
    if (currentTab !== "test") return;
    const version = ++testCacheVersion;
    const status = getInput("test-cache-status");
    try {
        const response = await fetch("/test-cache/status", {
            cache: "no-store", headers: {"X-Naify-Action": "read-test-cache"}
        });
        if (!response.ok) throw new Error(await getResponseError(response));
        const data = await response.json();
        if (version !== testCacheVersion || currentTab !== "test") return;
        if (!Array.isArray(data.images) || !Number.isFinite(data.cache_size) || data.cache_size < 0 ||
            !Number.isFinite(data.max_cache_size) || data.max_cache_size <= 0 ||
            !data.images.every(image => /^[0-9a-f]{64}$/.test(image.id) && Number.isFinite(image.modified_at))) {
            throw new Error("잘못된 이미지 목록");
        }
        setTestCacheImages(data.images);
        if (testSelectedImage !== null) testSelectedImage = testCacheImageIndex.get(testSelectedImage.id) ?? null;
        const ratio = data.cache_size / data.max_cache_size * 100;
        const meter = getInput("test-cache-meter");
        syncCacheMeter(meter, "test-cache-meter-fill", ratio);
        getInput("test-cache-usage").textContent = (data.cache_size / 1048576).toFixed(2) + " MB / " + (data.max_cache_size / 1048576) + " MB";
        setStatus(status, "테스트 이미지 " + data.images.length + "개");
        renderTestCache();
    } catch (error) {
        if (version === testCacheVersion && currentTab === "test") setStatus(status, "테스트 이미지 목록 조회 실패", "error");
    }
}

/** 이미지 생성 당시 설정만 테스트 입력으로 복원. */
async function restoreTestImage(image) {
    if (testCacheBusy || !queueConnected || updater.restarting) return;
    testCacheBusy = true;
    syncTestControls();
    const dialog = getInput("test-image-dialog");
    const status = dialog.open ? getInput("test-image-status") : getInput("test-cache-action-status");
    try {
        const response = await fetch("/test-cache/image/" + image.id + "/metadata", {
            cache: "no-store", headers: {"X-Naify-Action": "read-metadata"}
        });
        if (!response.ok) throw new Error(await getResponseError(response));
        const result = await response.json();
        const metadata = result.metadata;
        if (!result.available || !metadata ||
            !TEST_GENERATION_IDS.every(id => typeof metadata.generation?.[id] === (["model","sampler","noise_schedule"].includes(id) ? "string" : "number")) ||
            !TEST_PROMPT_IDS.every(id => typeof metadata.prompt_settings?.[id] === "string") ||
            !TEST_SCENE_IDS.every(id => typeof metadata[id] === "string")) throw new Error("생성 당시 설정 없음");
        for (const id of TEST_GENERATION_IDS) setTestField(id, metadata.generation[id]);
        for (const id of TEST_PROMPT_IDS) setTestField(id, metadata.prompt_settings[id]);
        loadWeightFields("test-", metadata.prompt_settings);
        for (const id of TEST_SCENE_IDS) setTestField(id, metadata[id]);
        getInput("test-characters").open = TEST_SCENE_IDS.slice(1).some(id => metadata[id] !== "");
        testDimension = "height";
        testInitialized = true;
        syncTestSettingsSummary();
        updateTestUrlExample();
        if (dialog.open) dialog.close();
        selectTab("test");
        getInput("dashboard-content").scrollTop = 0;
        showTemporaryStatus(getInput("test-generation-status"), "이미지 설정 불러오기 완료!");
    } catch (error) {
        showTemporaryStatus(status, "설정 불러오기 실패: " + error.message);
    } finally {
        testCacheBusy = false;
        syncTestControls();
    }
}

/** 테스트 이미지 개별 또는 전체 삭제 및 목록 갱신. */
async function deleteTestImage(image = null) {
    if (testCacheBusy || !queueConnected || updater.restarting) return;
    if (image !== null && (testCacheImageIndex.get(image.id)?.favorite || favoriteRequests.has("test:" + image.id))) return;
    const confirmed = image === null ? await askAction("테스트 이미지 전체 삭제", "테스트 이미지를 모두 삭제하시겠습니까?", {danger:true, confirm:"즐겨찾기 제외 전체 삭제", favorites:true}) : true;
    if (!confirmed) return;
    if (testCacheBusy || !queueConnected || updater.restarting) return;
    testCacheBusy = true;
    syncTestControls();
    const dialog = getInput("test-image-dialog");
    const status = dialog.open ? getInput("test-image-status") : getInput("test-cache-action-status");
    try {
        const response = await fetch(image === null ? "/test-cache?include_favorites=" + String(confirmed === "include-favorites") : "/test-cache/image/" + image.id, {
            method: "DELETE", headers: {"X-Naify-Action": image === null ? "clear-test-cache" : "delete-test-image"}
        });
        if (!response.ok) throw new Error(await getResponseError(response));
        if (dialog.open) dialog.close();
        showTemporaryStatus(getInput("test-cache-action-status"), "테스트 이미지 삭제 완료");
        await loadTestCache();
    } catch (error) {
        showTemporaryStatus(status, "테스트 이미지 삭제 실패: " + error.message);
    } finally {
        testCacheBusy = false;
        syncTestControls();
    }
}

/** 테스트 프롬프트 탭 및 독립 생성·캐시 조작 이벤트 연결. */
function initializeTestGeneration() {
    bindPromptTabs("test-", (name, focus) => syncPromptTabs("test-", name, focus));
    initializeResolutionControls("test-", dimension => { testDimension = dimension; }, syncTestSettingsSummary);
    for (const id of TEST_GENERATION_IDS.filter(id => id !== "width" && id !== "height")) {
        getInput("test-" + id).addEventListener("input", () => {
            getInput("test-" + id).removeAttribute("aria-invalid");
            syncTestSettingsSummary();
        });
    }
    getInput("test-swap-resolution").addEventListener("click", () => {
        const width = getInput("test-width");
        const height = getInput("test-height");
        [width.value, height.value] = [height.value, width.value];
        testDimension = testDimension === "width" ? "height" : "width";
        normalizeResolutionFields("test-", testDimension, true);
        syncTestSettingsSummary();
    });
    getInput("test-settings-toggle").addEventListener("click", () => {
        testSettingsExpanded = !testSettingsExpanded;
        syncTestSettingsSummary();
    });
    testCompactQuery.addEventListener("change", () => {
        testSettingsExpanded = !testCompactQuery.matches;
        syncTestSettingsSummary();
        syncTestResultPlacement();
    });
    for (const id of TEST_SCENE_IDS) getInput("test-" + id).addEventListener("input", updateTestUrlExample);
    getInput("test-url-copy").addEventListener("click", async () => {
        const status = getInput("test-url-status");
        try {
            await navigator.clipboard.writeText(getInput("test-url-preview").textContent);
            showTemporaryStatus(status, "예시 Markdown 복사 완료");
        } catch (error) {
            showTemporaryStatus(status, "복사 실패 · 예시를 직접 선택해 복사해 주세요.");
        }
    });
    syncTestSettingsSummary();
    updateTestUrlExample();
    syncTestResultPlacement();
    getInput("test-load-preset").addEventListener("click", loadTestPreset);
    getInput("test-export-preset").addEventListener("click", exportTestPreset);
    getInput("test-generate").addEventListener("click", generateTestImage);
    getInput("test_webp_quality").addEventListener("input", () => {
        getInput("test_webp_quality").removeAttribute("aria-invalid");
        setStatus(getInput("test-cache-action-status"), "");
    });
    getInput("test-result-image").addEventListener("load", () => {
        const image = getInput("test-result-image");
        if (testResultImageId === null || image.src !== testResultUrl || !image.naturalWidth || !image.naturalHeight) return;
        testResultResolution = {width: image.naturalWidth, height: image.naturalHeight};
        setTestPreviewRatio(image.naturalWidth, image.naturalHeight);
    });
    getInput("test-result-open").addEventListener("click", () => {
        const image = testCacheImageIndex.get(testResultImageId);
        if (image) showTestImage(image);
    });
    getInput("test-image-favorite").addEventListener("click", () => {
        if (testSelectedImage) toggleCacheFavorite(testSelectedImage, true);
    });
    getInput("test-cache-refresh").addEventListener("click", loadTestCache);
    getInput("test-cache-clear").addEventListener("click", () => deleteTestImage());
    const dialog = getInput("test-image-dialog");
    getInput("test-image-close").addEventListener("click", () => dialog.close());
    getInput("test-image-restore").addEventListener("click", () => {
        if (testSelectedImage) restoreTestImage(testSelectedImage);
    });
    getInput("test-image-delete").addEventListener("click", () => {
        if (testSelectedImage) deleteTestImage(testSelectedImage);
    });
    dialog.addEventListener("close", () => {
        testSelectedImage = null;
        getInput("test-image-preview").removeAttribute("src");
        syncTestControls();
    });
}

// 12. 서버 포트 상태 및 화면 초기화.
let imageOrigin = window.location.origin;
let tutorialPromptTemplate = "";
let portPollBusy = false;

/** 실제 바인딩 상태에 맞춘 복사 프롬프트 및 테스트 URL 갱신. */
function applyImageOrigin() {
    if (tutorialPromptTemplate) getInput("tutorial-prompt").value = tutorialPromptTemplate.replace("http://127.0.0.1/", imageOrigin + "/");
    updateTestUrlExample();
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
    onBusyChanged: syncTestControls,
    onConfigLoaded: () => {
        if (currentTab === "test" && !testInitialized) loadSavedTestSettings();
        updateCacheMeter();
    },
    refreshCache: loadCacheGallery,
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
        syncTestControls();
        syncRegenerationButtons();
        syncCancelButton();
    }
});
mountFrames();
mountFields();

for (const id of ["image-dialog-favorite", "test-image-favorite"]) {
    getInput(id).appendChild(createCacheActionIcon("favorite"));
}
for (const prefix of ["cache", "test-cache"]) getInput(prefix + "-filter-favorite").prepend(createCacheActionIcon("favorite"));
initializeActionDialog();
initializeDialogDismissal();
initializeWeightCard("", () => settings.syncDirty());
initializeWeightCard("test-");
initializeTestGeneration();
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
for (const [prefix, test] of [["cache", false], ["test-cache", true]]) {
    for (const [suffix, only] of [["all", false], ["favorite", true]]) {
        getInput(prefix + "-filter-" + suffix).addEventListener("click", () => {
            if (test) {
                if (testFavoritesOnly === only) return;
                testFavoritesOnly = only;
                renderTestCache();
            } else {
                if (cacheFavoritesOnly === only) return;
                cacheFavoritesOnly = only;
                if (only) clearLiveGeneration();
                else syncLiveGeneration();
                getInput("cache-gallery-scroll").scrollTop = 0;
                renderVisibleCache();
                syncImageNavigation();
            }
        });
    }
}
getInput("cache-sort").addEventListener("change", () => {
    renderVisibleCache();
    syncImageNavigation();
});
initializeCacheColumns();
cacheGallery = new Gallery(getInput("cache-gallery"), {
    root: getInput("cache-gallery-scroll"), idKey: "imageId", idAttribute: "data-image-id",
    getUrl: getCacheImageUrl, getImage: id => cacheImageIndex.get(id),
    createThumbnail: createCacheImageElement, isActive: () => currentTab === "cache", onHydrate: syncCacheItem
});
testGallery = new Gallery(getInput("test-cache-gallery"), {
    root: getInput("dashboard-content"), idKey: "testImageId", idAttribute: "data-test-image-id",
    getUrl: getTestImageUrl, getImage: id => testCacheImageIndex.get(id),
    createThumbnail: createTestImageCard, isActive: () => currentTab === "test", onBatch: syncTestControls
});
getInput("image-prev").addEventListener("click", () => navigateImage(-1));
getInput("image-next").addEventListener("click", () => navigateImage(1));
getInput("copy-metadata").addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(getInput("image-metadata").textContent);
        showTemporaryStatus(getInput("image-dialog-status"), "메타데이터 복사 완료");
    } catch (error) {
        showTemporaryStatus(getInput("image-dialog-status"), "메타데이터 복사 실패");
    }
});
getInput("log-filter").addEventListener("change", applyLogFilter);
getInput("copy-logs").addEventListener("click", copyVisibleLogs);
getInput("log-autoscroll").addEventListener("change", applyLogFilter);
getInput("image-dialog-close").addEventListener("click", () => getInput("image-dialog").close());
getInput("image-dialog-favorite").addEventListener("click", () => {
    const image = cacheImageIndex.get(selectedCacheImage?.id);
    if (image) toggleCacheFavorite(image);
});
getInput("image-dialog").addEventListener("close", () => {
    imageDialogVersion += 1;
    selectedCacheImage = null;
    selectedImageRegenerable = false;
    getInput("image-dialog-preview").removeAttribute("src");
});
getInput("image-regenerate-original").addEventListener("click", () => regenerateSelectedImage("original"));
getInput("image-regenerate-current").addEventListener("click", () => regenerateSelectedImage("current"));
getInput("image-delete").addEventListener("click", () => {
    if (selectedCacheImage) deleteCachedImage(selectedCacheImage);
});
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
getInput("image-dialog-copy").addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(getInput("image-dialog-path").value);
        showTemporaryStatus(getInput("image-dialog-status"), "경로를 복사했습니다.");
    } catch (error) {
        showTemporaryStatus(getInput("image-dialog-status"), "경로 복사에 실패했습니다.");
    }
});
getInput("api-key-toggle").addEventListener("click", () => setApiKeyExpanded(getInput("api-key-fields").hidden));
getInput("save-api-key").addEventListener("click", () => saveApiKey(showTemporaryStatus));
getInput("refresh-cache").addEventListener("click", loadCacheGallery);
getInput("clear-cache").addEventListener("click", clearAllCache);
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
