import { getInput } from "../core/utils.js";
import { setButtonVariant } from "./controls.js";

/** 공통 확인 및 이름 입력 모달 결과 대기. */
export async function askAction(title, description, options = {}) {
    const dialog = getInput("action-dialog");
    if (dialog.open) {
        const cancelled = null;
        return cancelled;
    }
    const input = getInput("action-name");
    input.setCustomValidity("");
    const confirmButton = getInput("action-confirm");
    const hasName = typeof options.name === "string";
    const hasPresets = Array.isArray(options.presets);
    const presetSelect = getInput("action-preset");
    getInput("action-preset-field").hidden = !hasPresets;
    presetSelect.disabled = !hasPresets;
    presetSelect.required = hasPresets;
    presetSelect.replaceChildren();
    if (hasPresets) {
        for (const name of options.presets) presetSelect.add(new Option(name, name));
        if (options.presets.includes(options.selectedPreset)) presetSelect.value = options.selectedPreset;
    }
    getInput("action-dialog-title").textContent = title;
    getInput("action-description").textContent = description;
    getInput("action-name-field").hidden = !hasName;
    input.disabled = !hasName;
    input.required = hasName;
    input.value = options.name ?? "";
    getInput("action-include-favorites").hidden = options.favorites !== true;
    confirmButton.textContent = options.confirm ?? "확인";
    setButtonVariant(confirmButton, options.danger === true ? "danger" : "primary");
    dialog.returnValue = "";
    const result = await new Promise(resolve => {
        dialog.addEventListener("close", () => {
            resolve(dialog.returnValue === "include-favorites" ? "include-favorites" :
                dialog.returnValue === "confirmed" ? (hasName ? input.value.trim() : hasPresets ? presetSelect.value : true) : null);
        }, {once:true});
        dialog.showModal();
        if (hasName) {
            input.focus();
            input.select();
        } else if (hasPresets) {
            presetSelect.focus();
        } else {
            getInput("action-cancel").focus();
        }
    });

    return result;
}

/** 공통 모달 제출 및 닫기 연결. */
export function initializeActionDialog() {
    const dialog = getInput("action-dialog");
    const input = getInput("action-name");
    getInput("action-form").addEventListener("submit", event => {
        event.preventDefault();
        if (!input.disabled && !input.value.trim()) {
            input.setCustomValidity("프리셋 이름을 입력하세요.");
            input.reportValidity();
            return;
        }
        dialog.close("confirmed");
    });
    getInput("action-include-favorites").addEventListener("click", () => dialog.close("include-favorites"));
    input.addEventListener("input", () => input.setCustomValidity(""));
    for (const id of ["action-cancel", "action-close"]) {
        getInput(id).addEventListener("click", () => dialog.close("cancelled"));
    }
    dialog.addEventListener("cancel", () => { dialog.returnValue = "cancelled"; });
}

/** 모달 바깥에서 시작하고 끝난 포인터 클릭의 공통 취소 처리. */
export function initializeDialogDismissal() {
    let outsideDialog = null;
    const isOutside = (event, dialog) => {
        const bounds = dialog.getBoundingClientRect();
        const outside = event.target === dialog && (
            event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom
        );

        return outside;
    };
    document.addEventListener("pointerdown", event => {
        const dialog = event.target;
        outsideDialog = event.button === 0 && dialog instanceof HTMLDialogElement &&
            dialog.open && isOutside(event, dialog) ? dialog : null;
    });
    document.addEventListener("pointercancel", () => { outsideDialog = null; });
    document.addEventListener("click", event => {
        const dialog = outsideDialog;
        outsideDialog = null;
        if (!dialog?.open || !isOutside(event, dialog)) return;
        const dismiss = dialog.querySelector("[data-dialog-dismiss]");
        if (dismiss) dismiss.click();
        else dialog.close("cancelled");
    });
}

