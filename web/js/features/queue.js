import { getInput } from "../core/utils.js";
import { getResponseError } from "../core/api.js";
import { askAction } from "../components/dialog.js";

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

/** 수신한 JSON 스냅샷의 한 번만 수행하는 재귀 동결. */
function freezeSnapshot(value) {
    if (value !== null && typeof value === "object") {
        for (const child of Object.values(value)) freezeSnapshot(child);
        Object.freeze(value);
    }
    return value;
}

/** 생성 대기열 스냅샷과 표시 상태의 단일 소유자. */
export function createQueue(hooks) {
    /** 현재 생성 작업을 제외한 대기 요청 취소. */
    async function cancelPendingGenerationRequests() {
        if (cancelBusy || !queueConnected || hooks.restarting() || queueState.count === 0) return;
        const confirmed = await askAction("대기 요청 취소", "대기 중인 이미지 생성 요청을 모두 취소하시겠습니까?\n현재 생성 중인 이미지는 계속 처리됩니다.", {danger:true, confirm:"대기 취소"});
        if (!confirmed || cancelBusy || !queueConnected || hooks.restarting() || queueState.count === 0) return;
    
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
            hooks.showStatus(statusElement, `대기 요청 ${result.cancelled_count}건을 취소했습니다.`, "success");
        } catch (error) {
            hooks.showStatus(statusElement, `대기 요청 취소 결과 확인 실패: ${error.message}`, "warning");
            console.error("[Naify] 대기 요청 취소 실패:", error);
        } finally {
            cancelBusy = false;
            syncCancelButton();
        }
    }
    
    let queueState = freezeSnapshot({ active: null, waiting: [], count: 0, cache_revision: 0 });
    const QUEUE_DISPLAY_LIMIT = 6;
    let queueLayoutKey = null;
    let queueConnected = false;
    let cancelBusy = false;
    
    /** 연결 상태와 대기 요청 존재 여부에 따른 취소 버튼 갱신. */
    function syncCancelButton() {
        getInput("cancel-pending-button").disabled = cancelBusy || !queueConnected || hooks.restarting() || queueState.count === 0;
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
        queueState = freezeSnapshot(snapshot);
        renderGenerationQueue();
        hooks.onSnapshot(reconnected);
    
        const finished = previousActive !== null && (snapshot.active === null ||
            previousActive.id !== snapshot.active.id || previousActive.started_at !== snapshot.active.started_at);
        const testRevision = snapshot.test_cache_revision ?? snapshot.cache_revision;
        const normalChanged = (finished && !previousActive.test_token) ||
            (lastCacheRevision !== null && snapshot.cache_revision !== lastCacheRevision);
        const testChanged = (finished && !!previousActive.test_token) ||
            (lastTestRevision !== null && testRevision !== lastTestRevision);
        if (normalChanged || testChanged) hooks.onCacheChanged(normalChanged, testChanged);
        lastTestRevision = testRevision;
        lastCacheRevision = snapshot.cache_revision;
    }
    let lastCacheRevision = null;
    let lastTestRevision = null;
    let timer = null;
    function disconnect() {
        queueConnected = false;
        getInput("overview-active").textContent = "—";
        getInput("overview-active").classList.remove("is-active");
        getInput("overview-waiting").textContent = "—";
        getInput("generation-queue-summary").textContent = "마지막 상태";
        syncCancelButton();
        hooks.onDisconnect();
    }
    function bind() {
        getInput("cancel-pending-button").addEventListener("click", cancelPendingGenerationRequests);
        startTimer();
    }
    function startTimer() {
        if (timer === null) timer = setInterval(updateGenerationTimer, 100);
    }
    function stopTimer() {
        clearInterval(timer);
        timer = null;
    }
    return Object.freeze({bind, receive: receiveQueueSnapshot, disconnect, syncControls: syncCancelButton,
        startTimer, stopTimer, get connected() { return queueConnected; },
        get snapshot() { return queueState; }});
}
