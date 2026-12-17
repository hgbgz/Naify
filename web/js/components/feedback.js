import { getInput } from "../core/utils.js";

/** 메시지의 의미에 따른 상태 색상 동기화. */
export function setStatus(element, message, kind = "neutral") {
    element.textContent = message;
    for (const type of ["success", "warning", "error"]) {
        element.classList.toggle("status-" + type, kind === type);
    }
}

/** 일반·테스트 캐시의 동일 단위, 소수점 및 미확인 상태 표현. */
export function formatCacheUsage(size, limit) {
    const ratio = size === null || limit === null || limit <= 0 ? null : size / limit * 100;
    const label = ratio === null ? "저장된 용량 확인 중..." :
        `${(size / 1048576).toFixed(2)} / ${(limit / 1048576).toFixed(2)} MB · ${ratio.toFixed(1)}%`;
    const usage = {ratio, label};
    return usage;
}

/** 공통 캐시 사용량 바 및 접근성 상태 반영. */
export function syncCacheMeter(meter, fill, ratio) {
    getInput(fill).style.width = Math.min(100, ratio ?? 0) + "%";
    if (ratio === null) meter.removeAttribute("aria-valuenow");
    else meter.setAttribute("aria-valuenow", String(Math.min(100, Math.round(ratio))));
    meter.classList.toggle("over-limit", ratio !== null && ratio > 100);
}


/** 상태 메시지별 자동 숨김과 변경 통지. */
export class StatusFeedback {
    #timers = new WeakMap();
    #onChange;
    constructor(onChange = () => {}) { this.#onChange = onChange; }
    cancel(element) {
        clearTimeout(this.#timers.get(element));
        this.#timers.delete(element);
    }
    /** 지정 시간 동안 작업 결과 표시. */
    show(element, message, delay = 4000) {
        clearTimeout(this.#timers.get(element));
        setStatus(element, message, /실패|오류|못했습니다|잘못된/.test(message) ? "error" : /완료|저장됨|변경되었|취소했습니다|복사했습니다/.test(message) ? "success" : "neutral");
        const timer = setTimeout(() => {
            if (element.textContent === message) element.textContent = "";
            this.#timers.delete(element);
            this.#onChange(element);
        }, delay);
        this.#timers.set(element, timer);
        this.#onChange(element);
    }
}
