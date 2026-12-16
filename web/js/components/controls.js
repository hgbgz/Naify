import { getInput } from "../core/utils.js";
import { Frame } from "./frame.js";

export const WEIGHT_IDS = ["url_prompt_weight_enabled", "url_prompt_weight", "url_character_weight"];
export const WEIGHT_NUMBER_IDS = WEIGHT_IDS.slice(1);

/** 가중치 설정의 입력값과 카드 상태 동기화. */
export function syncWeightCard(prefix, expand = null) {
    const toggle = getInput(prefix + WEIGHT_IDS[0]);
    const enabled = toggle.value === "true";
    const collapse = getInput(prefix + "weight-collapse");
    const expanded = enabled && (expand ?? collapse.getAttribute("aria-expanded") === "true");
    toggle.textContent = enabled ? "ON" : "OFF";
    toggle.setAttribute("aria-checked", String(enabled));
    collapse.disabled = !enabled || toggle.disabled;
    Frame.setExpanded(collapse, expanded);
    getInput(prefix + "weight-card").classList.toggle("weight-off", !enabled);
    const summary = getInput(prefix + "weight-summary");
    summary.hidden = !enabled || expanded;
    summary.textContent = "공통 " + getInput(prefix + WEIGHT_IDS[1]).value + " · 캐릭터 " + getInput(prefix + WEIGHT_IDS[2]).value;
    for (const id of WEIGHT_NUMBER_IDS) {
        const number = getInput(prefix + id);
        const range = getInput(prefix + id + "-range");
        number.disabled = !enabled || toggle.disabled;
        range.disabled = number.disabled;
        if (number.value !== "" && number.validity.valid) range.value = number.value;
    }
}

/** 저장된 가중치 또는 이전 설정의 기본값 반영. */
export function loadWeightFields(prefix, values) {
    getInput(prefix + WEIGHT_IDS[0]).value = String(values?.url_prompt_weight_enabled ?? false);
    for (const id of WEIGHT_NUMBER_IDS) {
        const field = getInput(prefix + id);
        field.value = Number(values?.[id] ?? 1).toFixed(1);
        field.removeAttribute("aria-invalid");
    }
    syncWeightCard(prefix, getInput(prefix + WEIGHT_IDS[0]).value === "true");
}

/** 가중치 설정의 서버 전송용 값 구성. */
export function collectWeights(prefix) {
    const values = {
        url_prompt_weight_enabled: getInput(prefix + WEIGHT_IDS[0]).value === "true",
        url_prompt_weight: Number(getInput(prefix + WEIGHT_IDS[1]).value),
        url_character_weight: Number(getInput(prefix + WEIGHT_IDS[2]).value)
    };
    return values;
}

/** 슬라이더, 직접 입력, 토글 및 도움말 조작 연결. */
export function initializeWeightCard(prefix, notify = () => {}) {
    const toggle = getInput(prefix + WEIGHT_IDS[0]);
    toggle.addEventListener("click", () => {
        const enabled = toggle.value !== "true";
        // 비활성화 시 편집 중인 잘못된 수치의 마지막 유효값 복원.
        if (!enabled) {
            for (const id of WEIGHT_NUMBER_IDS) {
                const number = getInput(prefix + id);
                if (!number.validity.valid || number.value === "") {
                    number.value = Number(getInput(prefix + id + "-range").value).toFixed(1);
                }
            }
        }
        toggle.value = String(enabled);
        syncWeightCard(prefix, enabled);
        notify();
    });
    const collapse = getInput(prefix + "weight-collapse");
    collapse.addEventListener("click", () => syncWeightCard(prefix, collapse.getAttribute("aria-expanded") !== "true"));
    for (const id of WEIGHT_NUMBER_IDS) {
        const number = getInput(prefix + id);
        const range = getInput(prefix + id + "-range");
        number.addEventListener("input", () => {
            syncWeightCard(prefix);
            notify();
        });
        number.addEventListener("change", () => {
            if (number.value !== "" && number.validity.valid) number.value = number.valueAsNumber.toFixed(1);
            syncWeightCard(prefix);
            notify();
        });
        range.addEventListener("input", () => {
            number.value = Number(range.value).toFixed(1);
            number.removeAttribute("aria-invalid");
            syncWeightCard(prefix);
            notify();
        });
    }
    const info = getInput(prefix + "weight-card").querySelector(".weight-info");
    info.addEventListener("click", () => info.setAttribute("aria-expanded", String(info.getAttribute("aria-expanded") !== "true")));
    info.addEventListener("blur", () => info.setAttribute("aria-expanded", "false"));
    syncWeightCard(prefix);
}

