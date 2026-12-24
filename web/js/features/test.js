import { createButton } from "../components/controls.js";
import { getInput } from "../core/utils.js";
import { getResponseError } from "../core/api.js";
import { askAction } from "../components/dialog.js";
import { setStatus, syncCacheMeter, formatCacheUsage } from "../components/feedback.js";
import { Gallery } from "../components/gallery.js";
import { populateThumbnail } from "../components/thumbnail.js";
import { ImageViewer } from "../components/image-viewer.js";
import { createTestResult } from "./test-result.js";
import { Favorites, updateFavoriteFilter } from "./favorites.js";
import { MIN_RESOLUTION, MAX_RESOLUTION_SUM, RESOLUTION_STEP, normalizeResolutionFields, initializeResolutionControls, setGenerationExpanded, GENERATION_IDS, validGeneration, setFieldValue, collectGeneration, applyGenerationPatch, resizeTextarea } from "../components/fields.js";
import { WEIGHT_IDS, WEIGHT_NUMBER_IDS, syncWeightCard, loadWeightFields, collectWeights } from "../components/controls.js";
import { TabGroup } from "../components/tabs.js";

/** 독립 테스트 설정, 생성 요청, 결과 및 테스트 캐시 소유자. */
export function createTestManager(hooks) {
    const {settings, showStatus: showTemporaryStatus} = hooks;
    // 11. 독립 테스트 생성 및 테스트 이미지 관리.
    const TEST_PROMPT_IDS = ["base_prompt", "negative_prompt"];
    const TEST_SCENE_IDS = ["prompt", "char1", "char2", "char3"];
    let testInitialized = false;
    let testPresetBusy = false;
    let testDimension = "height";
    const testRequests = new Map();
    let testRequestSequence = 0;
    let testDisplayedSequence = 0;
    let testPreviewRevision = 0;
    const testResult = createTestResult({onChange: syncTestControls});
    let testCacheVersion = 0;
    let testCacheImages = [];
    let testCacheImageIndex = new Map();
    
    /** 테스트 이미지 목록 및 ID별 인덱스의 동기화. */
    function setTestCacheImages(images) {
        testCacheImages = images;
        testCacheImageIndex = new Map(images.map(image => [image.id, image]));
    }
    let testCacheBusy = false;
    let testSelectedImage = null;
    let testDetailVersion = 0;
    let testCacheSize = null;
    let testCacheLimit = null;
    let viewer;
    const testCompactQuery = window.matchMedia("(max-width: 900px)");
    let testSettingsExpanded = !testCompactQuery.matches;
    
    /** 입력값에 맞춘 단축 Markdown URL 예시 구성. */
    function updateTestUrlExample() {
        const slots = TEST_SCENE_IDS.map(id => getInput("test-" + id).value
            .split(",").map(tag => tag.trim().replace(/\s+/g, "_")).filter(Boolean).join(","));
        // 중간 빈 슬롯은 유지하고 미사용 후행 슬롯만 제거.
        while (slots.length > 1 && slots[slots.length - 1] === "") slots.pop();
        const valid = slots[0] !== "";
        if (!valid) slots[0] = "scene_prompt";
        // Danbooru 태그의 언더바·쉼표 보존, URL/Markdown 특수문자 안전 인코딩.
        const encoded = slots.map(value => encodeURIComponent(value.toWellFormed())
            .replace(/[!'()*]/g, char => "%" + char.charCodeAt(0).toString(16).toUpperCase())
            .replace(/%2C/g, ","));
        const markdown = "![](" + hooks.imageOrigin() + "/?" + encoded.join(";") + ")";
        getInput("test-url-preview").textContent = markdown;
        getInput("test-url-copy").disabled = !valid;
        getInput("test-url-hint").textContent = valid
            ? "공통 장면과 캐릭터를 세미콜론(;)으로 구분해요. 공백은 언더바로 변환돼요."
            : "Prompt에 공통 장면을 입력하면 실제 슬롯 구조가 표시돼요.";
        setStatus(getInput("test-url-status"), "");
    }
    
    /** 프롬프트 자동 높이의 입력·불러오기·탭 전환 동기화. */
    function resizeTestPrompts() {
        for (const id of [...TEST_PROMPT_IDS, ...TEST_SCENE_IDS]) resizeTextarea(getInput("test-" + id));
    }

    /** 테스트 생성 설정의 접기 상태와 현재 옵션 요약 갱신. */
    function syncTestSettingsSummary() {
        const width = getInput("test-width").valueAsNumber;
        const height = getInput("test-height").valueAsNumber;
        if (!testResult.hasResolution && Number(width) >= MIN_RESOLUTION && Number(height) >= MIN_RESOLUTION &&
            Number(width) % RESOLUTION_STEP === 0 && Number(height) % RESOLUTION_STEP === 0 &&
            Number(width) + Number(height) <= MAX_RESOLUTION_SUM) {
            testResult.setRatio(Number(width), Number(height));
        }
        setGenerationExpanded("test-", testSettingsExpanded);
    }
    
    /** 표시할 대기 또는 생성 요청의 해상도 스냅샷 적용. */
    function showTestRequest(request) {
        testDisplayedSequence = request.sequence;
        testPreviewRevision = 0;
        testResult.setResolution(request.width, request.height);
        testResult.set(null);
    }
    
    /** 좁은 화면에서 생성 조작 영역만 본문 외부의 하단으로 이동. */
    function syncTestResultPlacement() {
        const footer = getInput("test-actions-footer");
        const actions = getInput("test-generation-actions");
        const compact = testCompactQuery.matches;
        const target = compact ? footer : getInput("test-actions-home");
        if (actions.parentElement !== target) target.appendChild(actions);
        footer.hidden = !hooks.active() || !compact;
    }
    
    /** 테스트 입력 초기값과 조작 가능 상태 동기화. */
    function syncTestControls() {
        const connected = hooks.connected() && !hooks.restarting();
        const generate = getInput("test-generate");
        generate.disabled = !connected || !testInitialized;
        generate.textContent = testRequests.size > 0 ? "테스트 생성 추가" : "테스트 생성";
        const presetUnavailable = !connected || !settings.savedFields || !settings.ready || settings.busy || testPresetBusy;
        getInput("test-load-preset").disabled = presetUnavailable;
        getInput("test-export-preset").disabled = presetUnavailable || !testInitialized;
        getInput("test-cache-refresh").disabled = !connected || testCacheBusy;
        getInput("test-cache-clear").disabled = !connected || testCacheBusy || testCacheImages.length === 0;
        for (const item of getInput("test-cache-gallery").querySelectorAll("figure[data-test-image-id]:not(.cache-placeholder)")) {
            const image = testCacheImageIndex.get(item.dataset.testImageId);
            if (!image) continue;
            const favoriteButton = item.querySelector(".cache-favorite-button");
            if (favoriteButton) favorites.sync(favoriteButton, image);
            for (const button of item.querySelectorAll("[data-test-action]")) {
                button.disabled = !connected || testCacheBusy || (button.dataset.testAction === "delete" && (image.favorite || favorites.has(image.id)));
            }
        }
        const resultAvailable = testResult.imageId !== null && testCacheImageIndex.has(testResult.imageId);
        getInput("test-result-open").disabled = !resultAvailable;
        const selectedExists = testSelectedImage !== null && testCacheImageIndex.has(testSelectedImage.id);
        favorites.sync(getInput("test-image-favorite"), selectedExists ? testSelectedImage : null);
        getInput("test-image-restore").disabled = !connected || testCacheBusy || !selectedExists;
        getInput("test-image-delete").disabled = !connected || testCacheBusy || !selectedExists ||
            testSelectedImage?.favorite === true || favorites.has(testSelectedImage?.id);
        hooks.onImportAvailabilityChanged();
    }
    
    /** 테스트 입력의 NAI 메타데이터 반영 가능 여부. */
    function canImportNovelAI() {
        return testInitialized && !testPresetBusy && !hooks.restarting() && hooks.connected();
    }

    /** 가져온 공통 캡션과 캐릭터를 독립 테스트 입력에 반영. */
    function applyNovelAI(data) {
        if (!canImportNovelAI()) return;
        testDimension = applyGenerationPatch("test-", data.generation, testDimension);
        setFieldValue("test-", "base_prompt", data.prompt.base_prompt);
        // NovelAI에는 Naify의 Base/장면 구분이 없으므로 중복 결합 방지.
        setFieldValue("test-", "prompt", "");
        if (Object.hasOwn(data.prompt, "negative_prompt")) {
            setFieldValue("test-", "negative_prompt", data.prompt.negative_prompt);
        }
        if (Object.hasOwn(data.prompt, "characters")) {
            for (const [index, id] of TEST_SCENE_IDS.slice(1).entries()) {
                setFieldValue("test-", id, data.prompt.characters[index] ?? "");
            }
            if (data.prompt.characters.length) getInput("test-characters").open = true;
        }
        syncTestSettingsSummary();
        resizeTestPrompts();
        updateTestUrlExample();
    }

    /** 영구 설정과 독립된 테스트 필드의 초기화 및 명시적 복원. */
    function loadSavedTestSettings() {
        const saved = settings.savedFields;
        if (!saved) return;
        for (const id of [...GENERATION_IDS, ...TEST_PROMPT_IDS]) setFieldValue("test-", id, saved[id]);
        loadWeightFields("test-", {url_prompt_weight_enabled: saved[WEIGHT_IDS[0]] === "true", url_prompt_weight: saved[WEIGHT_IDS[1]], url_character_weight: saved[WEIGHT_IDS[2]]});
        testDimension = settings.savedDimension;
        testInitialized = true;
        resizeTestPrompts();
        syncTestSettingsSummary();
        syncTestControls();
    }
    
    /** 활성 상태를 변경하지 않는 저장 프리셋 선택 및 테스트 입력 복사. */
    async function loadTestPreset() {
        if (getInput("test-load-preset").disabled) return;
        const status = getInput("test-generation-status");
        testPresetBusy = true;
        syncTestControls();
        try {
            const response = await fetch("/presets", {cache: "no-store"});
            if (!response.ok) throw new Error(await getResponseError(response));
            const data = await response.json();
            if (!Array.isArray(data.names) || !data.names.every(name => typeof name === "string") ||
                !data.names.includes(data.active_preset)) throw new Error("잘못된 프리셋 목록");
            const names = [...data.names].sort((a, b) => a.localeCompare(b, "ko", {
                sensitivity: "variant", numeric: false
            }));
            const name = await askAction("프리셋 불러오기", "테스트 설정에 복사할 프리셋을 선택하세요.", {
                presets: names, selectedPreset: data.active_preset, confirm: "불러오기"
            });
            if (name === null) return;
            const presetResponse = await fetch("/presets/config?name=" + encodeURIComponent(name), {
                cache: "no-store", headers: {"X-Naify-Action": "read-preset"}
            });
            if (!presetResponse.ok) throw new Error(await getResponseError(presetResponse));
            const preset = await presetResponse.json();
            const valid = validGeneration(preset.generation) &&
                TEST_PROMPT_IDS.every(id => typeof preset.prompt?.[id] === "string");
            if (!valid) throw new Error("잘못된 프리셋 설정");
            for (const id of GENERATION_IDS) setFieldValue("test-", id, preset.generation[id]);
            for (const id of TEST_PROMPT_IDS) setFieldValue("test-", id, preset.prompt[id]);
            loadWeightFields("test-", preset.prompt);
            testDimension = "height";
            testInitialized = true;
            resizeTestPrompts();
            syncTestSettingsSummary();
            showTemporaryStatus(status, "프리셋 불러오기 완료!", "success");
        } catch (error) {
            setStatus(status, "프리셋 불러오기 실패: " + error.message, "error");
        } finally {
            testPresetBusy = false;
            syncTestControls();
        }
    }
    
    /** 테스트 설정의 활성 프리셋 편집 화면 복사 및 미저장 상태 유지. */
    async function exportTestPreset() {
        if (getInput("test-export-preset").disabled) return;
        normalizeResolutionFields("test-", testDimension, true);
        const {data, invalid} = collectTestInput("");
        if (invalid) {
            testSettingsExpanded = true;
            syncTestSettingsSummary();
            invalid.focus();
            setStatus(getInput("test-generation-status"), "잘못된 숫자 입력값을 확인하세요.", "error");
            return;
        }
        const ids = [...GENERATION_IDS, ...TEST_PROMPT_IDS, ...WEIGHT_IDS];
        const target = settings.activePreset;
        const dirty = ids.some(id => getInput(id).value !== settings.savedFields[id]);
        testPresetBusy = true;
        syncTestControls();
        try {
            if (dirty) {
                const confirmed = await askAction("프리셋으로 내보내기",
                    "'" + target + "'의 저장되지 않은 생성 및 프롬프트 설정을 테스트 값으로 바꿀까요?\n설정 저장 전에는 실제 프리셋에 반영되지 않아요.",
                    {confirm: "내보내기"});
                if (!confirmed) return;
            }
            if (!settings.ready || settings.busy || settings.activePreset !== target || !hooks.connected() || hooks.restarting()) return;
            hooks.selectTab("settings");
            settings.applyDraft(data, ids, testDimension);
            showTemporaryStatus(getInput("save-status"), "'" + target + "' 편집 화면으로 내보냈어요. 설정 저장을 눌러 반영하세요.", "success");
        } finally {
            testPresetBusy = false;
            syncTestControls();
        }
    }
    
    /** 입력한 테스트 값의 스냅샷 구성 및 수치 검증. */
    function collectTestInput(token) {
        let {generation, invalid} = collectGeneration("test-");
        for (const id of WEIGHT_NUMBER_IDS) {
            const field = getInput("test-" + id);
            const valid = field.value !== "" && field.validity.valid;
            field.setAttribute("aria-invalid", String(!valid));
            if (!valid && invalid === null) {
                syncWeightCard("test-", true);
                invalid = field;
            }
        }
        const data = {
            token, generation,
            prompt_settings: {...Object.fromEntries(TEST_PROMPT_IDS.map(id => [id, getInput("test-" + id).value])), ...collectWeights("test-")},
            ...Object.fromEntries(TEST_SCENE_IDS.map(id => [id, getInput("test-" + id).value]))
        };
        const result = {data, invalid};
    
        return result;
    }
    
    /** 현재 테스트 요청에 해당하는 최신 중간 프리뷰만 반영. */
    async function loadTestPreview(revision, token) {
        try {
            const response = await fetch("/generation/preview/" + revision, {
                cache: "no-store", headers: {"X-Naify-Action": "read-preview"}
            });
            if (!response.ok) throw new Error("프리뷰 조회 실패");
            const blob = await response.blob();
            const isCurrent = () => testResult.imageId === null &&
                testRequests.get(token)?.sequence === testDisplayedSequence && !testRequests.get(token)?.finalizing &&
                testPreviewRevision === revision && hooks.connected() &&
                hooks.queue().active?.test_token === token;
            if (isCurrent()) await testResult.set(blob, null, isCurrent);
        } catch (error) {
            // 최신 프리뷰만 재조회 가능 상태로 전환, 정상 표시 이미지 유지.
            if (testRequests.get(token)?.sequence === testDisplayedSequence &&
                testPreviewRevision === revision) testPreviewRevision = 0;
        }
    }
    
    /** 공유 대기열에서 이 화면의 활성 테스트 요청 표시. */
    function syncTestProgress() {
        const active = hooks.connected() && testRequests.has(hooks.queue().active?.test_token) ? hooks.queue().active : null;
        if (active === null) {
            if (!testResult.hasResolution) {
                const next = testRequests.values().next().value;
                if (next && next.sequence > testDisplayedSequence) showTestRequest(next);
            }
            return;
        }
        const request = testRequests.get(active.test_token);
        if (request.sequence > testDisplayedSequence) showTestRequest(request);
        if (!request.finalizing && request.sequence === testDisplayedSequence && active.preview_revision > 0 && active.preview_revision !== testPreviewRevision) {
            testPreviewRevision = active.preview_revision;
            loadTestPreview(testPreviewRevision, active.test_token);
        }
    }
    
    /** 임시 입력 스냅샷으로 신규 생성 요청 등록 및 순차 결과 표시. */
    async function generateTestImage() {
        if (getInput("test-generate").disabled) return;
        const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
        normalizeResolutionFields("test-", testDimension, true);
        syncTestSettingsSummary();
        const {data, invalid} = collectTestInput(token);
        const status = getInput("test-generation-status");
        if (invalid) {
            testSettingsExpanded = true;
            syncTestSettingsSummary();
            invalid.focus();
            setStatus(status, "잘못된 숫자 입력값을 확인하세요.", "error");
            return;
        }
        const quality = getInput("test_webp_quality");
        const qualityValue = quality.valueAsNumber;
        const qualityValid = Number.isInteger(qualityValue) && qualityValue >= 1 && qualityValue <= 100;
        quality.setAttribute("aria-invalid", String(!qualityValid));
        if (!qualityValid) {
            quality.focus();
            setStatus(getInput("test-cache-action-status"), "WebP 압축 품질은 1~100의 정수로 입력하세요.", "error");
            return;
        }
        data.webp_quality = qualityValue;
        const sequence = ++testRequestSequence;
        const request = {sequence, width: data.generation.width, height: data.generation.height, finalizing: false};
        const firstPending = testRequests.size === 0;
        testRequests.set(token, request);
        if (firstPending) showTestRequest(request);
        setStatus(status, "");
        syncTestControls();
        syncTestProgress();
        try {
            const response = await fetch("/test/generate", {
                method: "POST", headers: {
                    "Content-Type": "application/json",
                    "X-Naify-Action": "test-generate",
                    "X-Naify-Resolution-Priority": testDimension
                }, body: JSON.stringify(data)
            });
            if (!response.ok) throw new Error(await getResponseError(response));
            const blob = await response.blob();
            const imageId = response.headers.get("X-Naify-Image-Id");
            if (!/^[0-9a-f]{64}$/.test(imageId ?? "")) throw new Error("잘못된 이미지 ID");
            // 다음 작업의 중간 프리뷰를 이전 작업의 지연 응답으로 덮어쓰는 상황 방지.
            request.finalizing = true;
            if (sequence >= testDisplayedSequence) {
                testDisplayedSequence = sequence;
                testPreviewRevision = 0;
                testResult.setResolution(request.width, request.height);
                try {
                    await testResult.set(blob, imageId, () => sequence === testDisplayedSequence);
                } catch (error) {
                    if (sequence === testDisplayedSequence) setStatus(status, "생성 완료 · 결과 이미지 표시 실패", "warning");
                }
            }
        } catch (error) {
            if (sequence === testDisplayedSequence) {
                setStatus(status, "테스트 생성 실패: " + error.message, "error");
                testResult.clearResolution();
                testResult.set(null);
                syncTestSettingsSummary();
            }
        } finally {
            testRequests.delete(token);
            syncTestControls();
            syncTestProgress();
            if (hooks.active()) loadTestCache();
        }
    }
    
    /** 테스트 캐시 전용 이미지 URL 구성. */
    function getTestImageUrl(image) {
        const url = "/test-cache/image/" + encodeURIComponent(image.id) + "?v=" + encodeURIComponent(image.modified_at);
        return url;
    }
    
    /** 테스트 이미지 상세 모달 및 선택 상태 반영. */
    function showTestImage(image, direction = 0) {
        testDetailVersion += 1;
        testSelectedImage = image;
        viewer.setImage(getTestImageUrl(image), direction);
        viewer.sync();
        setStatus(getInput("test-image-status"), "");
        const dialog = getInput("test-image-dialog");
        if (!dialog.open) dialog.showModal();
        syncTestControls();
    }
    
    /** 테스트 캐시 썸네일과 설정 불러오기 및 삭제 버튼 구성. */
    function createTestImageCard(slot, image) {
        const restore = createButton({variant: "secondary", className: "cache-action-button", text: "설정 불러오기"});
        restore.dataset.testAction = "restore";
        restore.addEventListener("click", () => {
            const current = testCacheImageIndex.get(image.id);
            if (current) restoreTestImage(current);
        });
        const remove = createButton({variant: "danger", className: "cache-action-button", icon: "delete",
            title: "이미지 삭제", label: "테스트 이미지 삭제"});
        remove.dataset.testAction = "delete";
        remove.addEventListener("click", () => {
            const current = testCacheImageIndex.get(image.id);
            if (current) deleteTestImage(current);
        });
        populateThumbnail(slot, {
            url: getTestImageUrl(image), alt: "테스트 이미지", label: "테스트 이미지 상세 보기",
            onOpen: () => {
                const current = testCacheImageIndex.get(image.id);
                if (current) showTestImage(current);
            },
            favorite: favorites.create(image), actions: [restore, remove], layout: "text-icon"
        });
    }

    /** 테스트 갤러리와 상세 탐색의 동일한 표시 순서. */
    function visibleTestImages() {
        const images = testCacheImages.filter(image => !testFavoritesOnly || image.favorite === true);
        return images;
    }

    /** 테스트 캐시 전체 슬롯 및 독립 필터 반영. */
    function renderTestCache() {
        updateFavoriteFilter("test-cache", testCacheImages, testFavoritesOnly);
        const images = visibleTestImages();
        viewer.sync();
        testGallery.setImages(images, {emptyText: testFavoritesOnly ? "즐겨찾기 이미지가 없습니다." : "생성된 테스트 이미지가 없습니다."});
        syncTestControls();
    }
    
    /** 테스트 캐시 용량 및 알 수 없는 상태의 공통 표시. */
    function updateTestCacheMeter() {
        const {ratio, label} = formatCacheUsage(testCacheSize, testCacheLimit);
        syncCacheMeter(getInput("test-cache-meter"), "test-cache-meter-fill", ratio);
        getInput("test-cache-usage").textContent = label;
    }

    /** 선택 이미지의 외부 삭제 및 파일 변경 동기화. */
    function syncTestDetail() {
        if (!testSelectedImage) return;
        const current = testCacheImageIndex.get(testSelectedImage.id);
        if (!current) {
            setStatus(getInput("test-image-status"), "캐시에 이미지가 없습니다.", "warning");
        } else {
            if (current.modified_at !== testSelectedImage.modified_at) viewer.setImage(getTestImageUrl(current));
            testSelectedImage = current;
        }
    }

    /** 작업 대상과 현재 상세창이 일치할 때만 상세 상태 표시. */
    function detailStatus(image, version) {
        const same = image && getInput("test-image-dialog").open &&
            testSelectedImage?.id === image.id && testDetailVersion === version;
        const status = getInput(same ? "test-image-status" : "test-cache-action-status");
        return status;
    }

    /** 테스트 캐시 목록 및 사용량 조회 결과 반환. */
    async function loadTestCache() {
        if (!hooks.active()) return null;
        const version = ++testCacheVersion;
        const status = getInput("test-cache-status");
        try {
            const response = await fetch("/test-cache/status", {
                cache: "no-store", headers: {"X-Naify-Action": "read-test-cache"}
            });
            if (!response.ok) throw new Error(await getResponseError(response));
            const data = await response.json();
            if (version !== testCacheVersion || !hooks.active()) return null;
            if (!Array.isArray(data.images) || !Number.isFinite(data.cache_size) || data.cache_size < 0 ||
                !Number.isFinite(data.max_cache_size) || data.max_cache_size <= 0 ||
                !data.images.every(image => /^[0-9a-f]{64}$/.test(image.id) && Number.isFinite(image.modified_at))) {
                throw new Error("잘못된 이미지 목록");
            }
            setTestCacheImages(data.images);
            syncTestDetail();
            testCacheSize = data.cache_size;
            testCacheLimit = data.max_cache_size;
            updateTestCacheMeter();
            setStatus(status, "테스트 이미지 " + data.images.length + "개");
            renderTestCache();
            return true;
        } catch (error) {
            if (version !== testCacheVersion || !hooks.active()) return null;
            testCacheSize = null;
            updateTestCacheMeter();
            setStatus(status, "테스트 이미지 목록 조회 실패", "error");
            return false;
        }
    }
    
    /** 이미지 생성 당시 설정만 테스트 입력으로 복원. */
    async function restoreTestImage(image) {
        if (testCacheBusy || !hooks.connected() || hooks.restarting()) return;
        testCacheBusy = true;
        syncTestControls();
        const dialog = getInput("test-image-dialog");
        const version = testDetailVersion;
        try {
            const response = await fetch("/test-cache/image/" + image.id + "/metadata", {
                cache: "no-store", headers: {"X-Naify-Action": "read-metadata"}
            });
            if (!response.ok) throw new Error(await getResponseError(response));
            const result = await response.json();
            const metadata = result.metadata;
            if (!result.available || !metadata ||
                !validGeneration(metadata.generation) ||
                !TEST_PROMPT_IDS.every(id => typeof metadata.prompt_settings?.[id] === "string") ||
                !TEST_SCENE_IDS.every(id => typeof metadata[id] === "string")) throw new Error("생성 당시 설정 없음");
            for (const id of GENERATION_IDS) setFieldValue("test-", id, metadata.generation[id]);
            for (const id of TEST_PROMPT_IDS) setFieldValue("test-", id, metadata.prompt_settings[id]);
            loadWeightFields("test-", metadata.prompt_settings);
            for (const id of TEST_SCENE_IDS) setFieldValue("test-", id, metadata[id]);
            getInput("test-characters").open = TEST_SCENE_IDS.slice(1).some(id => metadata[id] !== "");
            testDimension = "height";
            testInitialized = true;
            resizeTestPrompts();
            syncTestSettingsSummary();
            updateTestUrlExample();
            if (dialog.open && testSelectedImage?.id === image.id && testDetailVersion === version) dialog.close();
            if (hooks.active() && !dialog.open) getInput("dashboard-content").scrollTop = 0;
            showTemporaryStatus(getInput("test-generation-status"), "이미지 설정 불러오기 완료!", "success");
        } catch (error) {
            showTemporaryStatus(detailStatus(image, version), "설정 불러오기 실패: " + error.message, "error");
        } finally {
            testCacheBusy = false;
            syncTestControls();
        }
    }
    
    /** 테스트 이미지 개별 또는 전체 삭제 및 목록 갱신. */
    async function deleteTestImage(image = null) {
        if (testCacheBusy || !hooks.connected() || hooks.restarting()) return;
        if (image !== null && (testCacheImageIndex.get(image.id)?.favorite || favorites.has(image.id))) return;
        const confirmed = image === null ? await askAction("테스트 이미지 전체 삭제", "테스트 이미지를 모두 삭제하시겠습니까?", {danger:true, confirm:"즐겨찾기 제외 전체 삭제", favorites:true}) : true;
        if (!confirmed) return;
        if (testCacheBusy || !hooks.connected() || hooks.restarting()) return;
        testCacheBusy = true;
        syncTestControls();
        const dialog = getInput("test-image-dialog");
        const version = testDetailVersion;
        const previousImages = visibleTestImages();
        try {
            const response = await fetch(image === null ? "/test-cache?include_favorites=" + String(confirmed === "include-favorites") : "/test-cache/image/" + image.id, {
                method: "DELETE", headers: {"X-Naify-Action": image === null ? "clear-test-cache" : "delete-test-image"}
            });
            if (!response.ok) throw new Error(await getResponseError(response));
            // 이전 목록 응답 무효화 및 확인된 삭제의 즉시 반영.
            const currentImages = visibleTestImages();
            testCacheVersion += 1;
            setTestCacheImages(testCacheImages.filter(entry => image !== null ? entry.id !== image.id :
                confirmed !== "include-favorites" && entry.favorite === true));
            if (image !== null) {
                viewer.afterDeletion(image.id, currentImages.some(entry => entry.id === image.id) ? currentImages : previousImages);
            } else if (dialog.open && !testCacheImageIndex.has(testSelectedImage?.id)) {
                dialog.close();
            }
            testCacheSize = null;
            updateTestCacheMeter();
            if (hooks.active()) renderTestCache();
            const refreshed = await loadTestCache();
            showTemporaryStatus(getInput("test-cache-action-status"), "테스트 이미지 삭제 완료" +
                (refreshed === false ? " · 목록 갱신 실패" : ""), refreshed === false ? "warning" : "success");
        } catch (error) {
            await loadTestCache();
            showTemporaryStatus(detailStatus(image, version), "테스트 이미지 삭제 결과 확인 실패: " + error.message, "warning");
        } finally {
            testCacheBusy = false;
            syncTestControls();
        }
    }
    
    /** 테스트 프롬프트 탭 및 독립 생성·캐시 조작 이벤트 연결. */
    function initializeTestGeneration() {
        const tabs = new TabGroup(["base", "nega"], "test-prompt-tab-", "test-prompt-panel-");
        tabs.bind((name, focus) => {
            tabs.select(name, focus);
            resizeTestPrompts();
        });
        // 너비 또는 가시성 변화만 감지하여 자동 높이 변경에 따른 반복 갱신 방지.
        const promptWidths = new WeakMap();
        const observer = new ResizeObserver(entries => {
            for (const entry of entries) {
                const width = entry.contentRect.width;
                if (promptWidths.get(entry.target) !== width) {
                    promptWidths.set(entry.target, width);
                    if (width > 0) requestAnimationFrame(() => resizeTextarea(entry.target));
                }
            }
        });
        for (const id of [...TEST_PROMPT_IDS, ...TEST_SCENE_IDS]) {
            const textarea = getInput("test-" + id);
            textarea.addEventListener("input", () => resizeTextarea(textarea));
            observer.observe(textarea);
        }
        getInput("test-characters").addEventListener("toggle", resizeTestPrompts);
        initializeResolutionControls("test-", dimension => { testDimension = dimension; }, syncTestSettingsSummary);
        for (const id of GENERATION_IDS.filter(id => id !== "width" && id !== "height")) {
            getInput("test-" + id).addEventListener("input", () => {
                getInput("test-" + id).removeAttribute("aria-invalid");
                syncTestSettingsSummary();
            });
        }
        getInput("test-swap-resolution").addEventListener("click", () => {
            const width = getInput("test-width");
            const height = getInput("test-height");
            [width.value, height.value] = [height.value, width.value];
            testDimension = testDimension === "width" ? "height" : "width";
            normalizeResolutionFields("test-", testDimension, true);
            syncTestSettingsSummary();
        });
        getInput("test-settings-toggle").addEventListener("click", () => {
            testSettingsExpanded = !testSettingsExpanded;
            syncTestSettingsSummary();
        });
        testCompactQuery.addEventListener("change", () => {
            syncTestResultPlacement();
        });
        for (const id of TEST_SCENE_IDS) getInput("test-" + id).addEventListener("input", updateTestUrlExample);
        getInput("test-url-copy").addEventListener("click", async () => {
            const status = getInput("test-url-status");
            try {
                await navigator.clipboard.writeText(getInput("test-url-preview").textContent);
                showTemporaryStatus(status, "예시 Markdown 복사 완료", "success");
            } catch (error) {
                showTemporaryStatus(status, "복사 실패 · 예시를 직접 선택해 복사해 주세요.", "warning");
            }
        });
        syncTestSettingsSummary();
        updateTestUrlExample();
        syncTestResultPlacement();
        getInput("test-load-preset").addEventListener("click", loadTestPreset);
        getInput("test-export-preset").addEventListener("click", exportTestPreset);
        getInput("test-generate").addEventListener("click", generateTestImage);
        getInput("test_webp_quality").addEventListener("input", () => {
            getInput("test_webp_quality").removeAttribute("aria-invalid");
            setStatus(getInput("test-cache-action-status"), "");
        });
        testResult.bind();
        getInput("test-result-open").addEventListener("click", () => {
            const image = testCacheImageIndex.get(testResult.imageId);
            if (image) {
                if (testFavoritesOnly && !image.favorite) {
                    testFavoritesOnly = false;
                    renderTestCache();
                }
                showTestImage(image);
            }
        });
        getInput("test-image-favorite").addEventListener("click", () => {
            if (testSelectedImage) favorites.toggle(testSelectedImage);
        });
        getInput("test-cache-refresh").addEventListener("click", loadTestCache);
        getInput("test-cache-clear").addEventListener("click", () => deleteTestImage());
        const dialog = getInput("test-image-dialog");
        getInput("test-image-close").addEventListener("click", () => dialog.close());
        getInput("test-image-restore").addEventListener("click", () => {
            if (testSelectedImage) restoreTestImage(testSelectedImage);
        });
        getInput("test-image-delete").addEventListener("click", () => {
            if (testSelectedImage) deleteTestImage(testSelectedImage);
        });
        dialog.addEventListener("close", () => {
            testDetailVersion += 1;
            testSelectedImage = null;
            viewer.sync();
            syncTestControls();
        });
    }
    
    
    let testFavoritesOnly = false;
    let testGallery;
    const favorites = new Favorites({
        prefix: "/test-cache",
        canUse: () => hooks.connected() && !hooks.restarting(),
        busy: () => testCacheBusy,
        getImage: id => testCacheImageIndex.get(id),
        sync: syncTestControls,
        status: id => getInput(getInput("test-image-dialog").open && testSelectedImage?.id === id ? "test-image-status" : "test-cache-action-status"),
        showStatus: showTemporaryStatus,
        changed: (id, favorite) => {
            if (testSelectedImage?.id === id) testSelectedImage.favorite = favorite;
            if (hooks.active()) renderTestCache();
            const dialog = getInput("test-image-dialog");
            if (testFavoritesOnly && !favorite && testSelectedImage?.id === id && dialog.open) dialog.close();
        },
        refresh: loadTestCache
    });
    function enter() {
        if (!testInitialized) loadSavedTestSettings();
        resizeTestPrompts();
        loadTestCache();
        syncTestControls();
        syncTestProgress();
    }
    function disconnect() {
        testCacheVersion += 1;
        testCacheSize = null;
        testPreviewRevision = 0;
        updateTestCacheMeter();
        syncTestControls();
    }
    function leave() {
        testCacheVersion += 1;
        testGallery.clear();
    }
    function onSettingsLoaded() {
        if (hooks.active() && !testInitialized) loadSavedTestSettings();
    }
    function bind() {
        viewer = new ImageViewer(getInput("test-image-dialog"), getInput("test-image-position"), {
            images: visibleTestImages, selectedId: () => testSelectedImage?.id,
            url: getTestImageUrl, select: showTestImage
        });
        testGallery = new Gallery(getInput("test-cache-gallery"), {
            root: getInput("dashboard-content"), idKey: "testImageId", idAttribute: "data-test-image-id",
            getUrl: getTestImageUrl, getImage: id => testCacheImageIndex.get(id),
            populateThumbnail: createTestImageCard, isActive: hooks.active, onBatch: syncTestControls
        });
        for (const [suffix, only] of [["all", false], ["favorite", true]]) {
            getInput("test-cache-filter-" + suffix).addEventListener("click", () => {
                if (testFavoritesOnly === only) return;
                testFavoritesOnly = only;
                renderTestCache();
            });
        }
        initializeTestGeneration();
    }
    return Object.freeze({bind, enter, leave, disconnect, onSettingsLoaded, refresh: loadTestCache,
        syncControls: syncTestControls, syncProgress: syncTestProgress, syncPlacement: syncTestResultPlacement,
        updateUrl: updateTestUrlExample, canImportNovelAI, applyNovelAI});
}
