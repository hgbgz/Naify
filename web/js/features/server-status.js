import { getInput } from "../core/utils.js";
import { askAction } from "../components/dialog.js";
import { setStatus } from "../components/feedback.js";

/** 이미지 요청 주소 및 포트 조회의 단일 소유자. */
export function createServerStatus(hooks) {
    let imageOrigin = window.location.origin;
    let portPollBusy = false;
    const shutdown = getInput("server-shutdown");
    shutdown.addEventListener("click", async () => {
        if (shutdown.disabled || shutdown.hidden) return;
        const confirmed = await askAction("서버 종료",
            "새 이미지 요청을 차단하고 대기 중인 작업까지 마친 뒤 서버를 종료합니다. 모든 탭의 연결이 끊깁니다.",
            {danger: true, confirm: "서버 종료"});
        if (!confirmed) return;
        shutdown.disabled = true;
        try {
            const response = await fetch("/shutdown", {method: "POST"});
            if (!response.ok && response.status !== 409) throw new Error();
        } catch {
            shutdown.disabled = false;
            hooks.onShutdownError();
            return;
        }
        stop();
        hooks.onShutdown();
        getInput("connection-help").hidden = true;
        setStatus(getInput("log-connection-status"), "● 종료 요청 완료", "neutral");
    });
    
    /** 실제 바인딩 상태에 맞춘 복사 프롬프트 및 테스트 URL 갱신. */
    function applyImageOrigin() {
        hooks.onOriginChanged();
    }
    
    /** 80번 포트 복구 상태 조회 및 안전한 8000번 대체 주소 제공. */
    async function refreshServerPort() {
        if (portPollBusy || hooks.restarting()) return;
        portPollBusy = true;
        const status = getInput("overview-port-status");
        try {
            const response = await fetch("/server/status", {cache: "no-store"});
            if (!response.ok) throw new Error("Port status unavailable");
            const data = await response.json();
            shutdown.hidden = data.manual_shutdown !== true;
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
    let timer = null;
    function start() {
        if (timer !== null) return;
        refreshServerPort();
        timer = setInterval(refreshServerPort, 3000);
    }
    function stop() {
        clearInterval(timer);
        timer = null;
    }
    return Object.freeze({start, stop, get imageOrigin() { return imageOrigin; }});
}
