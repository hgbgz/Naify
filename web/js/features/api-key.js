import { getInput } from "../core/utils.js";
import { setStatus } from "../components/feedback.js";
import { setFrameExpanded } from "../components/frame.js";

export function setApiKeyExpanded(expanded) {
    setFrameExpanded(getInput("api-key-toggle"), expanded);
}

// 04. API 키 관리.
/** API 키 등록 및 인증 상태 조회. */
export async function loadApiKeyStatus() {
    const statusElement = getInput("api-key-status");

    try {
        const response = await fetch("/secrets/status");
        if (!response.ok) {
            throw new Error(`API 키 상태 조회 실패: HTTP ${response.status}`);
        }
        const data = await response.json();

        if (!data.configured) {
            setStatus(statusElement, "API 키가 등록되지 않았습니다.", "warning");
        } else if (data.validation === "valid") {
            setStatus(statusElement, "API 키 인증이 확인되었습니다.", "success");
        } else if (data.validation === "invalid") {
            setStatus(statusElement, "API 키가 유효하지 않습니다. 새 키를 등록하세요.", "error");
        } else {
            setStatus(statusElement, "API 키가 등록되어 있지만 인증을 확인하지 못했습니다.", "warning");
        }
    } catch (error) {
        setStatus(statusElement, "API 키 등록 상태를 확인하지 못했습니다.", "error");
        console.error("[Naify] API 키 상태 조회 실패:", error);
    }
}

/** 신규 API 키 검증 및 변경. */
export async function saveApiKey(showTemporaryStatus) {
    const button = getInput("save-api-key");
    if (button.disabled) return;
    const apiKeyInput = getInput("api-key");
    const statusElement = getInput("api-key-save-status");
    const apiKey = apiKeyInput.value.trim();

    // 빈 입력에 의한 기존 키 삭제 방지.
    if (apiKey.length === 0) {
        showTemporaryStatus(statusElement, "API 키를 입력하세요.", "warning");
        return;
    }

    // NaifySecrets 모델과 동일한 요청 필드.
    const data = { nai_api_key: apiKey };
    button.disabled = true;

    try {
        const response = await fetch("/secrets", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data)
        });

        if (!response.ok) {
            const message = response.status === 401
                ? "잘못된 API 키입니다. 기존 키는 유지됩니다."
                : response.status === 503
                    ? "NovelAI 인증 서버에 연결할 수 없습니다. 기존 키는 유지됩니다."
                    : `API 키 변경 실패 (HTTP ${response.status})`;
            showTemporaryStatus(statusElement, message, response.status === 503 ? "warning" : "error");
            return;
        }

        showTemporaryStatus(statusElement, "API 키가 변경되었습니다!", "success");
        apiKeyInput.value = ""; // 입력란의 인증 정보 노출 방지.
        await loadApiKeyStatus();
    } catch (error) {
        showTemporaryStatus(statusElement, "Naify가 응답하지 않습니다.", "error");
        // API 키 원문의 콘솔 기록 금지.
        console.error("[Naify] API 키 변경 실패:", error);
    } finally {
        button.disabled = false;
    }
}

