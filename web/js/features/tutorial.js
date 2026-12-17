import { getInput } from "../core/utils.js";
import { setApiKeyExpanded } from "./api-key.js";
import { presetRequest } from "./settings.js";

export function createTutorial({dashboard, settings, showTemporaryStatus, getImageOrigin}) {
    const bubble = getInput("tutorial-dialog");
    const ring = getInput("tour-ring");
    const prompt = getInput("tutorial-prompt");
    const base = getInput("base_prompt");
    const keyStatus = getInput("api-key-status");
    const launcher = getInput("tutorial-open");
    const next = getInput("tutorial-next");
    const titles = ["NovelAI API 키 등록", "기본 그림체 작성", "크랙에 출력 규칙 붙여넣기", "크랙에서 첫 그림 받기"];
    const tutorialPromptTemplate = prompt.value;
    function updateOrigin() {
        prompt.value = tutorialPromptTemplate.replace("http://127.0.0.1/", getImageOrigin() + "/");
    }
    updateOrigin();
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
        dashboard.select("settings");
        dashboard.setCollapsed(step === 3 ? false : wasCollapsed);
        if (step === 0) setApiKeyExpanded(true);
        if (step === 1) {
            dashboard.setSettingsCollapsed("prompt", false);
            dashboard.selectPrompt("base");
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
        dashboard.setSettingsCollapsed("prompt", wasPromptCollapsed);
        dashboard.setCollapsed(wasCollapsed);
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
        wasPromptCollapsed = dashboard.isSettingsCollapsed("prompt");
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
                showTemporaryStatus(getInput("rules-status"), "출력 규칙을 복사했어요.", "success");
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
    return Object.freeze({updateOrigin});
}
