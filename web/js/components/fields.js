import { getInput } from "../core/utils.js";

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
