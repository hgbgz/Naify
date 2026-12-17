import { getInput } from "../core/utils.js";
import { setFrameExpanded } from "./frame.js";
import { createCacheActionIcon } from "./icons.js";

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
    setFrameExpanded(collapse, expanded);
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
    syncWeightCard(prefix);
}


/** 네이티브 버튼의 표준 유형 및 아이콘 적용. 기존 ID와 이벤트 대상 보존. */
export function setButtonVariant(button, variant) {
    if (!["primary", "secondary", "danger"].includes(variant)) throw new Error("알 수 없는 버튼 유형");
    button.dataset.button = variant;
    button.classList.toggle("secondary-button", variant === "secondary");
    button.classList.toggle("danger-button", variant === "danger");
}

/** 동적 버튼도 동일 유형과 아이콘 생성 규칙 사용. */
export function createButton({variant = "primary", className = "", icon, label, text = "", title}) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    setButtonVariant(button, variant);
    if (label) button.setAttribute("aria-label", label);
    if (title) button.title = title;
    if (icon) button.appendChild(createCacheActionIcon(icon));
    if (text) button.appendChild(document.createTextNode(text));
    return button;
}

/** 정적 선언의 공통 버튼과 도움말 동작 연결. */
export function mountControls() {
    for (const declaration of document.querySelectorAll("[data-cache-toolbar]")) {
        const toolbar = getInput("cache-toolbar-template").content.firstElementChild.cloneNode(true);
        toolbar.querySelector('[data-toolbar-action="refresh"]').id = declaration.dataset.refreshId;
        toolbar.querySelector('[data-toolbar-action="clear"]').id = declaration.dataset.clearId;
        declaration.replaceWith(toolbar);
    }
    for (const button of document.querySelectorAll("button[data-button]")) setButtonVariant(button, button.dataset.button);
    for (const button of document.querySelectorAll("button[data-icon]")) {
        if (!button.querySelector("svg")) button.prepend(createCacheActionIcon(button.dataset.icon));
    }
    for (const button of document.querySelectorAll("button[data-tooltip]")) {
        button.addEventListener("click", () => button.setAttribute("aria-expanded", String(button.getAttribute("aria-expanded") !== "true")));
        button.addEventListener("blur", () => button.setAttribute("aria-expanded", "false"));
    }
}
