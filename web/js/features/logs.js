import { getInput } from "../core/utils.js";

/** 로그 표시, 필터 및 재연결 중복 제거 상태의 소유자. */
export function createLogs(hooks) {
    let lastRenderedId = 0;
    let instance = null;
    function setInstance(id) {
        if (instance !== null && instance !== id) {
            lastRenderedId = 0;
            getInput("server-log-output").replaceChildren();
        }
        instance = id;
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
        if (hooks.active() && getInput("log-autoscroll").checked) output.scrollTop = output.scrollHeight;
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
            hooks.showStatus(getInput("log-action-status"), "로그 복사 완료", "success");
        } catch (error) {
            hooks.showStatus(getInput("log-action-status"), "로그 복사 실패", "error");
        }
    }
    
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
    function enter() {
        const output = getInput("server-log-output");
        if (getInput("log-autoscroll").checked) output.scrollTop = output.scrollHeight;
    }
    function bind() {
        getInput("log-filter").addEventListener("change", applyLogFilter);
        getInput("copy-logs").addEventListener("click", copyVisibleLogs);
        getInput("log-autoscroll").addEventListener("change", applyLogFilter);
        enableLogResize();
    }
    return Object.freeze({bind, enter, setInstance, receive: renderServerLog});
}
