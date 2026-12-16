import { getInput } from "../core/utils.js";
import { getResponseError } from "../core/api.js";
import { askAction } from "../components/dialog.js";
import { setStatus, syncCacheMeter } from "../components/feedback.js";
import { createCacheActionIcon } from "../components/icons.js";
import { Gallery, loadThumbnail } from "../components/gallery.js";
import { Favorites, updateFavoriteFilter } from "../components/favorites.js";

/** 일반 캐시 데이터, 상세, 재생성 및 활성 생성 프리뷰의 소유자. */
export function createCacheManager(hooks) {
    const {settings, feedback, showStatus: showTemporaryStatus} = hooks;
    // 05. 캐시 갤러리.
    let cacheGalleryVersion = 0;
    let cacheImages = [];
    let cacheImageIndex = new Map();
    
    /** 정렬용 배열 및 ID별 이미지 인덱스의 동기화. */
    function setCacheImages(images) {
        cacheImages = images;
        cacheImageIndex = new Map(images.map(image => [image.id, image]));
    }
    let cacheSize = null;
    let galleryRenderKey = null;
    let cacheSummaryVersion = 0;
    let cacheImagesLoaded = false;
    let cacheGallery;
    const MIN_CACHE_CELL_WIDTH = 72;
    const COMPACT_CACHE_CELL_WIDTH = 64;
    const DEFAULT_CACHE_CELL_WIDTH = 180;
    const MOBILE_CACHE_COLUMNS = 4;
    let preferredCacheColumns = null;
    let cacheColumnObserver = null;
    
    /** 가용 너비 및 간격 기반 열 개수 제한과 기본값 산정. */
    function calculateCacheColumns(width, gap, mobile, preferred) {
        let maximum = Math.max(1, Math.floor((width + gap) / (MIN_CACHE_CELL_WIDTH + gap)));
        // 좁은 휴대폰에서도 조작 가능한 범위 내 4열 선택 유지.
        if (mobile && width >= MOBILE_CACHE_COLUMNS * COMPACT_CACHE_CELL_WIDTH + (MOBILE_CACHE_COLUMNS - 1) * gap) {
            maximum = Math.max(maximum, MOBILE_CACHE_COLUMNS);
        }
        const defaultColumns = mobile ? MOBILE_CACHE_COLUMNS
            : Math.max(1, Math.floor((width + gap) / (DEFAULT_CACHE_CELL_WIDTH + gap)));
        const columns = Math.max(1, Math.min(maximum, preferred ?? defaultColumns));
        const layout = { maximum, columns };
    
        return layout;
    }
    
    /** 현재 본문 가용 높이에 따른 썸네일 전용 스크롤 영역 크기 보정. */
    function updateGalleryHeight() {
        if (!hooks.active()) return;
        const content = getInput("dashboard-content");
        const gallery = getInput("cache-gallery-scroll");
        const height = Math.max(120, Math.floor(content.clientHeight * 0.65));
        const value = height + "px";
        if (gallery.style.getPropertyValue("--gallery-max-height") !== value) {
            gallery.style.setProperty("--gallery-max-height", value);
        }
    }
    
    /** 선택한 열 개수와 현재 갤러리의 가용 공간 동기화. */
    function updateCacheColumns() {
        const gallery = getInput("cache-gallery");
        const width = gallery.clientWidth;
        if (width <= 0 || !hooks.active()) return;
    
        const gap = Number.parseFloat(getComputedStyle(gallery).columnGap) || 0;
        const mobile = window.matchMedia("(max-width: 768px)").matches;
        const layout = calculateCacheColumns(width, gap, mobile, preferredCacheColumns);
        const slider = getInput("thumbnail-columns");
        slider.max = String(layout.maximum);
        slider.value = String(layout.columns);
        slider.disabled = layout.maximum <= 1;
        slider.setAttribute("aria-valuetext", layout.columns + "열");
        getInput("thumbnail-columns-value").textContent = layout.columns + "열";
        if (gallery.style.getPropertyValue("--cache-columns") !== String(layout.columns)) {
            gallery.style.setProperty("--cache-columns", String(layout.columns));
        }
    }
    
    /** 슬라이더 입력과 갤러리 크기 변화 감시. */
    function initializeCacheColumns() {
        getInput("thumbnail-columns").addEventListener("input", () => {
            preferredCacheColumns = Number(getInput("thumbnail-columns").value);
            updateCacheColumns();
        });
    
        cacheColumnObserver = new ResizeObserver(updateCacheColumns);
        cacheColumnObserver.observe(getInput("cache-gallery-scroll"));
        const galleryHeightObserver = new ResizeObserver(updateGalleryHeight);
        galleryHeightObserver.observe(getInput("dashboard-content"));
        window.addEventListener("resize", updateCacheColumns);
    }
    const regeneratedImageVersions = new Map();
    const unavailableRegeneration = new Map();
    
    /** 탭 표시와 브라우저 페인트 이후 후속 작업 실행. */
    async function afterCachePaint() {
        await new Promise(resolve => {
            if (document.hidden) {
                setTimeout(resolve, 0);
            } else {
                requestAnimationFrame(() => requestAnimationFrame(resolve));
            }
        });
    }
    
    /** 전체 목록을 조회하지 않는 상단 캐시 용량 갱신. */
    async function loadCacheSummary() {
        const version = ++cacheSummaryVersion;
        let refreshed = false;
        try {
            const response = await fetch("/cache/summary", { cache: "no-store" });
            if (!response.ok) throw new Error(await getResponseError(response));
            const data = await response.json();
            if (version !== cacheSummaryVersion) {
                const superseded = null;
                return superseded;
            }
            if (!Number.isFinite(data?.cache_size) || data.cache_size < 0) throw new Error("잘못된 캐시 용량 응답");
            cacheSize = data.cache_size;
            updateCacheMeter();
            refreshed = true;
        } catch (error) {
            if (version === cacheSummaryVersion) {
                cacheSize = null;
                updateCacheMeter();
                console.error("[Naify] 캐시 용량 조회 실패:", error);
            }
        }
    
        return refreshed;
    }
    
    /** 저장된 캐시 용량 정책 기준 사용량 표시. */
    function updateCacheMeter() {
        const meter = getInput("cache-meter");
        const label = getInput("cache-meter-label");
        const usage = cacheSize === null ? null : cacheSize / (1024 * 1024);
        const limit = settings.savedCacheLimit === null ? null : settings.savedCacheLimit / (1024 * 1024);
        const ratio = usage === null || limit === null || limit <= 0 ? 0 : usage / limit * 100;
        getInput("overview-cache").textContent = usage === null ? "—" : usage.toFixed(1) + " MB";
        getInput("overview-cache-limit").textContent = limit === null ? "/ — MB" : "/ " + Number(limit.toFixed(2)) + " MB";
        const overviewMeter = getInput("overview-cache-meter");
        for (const [bar, fill] of [[meter, "cache-meter-fill"], [overviewMeter, "overview-cache-fill"]]) {
            syncCacheMeter(bar, fill, usage === null || limit === null ? null : ratio);
        }
        label.textContent = usage === null || limit === null ? "저장된 용량 확인 중..."
            : `${usage.toFixed(2)} / ${limit.toFixed(2)} MB · ${ratio.toFixed(1)}%`;
    }
    
    // 일반 및 테스트 캐시의 독립적인 갤러리 필터.
    let cacheFavoritesOnly = false;
    /** 선택한 기준의 캐시 이미지 정렬. */
    function sortedCacheImages() {
        const sort = getInput("cache-sort").value;
        const images = cacheImages.filter(image => !cacheFavoritesOnly || image.favorite === true).sort((a, b) => {
            if (sort === "oldest") return a.modified_at - b.modified_at;
            if (sort === "size") return b.size - a.size || b.modified_at - a.modified_at;
            return b.modified_at - a.modified_at;
        });
    
        return images;
    }
    
    /** 갤러리 표시 상태 및 파일 변경 기반 썸네일 렌더링. */
    function renderVisibleCache() {
        if (!hooks.active() || !cacheImagesLoaded) return;
        updateFavoriteFilter("cache", cacheImages, cacheFavoritesOnly);
        const images = sortedCacheImages();
        const key = JSON.stringify([cacheFavoritesOnly, images.map(image => [image.id, image.modified_at, image.size, regeneratedImageVersions.get(image.id) ?? 0])]);
        if (key !== galleryRenderKey) {
            renderCacheGallery(images, key);
        } else {
            finishedLiveCards.clear();
            syncGalleryRegeneration();
        }
    }
    
    /** 썸네일과 상세창의 공통 조작 상태 갱신. */
    function syncCacheItem(item) {
        const id = item.dataset.imageId;
        const busy = !hooks.connected() || hooks.restarting() || regeneratingImages.has(id) || deletingImages.has(id) || clearingCache || hooks.queue().active?.id === id;
        item.hidden = liveCard?.dataset.liveId === id;
        const unavailable = unavailableRegeneration.get(id) === item.dataset.imageUrl;
        item.classList.toggle("regenerating", regeneratingImages.has(id));
        const image = cacheImageIndex.get(id);
        const favoriteButton = item.querySelector(".cache-favorite-button");
        if (image && favoriteButton) favorites.sync(favoriteButton, image);
        for (const button of item.querySelectorAll("[data-cache-action]")) {
            button.disabled = busy || (button.dataset.cacheAction === "delete" ? image?.favorite === true || favorites.has(id) : unavailable);
        }
    }
    
    /** 렌더링된 개별 이미지의 조작 상태 갱신. */
    function syncGalleryRegeneration() {
        for (const item of getInput("cache-gallery").querySelectorAll("figure[data-image-id]:not(.cache-placeholder)")) {
            syncCacheItem(item);
        }
        getInput("clear-cache").disabled = !hooks.connected() || hooks.restarting() || clearingCache || regeneratingImages.size > 0 || deletingImages.size > 0;
    }
    
    /** 선택 이미지와 정렬된 갤러리 순서의 탐색 상태 동기화. */
    function syncImageNavigation() {
        const images = sortedCacheImages();
        const index = images.findIndex(image => image.id === selectedCacheImage?.id);
        getInput("image-prev").disabled = index <= 0;
        getInput("image-next").disabled = index < 0 || index >= images.length - 1;
        getInput("image-position").textContent = index < 0 ? "—" : `${index + 1} / ${images.length}`;
    }
    
    /** 현재 정렬 순서의 인접 캐시 이미지 선택. */
    function navigateImage(offset) {
        const images = sortedCacheImages();
        const index = images.findIndex(image => image.id === selectedCacheImage?.id);
        const target = images[index + offset];
        if (index >= 0 && target) showImageDialog(target);
    }
    
    
    /** 파일 수정 시각을 이용한 동일 이미지 ID의 브라우저 캐시 우회. */
    function getCacheImageUrl(image) {
        const revision = regeneratedImageVersions.get(image.id) ?? 0;
        const imageUrl = `/cache/image/${encodeURIComponent(image.id)}?v=${encodeURIComponent(image.modified_at)}-${revision}`;
    
        return imageUrl;
    }
    
    // 동일한 벡터 아이콘의 썸네일 및 상세창 재사용.
    const CACHE_ACTION_LABELS = {
        original: "원본 설정으로 재생성",
        current: "현재 저장된 설정으로 재생성",
        delete: "이미지 삭제"
    };
    
    /** 썸네일용 접근 가능한 아이콘 버튼 생성. */
    function createCacheActionButton(image, action) {
        const button = document.createElement("button");
        const label = CACHE_ACTION_LABELS[action];
        button.type = "button";
        button.className = "cache-action-button";
        button.dataset.cacheAction = action;
        button.title = label;
        button.setAttribute("aria-label", label + " · " + image.id.slice(0, 6));
        button.appendChild(createCacheActionIcon(action));
        button.addEventListener("click", () => {
            const current = cacheImageIndex.get(image.id);
            if (!current) return;
            if (action === "delete") deleteCachedImage(current);
            else regenerateImage(current, action);
        });
    
        return button;
    }
    
    /** 이미지와 독립된 세 개의 캐시 조작 버튼 구성. */
    function createCacheImageElement(image) {
        const completed = finishedLiveCards.get(image.id);
        const item = completed ?? document.createElement("figure");
        if (completed) {
            finishedLiveCards.delete(image.id);
            item.replaceChildren();
            delete item.dataset.liveId;
            item.className = "cache-generation-finished";
        }
        item.dataset.imageId = image.id;
        item.dataset.imageUrl = getCacheImageUrl(image);
        const thumbnail = document.createElement("div");
        thumbnail.className = "cache-thumbnail";
        const preview = document.createElement("img");
        const openImage = document.createElement("button");
        openImage.type = "button";
        openImage.className = "cache-image-link";
        openImage.title = "이미지 상세 보기";
        openImage.setAttribute("aria-label", `이미지 ${image.id.slice(0, 8)} 상세 보기`);
        openImage.addEventListener("click", () => {
            const current = cacheImageIndex.get(image.id);
            if (current) showImageDialog(current);
        });
        preview.alt = `이미지 ${image.id.slice(0, 8)}`;
        loadThumbnail(preview, item.dataset.imageUrl);
        openImage.appendChild(preview);
    
        const regenerationLabel = document.createElement("span");
        regenerationLabel.className = "regeneration-label";
        regenerationLabel.textContent = "재생성 중";
        thumbnail.append(openImage, regenerationLabel, favorites.create(image));
        const actions = document.createElement("div");
        actions.className = "cache-thumbnail-actions";
        for (const action of ["original", "current", "delete"]) {
            actions.appendChild(createCacheActionButton(image, action));
        }
        item.append(thumbnail, actions);
        syncCacheItem(item);
    
        return item;
    }
    
    // 단일 활성 생성 카드와 최신 프리뷰 객체 URL.
    let liveCard = null;
    const finishedLiveCards = new Map();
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
        const actions = document.createElement("div");
        actions.className = "cache-thumbnail-actions";
        for (const action of ["original", "current", "delete"]) {
            const button = createCacheActionButton(active, action);
            button.disabled = true;
            actions.appendChild(button);
        }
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
        if (cacheFavoritesOnly) return;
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
            syncRegenerationButtons();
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
            finishedLiveCards.set(liveCard.dataset.liveId, liveCard);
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
        syncRegenerationButtons();
    }
    
    /** 탭 이탈 시 관찰 및 썸네일 DOM 정리, 목록 데이터 유지. */
    function resetCacheGallery() {
        galleryRenderKey = null;
        clearLiveGeneration();
        finishedLiveCards.clear();
        cacheGallery.clear();
        getInput("cache-gallery-scroll").scrollTop = 0;
    }
    
    /** 모든 캐시 슬롯의 순서 및 렌더링 상태 반영. */
    function renderCacheGallery(images, key) {
        cacheGallery.setImages(images, {leading: liveCard, emptyText: cacheFavoritesOnly ? "즐겨찾기 이미지가 없습니다." : "생성된 이미지가 없습니다."});
        galleryRenderKey = key;
        syncGalleryRegeneration();
    }
    
    /** 캐시 목록 조회 및 최신 요청의 응답만 반영. */
    async function loadCacheGallery() {
        if (!hooks.active()) {
            await loadCacheSummary();
            const deferred = null;
            return deferred;
        }
    
        const version = ++cacheGalleryVersion;
        const statusElement = getInput("cache-status");
        let refreshed = false;
        if (!cacheImagesLoaded) setStatus(statusElement, "이미지 목록을 불러오는 중...");
        await afterCachePaint();
        if (version !== cacheGalleryVersion || !hooks.active()) {
            const superseded = null;
            return superseded;
        }
        cacheSummaryVersion += 1;
        // 이전 목록은 화면 표시 이후 필요한 묶음만 복원.
        if (cacheImagesLoaded && galleryRenderKey === null) {
            renderVisibleCache();
        }
    
        try {
            const response = await fetch("/cache/status", { cache: "no-store" });
            if (!response.ok) {
                throw new Error(`캐시 조회 실패: HTTP ${response.status}`);
            }
    
            const data = await response.json();
            if (version !== cacheGalleryVersion) {
                const superseded = null;
                return superseded;
            }
            const valid = Number.isFinite(data?.cache_size) && data.cache_size >= 0
                && Number.isInteger(data.image_count) && data.image_count >= 0
                && Array.isArray(data.images) && data.images.every(image =>
                    typeof image?.id === "string" && typeof image.path === "string"
                    && Number.isFinite(image.size) && Number.isFinite(image.modified_at));
            if (!valid) throw new Error("잘못된 캐시 응답");
    
            setStatus(statusElement, `저장된 이미지 ${data.image_count}개`);
            setCacheImages(data.images);
            settleLiveGeneration(cacheImages);
            cacheImagesLoaded = true;
            cacheSize = data.cache_size;
            for (const id of unavailableRegeneration.keys()) {
                const image = cacheImageIndex.get(id);
                if (!image || getCacheImageUrl(image) !== unavailableRegeneration.get(id)) unavailableRegeneration.delete(id);
            }
            updateCacheMeter();
            renderVisibleCache();
            syncImageNavigation();
    
            // 상세 화면의 선택 이미지와 갱신된 캐시 파일 정보 동기화.
            if (selectedCacheImage) {
                const updatedImage = cacheImageIndex.get(selectedCacheImage.id);
                if (updatedImage && updatedImage.modified_at !== selectedCacheImage.modified_at) {
                    if (regeneratingImages.has(updatedImage.id)) {
                        // 재생성 요청 완료 경로의 상세 메타데이터 갱신과 중복 방지.
                        selectedCacheImage = updatedImage;
                    } else {
                        showImageDialog(updatedImage);
                    }
                } else if (!updatedImage) {
                    imageDialogVersion += 1;
                    selectedImageRegenerable = false;
                    getInput("copy-metadata").disabled = true;
                    getInput("image-metadata").textContent = "이미지가 삭제되었거나 존재하지 않습니다.";
                    syncRegenerationButtons();
                    setStatus(getInput("image-dialog-status"), "캐시에 이미지가 없습니다.", "warning");
                }
            }
            refreshed = true;
        } catch (error) {
            if (version !== cacheGalleryVersion) {
                const superseded = null;
                return superseded;
            }
            setStatus(statusElement, "이미지 목록을 불러오지 못했습니다.", "error");
            if (!hooks.queue().active) {
                clearLiveGeneration();
                syncGalleryRegeneration();
            }
            renderVisibleCache();
            cacheSize = null;
            updateCacheMeter();
            console.error("[Naify] 캐시 조회 실패:", error);
        }
    
        return refreshed;
    }
    
    // 06. 이미지 상세 및 재생성.
    let selectedCacheImage = null;
    let imageDialogVersion = 0;
    let selectedImageRegenerable = false;
    const regeneratingImages = new Set();
    const deletingImages = new Set();
    let clearingCache = false;
    
    /** 재생성 버튼의 활성 상태 변경. */
    function setRegenerationButtonsDisabled(disabled) {
        getInput("image-regenerate-original").disabled = disabled;
        getInput("image-regenerate-current").disabled = disabled;
    }
    
    /** 선택 이미지의 재생성 가능 여부 및 개별 요청 상태에 따른 버튼 활성화. */
    function syncRegenerationButtons() {
        const id = selectedCacheImage?.id;
        const exists = id !== undefined && cacheImageIndex.has(id);
        const busy = !hooks.connected() || hooks.restarting() || clearingCache || regeneratingImages.has(id) || deletingImages.has(id) || hooks.queue().active?.id === id;
        const image = cacheImageIndex.get(id);
        favorites.sync(getInput("image-dialog-favorite"), image);
        const disabled = !exists || busy || !selectedImageRegenerable;
        setRegenerationButtonsDisabled(disabled);
        getInput("image-delete").disabled = !exists || busy || cacheImageIndex.get(id)?.favorite === true || favorites.has(id);
        syncGalleryRegeneration();
    }
    
    /** 선택 이미지 상세 표시 및 재생성 정보 조회. */
    async function showImageDialog(image) {
        const version = ++imageDialogVersion;
        selectedCacheImage = image;
        selectedImageRegenerable = false;
        const imageId = image.id;
        getInput("image-dialog-preview").src = getCacheImageUrl(image);
        getInput("image-dialog-path").value = image.path;
        const date = new Date(image.modified_at * 1000);
        getInput("image-date").textContent = date.toLocaleDateString("ko-KR");
        getInput("image-time").textContent = date.toLocaleTimeString("ko-KR");
        getInput("image-size").textContent = (image.size / 1024).toFixed(1) + " KB";
        feedback.cancel(getInput("image-dialog-status"));
        setStatus(getInput("image-dialog-status"), "재생성 정보 확인 중...");
        syncRegenerationButtons();
        syncImageNavigation();
        getInput("image-metadata").textContent = "조회 중...";
        getInput("copy-metadata").disabled = true;
        const dialog = getInput("image-dialog");
        if (!dialog.open) dialog.showModal();
        try {
            const response = await fetch(`/cache/image/${encodeURIComponent(imageId)}/metadata`, {
                cache: "no-store", headers: { "X-Naify-Action": "read-metadata" }
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            if (version !== imageDialogVersion || selectedCacheImage?.id !== imageId) return;
            selectedImageRegenerable = data.available === true && data.metadata !== null
                && typeof data.metadata === "object";
            if (selectedImageRegenerable) unavailableRegeneration.delete(imageId);
            else if (data.available === false) unavailableRegeneration.set(imageId, getCacheImageUrl(image));
            getInput("image-metadata").textContent = selectedImageRegenerable
                ? JSON.stringify(data.metadata, null, 2) : "생성 당시 정보가 없습니다.";
            getInput("copy-metadata").disabled = !selectedImageRegenerable;
            syncRegenerationButtons();
            setStatus(getInput("image-dialog-status"), regeneratingImages.has(imageId)
                ? "재생성 대기 또는 진행 중..."
                : data.available ? "" : "이 이미지에는 Naify 재생성 정보가 없습니다.", data.available ? "neutral" : "warning");
        } catch (error) {
            if (version === imageDialogVersion && selectedCacheImage?.id === imageId) {
                setStatus(getInput("image-dialog-status"), "재생성 정보를 읽지 못했습니다.", "error");
                getInput("image-metadata").textContent = "메타데이터 조회 실패";
            }
        }
    }
    
    /** 갤러리 및 상세창의 공통 이미지 재생성 요청. */
    async function regenerateImage(image, mode) {
        const imageId = image.id;
        if (!hooks.connected() || hooks.restarting() || clearingCache || regeneratingImages.has(imageId) || deletingImages.has(imageId)
            || hooks.queue().active?.id === imageId || unavailableRegeneration.get(imageId) === getCacheImageUrl(image)) return;
    
        const status = getInput("image-dialog-status");
        const galleryStatus = getInput("cache-action-status");
        regeneratingImages.add(imageId);
        syncRegenerationButtons();
        const pending = imageId.slice(0, 6) + " · 재생성 대기 또는 진행 중...";
        setStatus(galleryStatus, pending);
        if (selectedCacheImage?.id === imageId) setStatus(status, "재생성 대기 또는 진행 중...");
        let receivedResponse = false;
        try {
            const response = await fetch(`/cache/image/${encodeURIComponent(imageId)}/regenerate/${mode}`, {
                method: "POST",
                headers: { "X-Naify-Action": "regenerate-image" }
            });
            receivedResponse = true;
            if (!response.ok) {
                const message = await getResponseError(response);
                if (response.status === 409 && message.includes("no Naify regeneration metadata")) {
                    unavailableRegeneration.set(imageId, getCacheImageUrl(image));
                }
                throw new Error(message);
            }
            const revision = regeneratedImageVersions.get(imageId) ?? 0;
            regeneratedImageVersions.set(imageId, revision + 1);
            unavailableRegeneration.delete(imageId);
            const refreshed = await loadCacheGallery();
            const message = refreshed === false ? "재생성 완료 · 목록 갱신 실패" : "재생성 완료!";
            showTemporaryStatus(galleryStatus, imageId.slice(0, 6) + " · " + message);
            if (selectedCacheImage?.id === imageId) {
                const updatedImage = cacheImageIndex.get(imageId);
                if (updatedImage && refreshed !== false) {
                    await showImageDialog(updatedImage);
                } else {
                    getInput("image-dialog-preview").src = getCacheImageUrl(selectedCacheImage);
                }
                if (selectedCacheImage?.id === imageId) showTemporaryStatus(status, message);
            }
        } catch (error) {
            await loadCacheGallery();
            const prefix = receivedResponse ? "재생성 실패" : "재생성 결과 확인 실패";
            showTemporaryStatus(galleryStatus, imageId.slice(0, 6) + " · " + prefix + ": " + error.message, 7000);
            if (selectedCacheImage?.id === imageId) {
                showTemporaryStatus(status, prefix + ": " + error.message, 7000);
            }
        } finally {
            regeneratingImages.delete(imageId);
            syncRegenerationButtons();
        }
    }
    
    /** 상세창 선택 이미지의 공통 재생성 경로 연결. */
    async function regenerateSelectedImage(mode) {
        if (!selectedCacheImage || !selectedImageRegenerable) return;
        await regenerateImage(selectedCacheImage, mode);
    }
    
    /** 갤러리와 상세창의 공통 개별 삭제 및 목록 갱신. */
    async function deleteCachedImage(image) {
        const imageId = image.id;
        if (cacheImageIndex.get(imageId)?.favorite || favorites.has(imageId)) return;
        if (!hooks.connected() || hooks.restarting() || clearingCache || deletingImages.has(imageId) || regeneratingImages.has(imageId) || hooks.queue().active?.id === imageId) return;
        deletingImages.add(imageId);
        syncRegenerationButtons();
        const status = getInput("cache-action-status");
        try {
            const response = await fetch(`/cache/image/${encodeURIComponent(imageId)}`, {
                method: "DELETE", headers: { "X-Naify-Action": "delete-image" }
            });
            if (!response.ok) throw new Error(await getResponseError(response));
            if (selectedCacheImage?.id === imageId) getInput("image-dialog").close();
            setCacheImages(cacheImages.filter(entry => entry.id !== imageId));
            unavailableRegeneration.delete(imageId);
            regeneratedImageVersions.delete(imageId);
            renderVisibleCache();
            const refreshed = await loadCacheGallery();
            if (refreshed === false) {
                showTemporaryStatus(status, "이미지 삭제 완료 · 목록 갱신 실패");
            }
        } catch (error) {
            await loadCacheGallery();
            const message = "삭제 결과 확인 실패: " + error.message;
            showTemporaryStatus(status, message, 7000);
            if (selectedCacheImage?.id === imageId) showTemporaryStatus(getInput("image-dialog-status"), message, 7000);
        } finally {
            deletingImages.delete(imageId);
            syncRegenerationButtons();
        }
    }
    
    /** 사용자 확인 후 전체 캐시 삭제. */
    async function clearAllCache() {
        if (!hooks.connected() || hooks.restarting() || clearingCache || regeneratingImages.size || deletingImages.size) return;
        const confirmed = await askAction("이미지 전체 삭제", "생성된 이미지를 모두 삭제하시겠습니까?\n삭제된 이미지는 다음 요청 시 다시 생성됩니다.", {danger:true, confirm:"즐겨찾기 제외 전체 삭제", favorites:true});
        if (!confirmed || clearingCache || regeneratingImages.size || deletingImages.size || !hooks.connected() || hooks.restarting()) return;
    
        const statusElement = getInput("cache-action-status");
        clearingCache = true;
        syncRegenerationButtons();
    
        try {
            const response = await fetch("/cache?include_favorites=" + String(confirmed === "include-favorites"), {
                method: "DELETE",
                headers: { "X-Naify-Action": "clear-cache" }
            });
            if (!response.ok) {
                throw new Error(await getResponseError(response));
            }
    
            const result = await response.json();
            if (getInput("image-dialog").open) getInput("image-dialog").close();
            setCacheImages(confirmed === "include-favorites" ? [] : cacheImages.filter(image => image.favorite));
            unavailableRegeneration.clear();
            regeneratedImageVersions.clear();
            renderVisibleCache();
            const refreshed = await loadCacheGallery();
            const suffix = refreshed === false ? " · 목록 갱신 실패" : "";
            showTemporaryStatus(statusElement, `이미지 ${result.deleted_count}개 삭제 완료${suffix}`);
        } catch (error) {
            await loadCacheGallery();
            showTemporaryStatus(statusElement, `이미지 삭제 결과 확인 실패: ${error.message}`);
            console.error("[Naify] 캐시 삭제 실패:", error);
        } finally {
            clearingCache = false;
            syncRegenerationButtons();
        }
    }
    
    
    const favorites = new Favorites({
        prefix: "/cache",
        canUse: () => hooks.connected() && !hooks.restarting(),
        busy: id => clearingCache || deletingImages.has(id),
        getImage: id => cacheImageIndex.get(id),
        sync: syncRegenerationButtons,
        status: () => getInput(getInput("image-dialog").open ? "image-dialog-status" : "cache-action-status"),
        showStatus: showTemporaryStatus,
        changed: (id, favorite) => {
            if (selectedCacheImage?.id === id) selectedCacheImage.favorite = favorite;
            renderVisibleCache();
            syncImageNavigation();
            const dialog = getInput("image-dialog");
            if (cacheFavoritesOnly && !favorite && selectedCacheImage?.id === id && dialog.open) dialog.close();
        },
        refresh: loadCacheGallery
    });
    
    function enter() {
        updateGalleryHeight();
        updateCacheColumns();
        syncLiveGeneration();
        loadCacheGallery();
    }
    function leave(wasActive) {
        cacheGalleryVersion += 1;
        if (wasActive) resetCacheGallery();
    }
    function disconnect() {
        clearLiveGeneration();
        syncRegenerationButtons();
        cacheSummaryVersion += 1;
        cacheGalleryVersion += 1;
        cacheSize = null;
        updateCacheMeter();
    }
    function bind() {
        cacheGallery = new Gallery(getInput("cache-gallery"), {
            root: getInput("cache-gallery-scroll"), idKey: "imageId", idAttribute: "data-image-id",
            getUrl: getCacheImageUrl, getImage: id => cacheImageIndex.get(id),
            createThumbnail: createCacheImageElement, isActive: hooks.active, onHydrate: syncCacheItem
        });
        for (const [suffix, only] of [["all", false], ["favorite", true]]) {
            getInput("cache-filter-" + suffix).addEventListener("click", () => {
                if (cacheFavoritesOnly === only) return;
                cacheFavoritesOnly = only;
                if (only) clearLiveGeneration();
                else syncLiveGeneration();
                getInput("cache-gallery-scroll").scrollTop = 0;
                renderVisibleCache();
                syncImageNavigation();
            });
        }
        getInput("cache-sort").addEventListener("change", () => {
            renderVisibleCache();
            syncImageNavigation();
        });
        initializeCacheColumns();
        getInput("image-prev").addEventListener("click", () => navigateImage(-1));
        getInput("image-next").addEventListener("click", () => navigateImage(1));
        getInput("copy-metadata").addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(getInput("image-metadata").textContent);
                showTemporaryStatus(getInput("image-dialog-status"), "메타데이터 복사 완료");
            } catch (error) {
                showTemporaryStatus(getInput("image-dialog-status"), "메타데이터 복사 실패");
            }
        });
        getInput("image-dialog-close").addEventListener("click", () => getInput("image-dialog").close());
        getInput("image-dialog-favorite").addEventListener("click", () => {
            const image = cacheImageIndex.get(selectedCacheImage?.id);
            if (image) favorites.toggle(image);
        });
        getInput("image-dialog").addEventListener("close", () => {
            imageDialogVersion += 1;
            selectedCacheImage = null;
            selectedImageRegenerable = false;
            getInput("image-dialog-preview").removeAttribute("src");
        });
        getInput("image-regenerate-original").addEventListener("click", () => regenerateSelectedImage("original"));
        getInput("image-regenerate-current").addEventListener("click", () => regenerateSelectedImage("current"));
        getInput("image-delete").addEventListener("click", () => {
            if (selectedCacheImage) deleteCachedImage(selectedCacheImage);
        });
        getInput("image-dialog-copy").addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(getInput("image-dialog-path").value);
                showTemporaryStatus(getInput("image-dialog-status"), "경로를 복사했습니다.");
            } catch (error) {
                showTemporaryStatus(getInput("image-dialog-status"), "경로 복사에 실패했습니다.");
            }
        });
        getInput("refresh-cache").addEventListener("click", loadCacheGallery);
        getInput("clear-cache").addEventListener("click", clearAllCache);
    }
    return Object.freeze({bind, enter, leave, disconnect, refresh: loadCacheGallery, updateMeter: updateCacheMeter,
        syncControls: syncRegenerationButtons, syncLive: syncLiveGeneration});
}
