import { getInput } from "../core/utils.js";
import { createCacheActionIcon } from "../components/icons.js";
import { createThumbnailActions } from "../components/thumbnail.js";

/** 일반 캐시의 활성 생성 카드, 완료 표시 및 프리뷰 자원 소유자. */
export function createLivePreview(hooks) {
    // 단일 활성 생성 카드와 최신 프리뷰 객체 URL.
    let liveCard = null;
    const finishedLiveCards = new Set();
    let liveToken = null;
    let livePreviewRevision = 0;
    let livePreviewUrl = null;
    let livePreviewRequest = 0;
    
    /** 이전 작업 프리뷰의 요청 무효화 및 메모리 정리. */
    function clearLiveGeneration() {
        livePreviewRequest += 1;
        if (livePreviewUrl !== null) URL.revokeObjectURL(livePreviewUrl);
        livePreviewUrl = null;
        livePreviewRevision = 0;
        liveToken = null;
        if (liveCard) {
            const id = liveCard.dataset.liveId;
            liveCard.remove();
            const slot = getInput("cache-gallery").querySelector(`figure[data-image-id="${CSS.escape(id)}"]`);
            if (slot) slot.hidden = false;
        }
        liveCard = null;
        const empty = getInput("cache-gallery").querySelector(":scope > p");
        if (empty) empty.hidden = false;
    }
    
    /** 활성 작업에만 할당되는 고정 크기 썸네일 구성. */
    function createLiveGenerationCard(active) {
        const item = document.createElement("figure");
        item.className = "live-generation-card";
        item.dataset.liveId = active.id;
        const preview = document.createElement("div");
        preview.className = "live-generation-preview";
        const image = document.createElement("img");
        image.alt = "생성 중인 이미지 미리보기";
        image.hidden = true;
        const spinner = document.createElement("div");
        spinner.className = "live-generation-spinner";
        spinner.appendChild(createCacheActionIcon("original"));
        const status = document.createElement("span");
        status.className = "live-generation-status";
        status.setAttribute("role", "status");
        preview.append(image, spinner, status);
        const progress = document.createElement("div");
        progress.className = "live-generation-progress";
        progress.appendChild(document.createElement("div"));
        const actions = createThumbnailActions(["original", "current", "delete"].map(action => {
            const button = hooks.createAction(active, action);
            button.disabled = true;
            return button;
        }));
        preview.appendChild(progress);
        item.append(preview, actions);
    
        return item;
    }
    
    /** 최신 프리뷰만 로드하고 이전 작업의 지연 응답 무시. */
    async function loadLivePreview(revision, token) {
        const requestId = ++livePreviewRequest;
        let url = null;
        try {
            const response = await fetch("/generation/preview/" + revision, {
                cache:"no-store", headers:{"X-Naify-Action":"read-preview"}
            });
            if (!response.ok) {
                if (requestId === livePreviewRequest && token === liveToken) livePreviewRevision = 0;
                return;
            }
            const blob = await response.blob();
            if (requestId !== livePreviewRequest || token !== liveToken || !liveCard) return;
            url = URL.createObjectURL(blob);
            const loader = new Image();
            loader.src = url;
            await loader.decode();
            if (requestId !== livePreviewRequest || token !== liveToken || !liveCard) return;
            const image = liveCard.querySelector("img");
            image.src = url;
            image.hidden = false;
            liveCard.querySelector(".live-generation-spinner").hidden = true;
            if (livePreviewUrl !== null) URL.revokeObjectURL(livePreviewUrl);
            livePreviewUrl = url;
            url = null;
        } catch (error) {
            // 중간 프레임 오류의 최종 이미지 생성과 분리.
            if (requestId === livePreviewRequest && token === liveToken) livePreviewRevision = 0;
            console.debug("[Naify] 프리뷰 조회 실패");
        } finally {
            if (url !== null) URL.revokeObjectURL(url);
        }
    }
    
    /** 대기 요청 제외 및 활성 작업 한 장의 상태 갱신. */
    function syncLiveGeneration() {
        if (hooks.favoritesOnly()) return;
        const active = hooks.connected() ? hooks.queue().active : null;
        if (!hooks.active() || !active) return;
        if (active.test_token) {
            if (liveCard) preserveFinishedLiveCard();
            return;
        }
        const token = active.id + ":" + active.started_at;
        if (token !== liveToken) {
            preserveFinishedLiveCard();
            liveToken = token;
            liveCard = createLiveGenerationCard(active);
            getInput("cache-gallery").prepend(liveCard);
            const slot = getInput("cache-gallery").querySelector(`figure[data-image-id="${CSS.escape(active.id)}"]`);
            if (slot) slot.hidden = true;
            const empty = getInput("cache-gallery").querySelector(":scope > p");
            if (empty) empty.hidden = true;
            hooks.syncControls();
        }
        const status = liveCard.querySelector(".live-generation-status");
        const stage = active.stage || (active.progress > 0 ? "streaming" : "requesting");
        status.textContent = stage === "saving" ? "저장 중..." : stage === "requesting"
            ? "API 응답 대기" : active.progress + "%";
        liveCard.querySelector(".live-generation-progress > div").style.width = active.progress + "%";
        if (Number.isInteger(active.preview_revision) && active.preview_revision > 0
            && active.preview_revision !== livePreviewRevision) {
            livePreviewRevision = active.preview_revision;
            loadLivePreview(active.preview_revision, token);
        }
    }
    
    /** 작업 전환 시 이전 카드 보존 및 프리뷰 자원 해제. */
    function preserveFinishedLiveCard() {
        if (liveCard) {
            finishedLiveCards.add(liveCard.dataset.liveId);
            if (finishedLiveCards.size > 48) finishedLiveCards.delete(finishedLiveCards.keys().next().value);
        }
        clearLiveGeneration();
    }
    
    /** 완료된 작업의 카드와 서버 캐시 목록 동기화. */
    function settleLiveGeneration(images) {
        if (!hooks.queue().active && liveCard) preserveFinishedLiveCard();
        const ids = new Set(images.map(image => image.id));
        for (const id of finishedLiveCards.keys()) {
            if (!ids.has(id)) finishedLiveCards.delete(id);
        }
        hooks.syncControls();
    }
    
    return Object.freeze({
        get card() { return liveCard; },
        takeFinished: id => finishedLiveCards.delete(id),
        clearFinished: () => finishedLiveCards.clear(),
        clear: clearLiveGeneration,
        sync: syncLiveGeneration,
        settle: settleLiveGeneration
    });
}
