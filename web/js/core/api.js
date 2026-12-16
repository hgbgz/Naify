/** 서버 오류 응답의 안전한 메시지 추출. */
export async function getResponseError(response) {
    const payload = await response.json().catch(() => null);
    const message = typeof payload?.detail === "string"
        ? payload.detail : `HTTP ${response.status}`;

    return message;
}

