import { getInput } from "../core/utils.js";
import { getResponseError } from "../core/api.js";
import { createButton } from "../components/controls.js";
import { GENERATION_IDS } from "../components/fields.js";
import { setStatus } from "../components/feedback.js";

const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const STRING_IDS = new Set(["model", "sampler", "noise_schedule"]);

/** 입력 전체를 변경하기 전에 서버의 부분 갱신 응답 검증. */
function validMetadata(data) {
    const valid = data?.generation && typeof data.generation === "object" &&
        Object.entries(data.generation).every(([id, value]) => GENERATION_IDS.includes(id) &&
            (STRING_IDS.has(id) ? typeof value === "string" : Number.isFinite(value))) &&
        typeof data.prompt?.base_prompt === "string" &&
        (!Object.hasOwn(data.prompt, "negative_prompt") || typeof data.prompt.negative_prompt === "string") &&
        (!Object.hasOwn(data.prompt, "characters") || (Array.isArray(data.prompt.characters) &&
            data.prompt.characters.length <= 3 && data.prompt.characters.every(value => typeof value === "string"))) &&
        Array.isArray(data.skipped) && data.skipped.every(value => typeof value === "string");
    return valid;
}

/** 설정/테스트 공통 파일 선택, 드롭, 이미지 클립보드 가져오기. */
export function createNovelAIImport({activeTab, targets, showStatus}) {
    const buttons = new Map();
    const fileInput = getInput("novelai-image-file");
    const overlay = getInput("novelai-drop-overlay");
    let pickerTab = null;
    let pending = null;

    function available(tab) {
        return activeTab() === tab && targets[tab]?.available() && !getInput("dashboard-content").inert;
    }

    function canImport(tab) {
        return available(tab) && !pending && !document.querySelector("dialog[open]");
    }

    function sync() {
        if (pending && !available(pending.tab)) {
            pending.controller.abort();
            setStatus(getInput(pending.tab + "-novelai-status"), "");
            pending = null;
        }
        for (const [tab, button] of buttons) button.disabled = !available(tab) || Boolean(pending);
        if (!canImport(activeTab())) overlay.hidden = true;
    }

    async function importFile(file, tab) {
        if (!file || !canImport(tab)) return;
        const status = getInput(tab + "-novelai-status");
        if (file.size > MAX_IMAGE_BYTES) {
            showStatus(status, "이미지 파일은 32MB 이하여야 합니다.", "error", 7000);
            return;
        }
        if (!file.type.startsWith("image/") && !/\.(png|webp)$/i.test(file.name)) {
            showStatus(status, "PNG 또는 WebP 이미지를 선택하세요.", "error");
            return;
        }
        const operation = {tab, controller: new AbortController()};
        pending = operation;
        sync();
        setStatus(status, "NovelAI 메타데이터 확인 중...");
        try {
            const response = await fetch("/novelai/metadata", {
                method: "POST", headers: {"Content-Type": "application/octet-stream", "X-Naify-Action": "import-novelai"},
                body: file, signal: operation.controller.signal
            });
            if (!response.ok) throw new Error(await getResponseError(response));
            const data = await response.json();
            if (!validMetadata(data)) throw new Error("잘못된 메타데이터 응답");
            if (pending !== operation || !available(tab) || document.querySelector("dialog[open]")) return;
            targets[tab].apply(data);
            const skipped = [...data.skipped];
            if (tab === "settings" && data.prompt.characters?.length) skipped.push("캐릭터 프롬프트 (테스트 탭에서 지원)");
            const detail = skipped.length ? " · 적용 제외: " + skipped.join(", ") : "";
            const message = tab === "settings" ? "NovelAI 설정 불러오기 완료 · 저장은 수동으로 진행하세요." : "NovelAI 테스트 설정 불러오기 완료!";
            showStatus(status, message + detail, skipped.length ? "warning" : "success", skipped.length ? 7000 : 4000);
        } catch (error) {
            if (pending === operation) showStatus(status, "불러오기 실패: " + error.message, "error", 7000);
        } finally {
            if (pending === operation) {
                if (status.textContent === "NovelAI 메타데이터 확인 중...") setStatus(status, "");
                pending = null;
                sync();
            }
        }
    }

    function fileDrag(event) {
        return Array.from(event.dataTransfer?.types ?? []).includes("Files");
    }

    function bind() {
        for (const placeholder of document.querySelectorAll("[data-novelai-import]")) {
            const tab = placeholder.dataset.novelaiImport;
            const button = createButton({variant: "secondary", text: "NovelAI 이미지 불러오기",
                title: "PNG/WebP 선택 또는 이미지 드래그·붙여넣기"});
            button.id = tab + "-novelai-import";
            button.addEventListener("click", () => {
                if (!canImport(tab)) return;
                pickerTab = tab;
                fileInput.click();
            });
            placeholder.replaceWith(button);
            buttons.set(tab, button);
        }
        fileInput.addEventListener("change", () => {
            const file = fileInput.files[0];
            const tab = pickerTab;
            fileInput.value = "";
            pickerTab = null;
            importFile(file, tab);
        });
        document.addEventListener("paste", event => {
            if (!canImport(activeTab())) return;
            const file = Array.from(event.clipboardData?.items ?? [])
                .find(item => item.kind === "file" && item.type.startsWith("image/"))?.getAsFile();
            if (!file) return;
            event.preventDefault();
            importFile(file, activeTab());
        });
        document.addEventListener("dragover", event => {
            if (!fileDrag(event)) return;
            // 비활성 탭에서도 파일 드롭에 따른 페이지 이동 차단.
            event.preventDefault();
            const enabled = canImport(activeTab());
            event.dataTransfer.dropEffect = enabled ? "copy" : "none";
            overlay.hidden = !enabled;
        });
        document.addEventListener("dragleave", event => {
            if (!event.relatedTarget) overlay.hidden = true;
        });
        document.addEventListener("drop", event => {
            overlay.hidden = true;
            if (!fileDrag(event)) return;
            event.preventDefault();
            if (!canImport(activeTab())) return;
            if (event.dataTransfer.files.length !== 1) {
                showStatus(getInput(activeTab() + "-novelai-status"), "이미지 한 장씩 불러와 주세요.", "warning");
                return;
            }
            importFile(event.dataTransfer.files[0], activeTab());
        });
        window.addEventListener("blur", () => { overlay.hidden = true; });
        sync();
    }

    return Object.freeze({bind, sync});
}
