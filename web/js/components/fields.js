import { getInput } from "../core/utils.js";
import { setFrameExpanded } from "./frame.js";

export const GENERATION_IDS = Object.freeze(["model", "width", "height", "steps", "prompt_guidance", "sampler", "prompt_guidance_rescale", "noise_schedule"]);
const GENERATION_STRING_IDS = new Set(["model", "sampler", "noise_schedule"]);
const GENERATION_INTEGER_IDS = new Set(["width", "height", "steps"]);

/** 일반·테스트 생성 응답의 동일 자료형 검사. 서버 보정 범위 유지. */
export function validGeneration(generation) {
    const valid = GENERATION_IDS.every(id => GENERATION_STRING_IDS.has(id) ?
        typeof generation?.[id] === "string" : Number.isFinite(generation?.[id]));
    return valid;
}

/** 사용자 정의 선택값을 보존하는 공통 필드 적용. */
export function setFieldValue(prefix, id, value) {
    const field = getInput(prefix + id);
    const normalized = String(value);
    if (field.tagName === "SELECT" && !Array.from(field.options).some(option => option.value === normalized)) {
        field.add(new Option(normalized, normalized));
    }
    field.value = normalized;
    field.removeAttribute("aria-invalid");
}

/** 부분 생성 옵션의 반영 및 해상도 우선 축 보존. */
export function applyGenerationPatch(prefix, generation, dimension) {
    for (const id of GENERATION_IDS) {
        if (Object.hasOwn(generation, id)) setFieldValue(prefix, id, generation[id]);
    }
    if (Object.hasOwn(generation, "width") || Object.hasOwn(generation, "height")) {
        dimension = Object.hasOwn(generation, "height") ? "height" : "width";
        normalizeResolutionFields(prefix, dimension, true);
    }
    return dimension;
}

/** 표시 중인 텍스트 입력의 실제 줄바꿈 높이에 맞춘 자동 확장·축소. */
export function resizeTextarea(textarea) {
    if (!textarea.clientWidth || !textarea.getClientRects().length) return;
    const style = getComputedStyle(textarea);
    const border = (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0);
    textarea.style.height = "0px";
    textarea.style.height = Math.ceil(textarea.scrollHeight + border) + "px";
}

/** 생성 필드의 동일 수치 검사 및 입력 스냅샷. */
export function collectGeneration(prefix = "") {
    const generation = {};
    let invalid = null;
    for (const id of GENERATION_IDS) {
        const field = getInput(prefix + id);
        const numeric = !GENERATION_STRING_IDS.has(id);
        const value = numeric ? field.valueAsNumber : field.value;
        const valid = !numeric || (Number.isFinite(value) &&
            (!GENERATION_INTEGER_IDS.has(id) || Number.isSafeInteger(value)));
        field.setAttribute("aria-invalid", String(!valid));
        if (!valid && invalid === null) invalid = field;
        generation[id] = value;
    }
    const result = {generation, invalid};
    return result;
}

/** 생성 카드의 펼침과 공통 요약 표시. */
export function setGenerationExpanded(prefix, expanded) {
    const summary = getInput(prefix + "settings-summary");
    const card = summary.closest("[data-frame]");
    const button = card.querySelector(".disclosure-button");
    setFrameExpanded(button, expanded);
    card.classList.toggle("is-generation-collapsed", !expanded);
    syncGenerationSummary(prefix);
}

export const MIN_RESOLUTION = 512;
export const MAX_RESOLUTION = 3008;
export const RESOLUTION_STEP = 64;
export const MAX_RESOLUTION_SUM = 3520;
/** 두 변의 64픽셀 단위 및 합계 제한 보정. */
export function normalizeResolutionFields(prefix, preferred, commit = false) {
    const width = getInput(prefix + "width");
    const height = getInput(prefix + "height");
    const fields = [width, height];
    const values = fields.map(field => field.valueAsNumber);
    if (values.some(value => !Number.isFinite(value))) {
        const valid = false;
        return valid;
    }
    const normalize = value => {
        const normalized = Math.min(MAX_RESOLUTION, Math.max(MIN_RESOLUTION,
            Math.floor((value + RESOLUTION_STEP / 2) / RESOLUTION_STEP) * RESOLUTION_STEP));
        return normalized;
    };
    if (!commit && values.some(value => value !== normalize(value))) {
        const valid = false;
        return valid;
    }
    let [w, h] = values.map(normalize);
    if (w + h > MAX_RESOLUTION_SUM) {
        if (preferred === "width") h = MAX_RESOLUTION_SUM - w;
        else w = MAX_RESOLUTION_SUM - h;
    }
    width.value = w;
    height.value = h;
    for (const field of fields) field.removeAttribute("aria-invalid");
    const valid = true;

    return valid;
}

/** 일반·테스트 생성 설정의 현재 입력값 요약 및 접기 표시 동기화. */
export function syncGenerationSummary(prefix = "") {
    const summary = getInput(prefix + "settings-summary");
    const sampler = getInput(prefix + "sampler");
    const samplerName = sampler.selectedOptions[0]?.textContent || sampler.value || "—";
    const width = getInput(prefix + "width").value || "—";
    const height = getInput(prefix + "height").value || "—";
    const steps = getInput(prefix + "steps").value || "—";
    const text = width + " × " + height + " · " + steps + " steps · " + samplerName;
    if (summary.textContent !== text) summary.textContent = text;
    summary.hidden = !getInput(prefix + "generation-fields").hidden;
}

/** 생성 설정 및 테스트 설정의 공통 해상도 입력 이벤트 연결. */
export function initializeResolutionControls(prefix, onDimension, sync) {
    for (const dimension of ["width", "height"]) {
        const field = getInput(prefix + dimension);
        const update = commit => {
            onDimension(dimension);
            normalizeResolutionFields(prefix, dimension, commit);
            sync();
        };
        field.addEventListener("input", () => update(false));
        field.addEventListener("change", () => update(true));
        field.addEventListener("blur", () => {
            if (field.value !== "" && !field.validity.valid) update(true);
        });
        field.addEventListener("keydown", event => {
            if (event.key === "Enter") update(true);
        });
    }
}


/** 공통 입력 행 템플릿에 네이티브 입력 연결. */
export function mountFields() {
    for (const declaration of document.querySelectorAll("[data-generation-fields]")) {
        const prefix = declaration.dataset.prefix ?? "";
        const fragment = getInput("generation-fields-template").content.cloneNode(true);
        for (const element of fragment.querySelectorAll("[id], [for]")) {
            for (const attribute of ["id", "for"]) {
                if (element.hasAttribute(attribute)) element.setAttribute(attribute, prefix + element.getAttribute(attribute));
            }
        }
        if (!prefix) fragment.querySelector("#swap-resolution").disabled = true;
        declaration.replaceWith(fragment);
    }
    const template = getInput("field-template");
    for (const declaration of document.querySelectorAll("[data-field]")) {
        const row = template.content.firstElementChild.cloneNode(true);
        for (const attribute of declaration.attributes) {
            if (attribute.name !== "data-field" && attribute.name !== "class") row.setAttribute(attribute.name, attribute.value);
        }
        row.classList.add(...declaration.classList);
        row.append(...declaration.childNodes);
        declaration.replaceWith(row);
    }
}
