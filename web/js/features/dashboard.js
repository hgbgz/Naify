import { getInput } from "../core/utils.js";
import { TabGroup } from "../components/tabs.js";
import { Frame } from "../components/frame.js";

/** 탭·화면 배치 및 설정 카드 표시 상태의 소유자. */
export function createDashboard(hooks) {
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
        hooks.onCacheTab(name === "cache", previousIndex === TAB_NAMES.indexOf("cache"));
        if (name === "settings") resizeVisiblePrompt();
        hooks.onTestTab(name === "test", previousIndex === TAB_NAMES.indexOf("test"));
        hooks.onTabChanged();
        if (direction !== 0) getInput("dashboard-content").scrollTop = 0;
        if (name === "logs") hooks.onLogsTab();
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
    function setSettingsCollapsed(name, collapsed) {
        if (collapsed) collapsedSettings.add(name);
        else collapsedSettings.delete(name);
        syncSettingsCollapse();
    }
    function bind() {
        initializeTabs();
        initializeDashboard();
        initializePromptTabs();
        initializeSettingsCollapse();
    }
    return Object.freeze({bind, select: selectTab, setCollapsed: setDashboardCollapsed,
        get activeTab() { return currentTab; },
        resizePrompt: resizeVisiblePrompt, selectPrompt: selectPromptTab,
        setSettingsCollapsed, isSettingsCollapsed: name => collapsedSettings.has(name)});
}
