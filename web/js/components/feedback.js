import { getInput } from "../core/utils.js";

/** 메시지의 의미에 따른 상태 색상 동기화. */
export function setStatus(element, message, kind = "neutral") {
    element.textContent = message;
    for (const type of ["success", "warning", "error"]) {
        element.classList.toggle("status-" + type, kind === type);
    }
}

/** 공통 캐시 사용량 바 및 접근성 상태 반영. */
export function syncCacheMeter(meter, fill, ratio) {
    getInput(fill).style.width = Math.min(100, ratio ?? 0) + "%";
    if (ratio === null) meter.removeAttribute("aria-valuenow");
    else meter.setAttribute("aria-valuenow", String(Math.min(100, Math.round(ratio))));
    meter.classList.toggle("over-limit", ratio !== null && ratio > 100);
}

