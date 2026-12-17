import { getInput } from "../core/utils.js";
import { getResponseError } from "../core/api.js";
import { askAction } from "../components/dialog.js";
import { setStatus } from "../components/feedback.js";
import { normalizeResolutionFields, initializeResolutionControls, syncGenerationSummary } from "../components/fields.js";
import { WEIGHT_IDS, WEIGHT_NUMBER_IDS, syncWeightCard, loadWeightFields, collectWeights } from "../components/controls.js";

const SETTING_IDS = [
    "model", "width", "height", "steps", "prompt_guidance", "sampler",
    "prompt_guidance_rescale", "noise_schedule", "base_prompt",
    "negative_prompt", "max_cache_size", "webp_quality", ...WEIGHT_IDS
];

/** 프리셋 관리 요청 및 JSON 결과 반환. */
export async function presetRequest(url, method, body = null) {
    const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", "X-Naify-Action": "manage-preset" },
        ...(body === null ? {} : { body: JSON.stringify(body) })
    });
    if (!response.ok) {
        throw new Error(await getResponseError(response));
    }
    const result = await response.json();
    return result;
}


/** 설정 스냅샷, 프리셋 전환 및 저장 트랜잭션의 단일 소유자. */
export class SettingsManager {
    #savedFields = null;
    #savedCacheLimit = null;
    #savedTestQuality = 90;
    #savedDimension = "height";
    #activePreset = null;
    #presetCount = 0;
    #settingsBusy = false;
    #settingsReady = false;
    #presetsReady = false;
    #lastEditedDimension = "height";
    #hooks;
    constructor(hooks) { this.#hooks = hooks; }
    get savedFields() { return this.#savedFields === null ? null : {...this.#savedFields}; }
    get savedCacheLimit() { return this.#savedCacheLimit; }
    get savedDimension() { return this.#savedDimension; }
    get activePreset() { return this.#activePreset; }
    get ready() { return this.#settingsReady; }
    get busy() { return this.#settingsBusy; }

    /** 테스트 값의 편집 화면 반영 및 저장 상태 갱신. */
    applyDraft(data, ids, dimension) {
        for (const id of ids) {
            const field = getInput(id);
            const value = String(data.generation[id] ?? data.prompt_settings[id]);
            if (field.tagName === "SELECT" && !Array.from(field.options).some(option => option.value === value)) {
                field.add(new Option(value, value));
            }
            field.value = value;
            field.removeAttribute("aria-invalid");
        }
        loadWeightFields("", data.prompt_settings);
        this.#lastEditedDimension = dimension;
        this.#hooks.resizePrompt();
        this.syncDirty();
    }

    bind() {
        document.addEventListener("keydown", event => {
            if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
            event.preventDefault();
            if (document.querySelector("dialog[open]")) return;
            const save = getInput("save-button");
            if (!save.closest(".save-actions").hidden && !save.disabled) this.save();
        });
        getInput("swap-resolution").addEventListener("click", () => this.#swapResolution());
        initializeResolutionControls("", dimension => { this.#lastEditedDimension = dimension; }, () => this.syncDirty());
        for (const id of SETTING_IDS) getInput(id).addEventListener("input", () => {
            getInput(id).removeAttribute("aria-invalid");
            this.syncDirty();
        });
        new ResizeObserver(() => this.#updateSaveSpace()).observe(getInput("save-button").closest(".save-actions"));
        getInput("revert-settings").addEventListener("click", () => this.revert());
        getInput("reload-settings").addEventListener("click", async () => {
            if (this.busy) return;
            this.setBusy(true);
            try { await this.refresh(); } finally { this.setBusy(false); }
        });
        getInput("save-button").addEventListener("click", () => this.save());
        for (const action of ["activate", "create", "rename", "delete"]) {
            getInput(action === "activate" ? "preset-select" : "preset-" + action)
                .addEventListener(action === "activate" ? "change" : "click", () => this.managePreset(action));
        }
    }

    /** 서버에서 불러온 설정과 현재 입력값의 변경 개수 비교. */
    countChangedFields() {
        const count = this.#savedFields === null ? 0 : SETTING_IDS.filter(
            id => getInput(id).value !== this.#savedFields[id]
        ).length;
    
        return count;
    }
    
    /** 서버 상태와 변경 개수를 반영한 저장 버튼 및 안내 표시. */
    syncDirty() {
        syncGenerationSummary();
        const count = this.countChangedFields();
        const available = this.#settingsReady && !this.#settingsBusy;
        getInput("save-button").disabled = !available || count === 0;
        getInput("revert-settings").disabled = !available || count === 0;
        getInput("reload-settings").hidden = this.#settingsReady || this.#settingsBusy;
        getInput("dirty-status").textContent = this.#settingsBusy ? "설정 동기화 중..."
            : !this.#settingsReady ? "설정 동기화 필요"
            : count ? `저장되지 않은 변경 사항 ${count}개` : "모든 설정 저장됨";
        const bar = getInput("save-button").closest(".save-actions");
        bar.classList.toggle("dirty", count > 0);
        bar.hidden = this.#hooks.isTestTab() ||
            (this.#settingsReady && !this.#settingsBusy && count === 0 && !getInput("save-status").textContent);
        this.#updateSaveSpace();
    }
    
    /** 하단 저장 영역의 실제 높이에 맞춘 본문 공간 확보. */
    #updateSaveSpace() {
        const bar = getInput("save-button").closest(".save-actions");
        const height = bar.hidden ? 0 : bar.offsetHeight + 16;
        document.documentElement.style.setProperty("--save-space", height + "px");
    }
    
    /** 저장된 입력값 복원 및 변경 상태 초기화. */
    revert() {
        if (!this.#settingsReady || this.#settingsBusy || this.#savedFields === null) return;
        for (const id of SETTING_IDS) {
            getInput(id).value = this.#savedFields[id];
            getInput(id).removeAttribute("aria-invalid");
        }
        syncWeightCard("", getInput(WEIGHT_IDS[0]).value === "true");
        this.#lastEditedDimension = this.#savedDimension;
        this.#hooks.resizePrompt();
        getInput("save-status").textContent = "";
        this.syncDirty();
    }
    
    
    /** 프리셋 전환과 설정 저장의 동시 실행 방지. */
    setBusy(busy) {
        this.#settingsBusy = busy;
        for (const id of ["preset-select", "preset-create", "preset-rename"]) {
            getInput(id).disabled = busy || !this.#presetsReady;
        }
        getInput("preset-delete").disabled = busy || !this.#presetsReady || this.#presetCount <= 1;
        for (const id of SETTING_IDS) getInput(id).disabled = busy || !this.#settingsReady;
        getInput("swap-resolution").disabled = busy || !this.#settingsReady;
        syncWeightCard("");
        this.syncDirty();
        this.#hooks.onBusyChanged();
    }
    
    /** 너비와 높이 입력값 및 해상도 보정 우선 축 반전. */
    #swapResolution() {
        if (this.#settingsBusy || !this.#settingsReady) return;
        const width = getInput("width");
        const height = getInput("height");
        if (width.value === height.value) return;
        const originalWidth = width.value;
        width.value = height.value;
        height.value = originalWidth;
        this.#lastEditedDimension = this.#lastEditedDimension === "width" ? "height" : "width";
        normalizeResolutionFields("", this.#lastEditedDimension, true);
        this.syncDirty();
    }
    
    /** 활성 프리셋 및 전체 목록 조회. */
    async #loadPresets() {
        const response = await fetch("/presets");
        if (!response.ok) throw new Error(`프리셋 조회 실패: HTTP ${response.status}`);
        const data = await response.json();
        if (!Array.isArray(data?.names) || !data.names.every(name => typeof name === "string")
            || !data.names.includes(data.active_preset)) {
            throw new Error("잘못된 프리셋 응답");
        }
        this.#activePreset = data.active_preset;
        const select = getInput("preset-select");
        select.replaceChildren();
        const sortedNames = [...data.names].sort((a, b) => a.localeCompare(b, "ko", {
            sensitivity: "variant", numeric: false
        }));
        for (const name of sortedNames) {
            select.add(new Option(name, name));
        }
        select.value = this.#activePreset;
        this.#presetCount = data.names.length;
        getInput("preset-count").textContent = this.#presetCount + "개";
        this.#presetsReady = true;
        this.setBusy(this.#settingsBusy);
    }
    
    /** 프리셋 생성, 전환, 이름 변경 및 삭제. */
    async managePreset(action) {
        if (this.#settingsBusy || !this.#presetsReady) return;
        const select = getInput("preset-select");
        const target = select.value;
        if (action === "activate" && target === this.#activePreset) return;
        this.setBusy(true);
        const status = getInput("preset-status");
        let committed = false;
        try {
            // 편집 내용 유실에 대한 안내와 작업 확인의 통합.
            const dirty = this.countChangedFields() > 0;
            const warning = dirty ? "\n저장되지 않은 변경 사항은 버려집니다." : "";
            let name = null;
            let confirmed = true;
            if (action === "create" || action === "rename") {
                name = await askAction(action === "create" ? "새 프리셋" : "프리셋 이름 변경",
                    "프리셋 이름을 입력하세요." + warning,
                    {name: action === "rename" ? this.#activePreset : "", confirm: action === "create" ? "생성" : "변경"});
                confirmed = name !== null;
            } else if (action === "delete") {
                confirmed = await askAction("프리셋 삭제", "'" + this.#activePreset + "' 프리셋을 삭제하시겠습니까?" + warning,
                    {danger:true, confirm:"삭제"});
            } else if (dirty) {
                confirmed = await askAction("프리셋 변경", "저장되지 않은 변경 사항을 버리고 전환할까요?", {confirm:"전환"});
            }
            if (!confirmed) {
                select.value = this.#activePreset;
                return;
            }
            if (action === "activate") {
                await presetRequest(`/presets/activate?name=${encodeURIComponent(target)}`, "POST");
            } else if (action === "create") {
                const result = await presetRequest("/presets", "POST", {name});
                committed = true;
                await presetRequest(`/presets/activate?name=${encodeURIComponent(result.name)}`, "POST");
            } else if (action === "rename") {
                await presetRequest(`/presets?name=${encodeURIComponent(this.#activePreset)}`, "PUT", {name});
            } else if (action === "delete") {
                await presetRequest(`/presets?name=${encodeURIComponent(this.#activePreset)}`, "DELETE");
            }
            committed = true;
            const refreshed = await this.refresh();
            this.#hooks.showStatus(status, refreshed ? `활성 프리셋: ${this.#activePreset}` : "프리셋 작업 완료 · 설정 동기화 실패");
        } catch (error) {
            const refreshed = await this.refresh();
            const prefix = committed ? "프리셋 일부 작업 완료" : "프리셋 작업 확인 실패";
            this.#hooks.showStatus(status, `${prefix}: ${error.message}${refreshed ? "" : " · 설정 동기화 실패"}`, 7000);
        } finally {
            this.setBusy(false);
        }
    }
    
    // 03. 활성 프리셋 설정.
    /** 서버 설정의 입력 요소 반영. */
    async #loadConfig() {
        const statusElement = getInput("save-status");
        let loaded = false;
        this.#settingsReady = false;
    
        try {
            const response = await fetch("/config");
            if (!response.ok) {
                throw new Error(`설정 조회 실패: HTTP ${response.status}`);
            }
            const config = await response.json();
            const fields = [
                [config?.generation, ["model", "sampler", "noise_schedule"], "string"],
                [config?.generation, ["width", "height", "steps", "prompt_guidance", "prompt_guidance_rescale"], "number"],
                [config?.prompt, ["base_prompt", "negative_prompt"], "string"],
                [config?.cache, ["max_cache_size", "webp_quality", "test_webp_quality"], "number"]
            ];
            const valid = fields.every(([group, keys, type]) =>
                keys.every(key => typeof group?.[key] === type
                    && (type !== "number" || Number.isFinite(group[key])))
            );
            if (!valid) throw new Error("잘못된 설정 응답");
    
            // 기존 프리셋의 사용자 정의 선택값 보존.
            for (const id of ["model", "sampler", "noise_schedule"]) {
                const select = getInput(id);
                const value = config.generation[id];
                if (!Array.from(select.options).some(option => option.value === value)) {
                    select.add(new Option(value, value));
                }
            }
    
            // 이미지 생성 옵션 반영.
            getInput("model").value = config.generation.model;
            getInput("width").value = config.generation.width;
            getInput("height").value = config.generation.height;
            getInput("steps").value = config.generation.steps;
            getInput("prompt_guidance").value = config.generation.prompt_guidance;
            getInput("sampler").value = config.generation.sampler;
            getInput("prompt_guidance_rescale").value = config.generation.prompt_guidance_rescale;
            getInput("noise_schedule").value = config.generation.noise_schedule;
    
            // 프롬프트 및 캐시 옵션 반영.
            getInput("base_prompt").value = config.prompt.base_prompt;
            getInput("negative_prompt").value = config.prompt.negative_prompt;
            loadWeightFields("", config.prompt);
            this.#hooks.resizePrompt();
            getInput("max_cache_size").value = config.cache.max_cache_size / (1024 * 1024);
            getInput("webp_quality").value = config.cache.webp_quality;
            this.#savedTestQuality = config.cache.test_webp_quality;
            for (const id of SETTING_IDS) getInput(id).removeAttribute("aria-invalid");
            this.#savedFields = Object.fromEntries(SETTING_IDS.map(id => [id, getInput(id).value]));
            this.#savedCacheLimit = config.cache.max_cache_size;
            this.#savedDimension = this.#lastEditedDimension;
            this.#hooks.onConfigLoaded();
            loaded = true;
            setStatus(statusElement, "");
        } catch (error) {
            setStatus(statusElement, "설정 정보를 불러오지 못했습니다.", "error");
            console.error("[Naify] 설정 조회 실패:", error);
        } finally {
            this.#settingsReady = loaded && this.#presetsReady;
            this.setBusy(this.#settingsBusy);
        }
    
        return loaded;
    }
    
    /** 프리셋과 활성 설정의 순차 동기화 및 실패 시 저장 제한. */
    async refresh() {
        let refreshed = false;
        this.#presetsReady = false;
        this.#settingsReady = false;
        this.setBusy(this.#settingsBusy);
    
        try {
            await this.#loadPresets();
            refreshed = await this.#loadConfig();
            if (refreshed) getInput("preset-status").textContent = "";
        } catch (error) {
            console.error("[Naify] 프리셋 조회 실패:", error);
            getInput("preset-status").textContent = "프리셋 정보를 불러오지 못했습니다.";
        } finally {
            this.setBusy(this.#settingsBusy);
        }
    
        return refreshed;
    }
    
    /** 현재 입력값을 NaifyConfig 요청 구조로 변환. */
    #collect() {
        const config = {
            generation: {
                model: getInput("model").value,
                width: Number(getInput("width").value),
                height: Number(getInput("height").value),
                steps: Number(getInput("steps").value),
                prompt_guidance: Number(getInput("prompt_guidance").value),
                sampler: getInput("sampler").value,
                prompt_guidance_rescale: Number(getInput("prompt_guidance_rescale").value),
                noise_schedule: getInput("noise_schedule").value
            },
            prompt: {
                base_prompt: getInput("base_prompt").value,
                negative_prompt: getInput("negative_prompt").value,
                ...collectWeights("")
            },
            cache: {
                max_cache_size: Math.round(Number(getInput("max_cache_size").value) * 1024 * 1024),
                webp_quality: Number(getInput("webp_quality").value),
                test_webp_quality: this.#savedTestQuality
            }
        };
    
        return config;
    }
    
    /** 필수 수치 입력 및 서버 보정 대상 이외의 범위 검증. */
    #validate() {
        let invalid = null;
        for (const id of SETTING_IDS) {
            const input = getInput(id);
            if (input.type !== "number") continue;
            const value = input.valueAsNumber;
            const integer = ["width", "height", "steps", "webp_quality"].includes(id);
            const valid = input.value.trim() !== "" && Number.isFinite(value) &&
                (!integer || Number.isSafeInteger(value)) &&
                (id !== "max_cache_size" || (value > 0 && Number.isSafeInteger(Math.round(value * 1024 * 1024)))) &&
                (id !== "webp_quality" || (value >= 1 && value <= 100)) &&
                (!WEIGHT_NUMBER_IDS.includes(id) || input.validity.valid);
            input.setAttribute("aria-invalid", String(!valid));
            if (!valid && invalid === null) invalid = input;
        }
    
        return invalid;
    }
    
    /** 현재 설정 저장 및 서버 보정값 반영. */
    async save() {
        if (this.#settingsBusy || !this.#settingsReady || this.countChangedFields() === 0) return;
        normalizeResolutionFields("", this.#lastEditedDimension, true);
        const invalid = this.#validate();
        if (invalid) {
            const tab = ["max_cache_size", "webp_quality"].includes(invalid.id) ? "cache" : "settings";
            this.#hooks.revealInvalid(tab);
            if (WEIGHT_NUMBER_IDS.includes(invalid.id)) syncWeightCard("", true);
            invalid.focus();
            this.#hooks.showStatus(getInput("save-status"), "잘못된 숫자 입력값을 확인하세요.", 7000);
            return;
        }
        this.setBusy(true);
        const statusElement = getInput("save-status");
    
        try {
            const config = this.#collect();
            const response = await fetch("/config", {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    "X-Naify-Resolution-Priority": this.#lastEditedDimension
                },
                body: JSON.stringify(config)
            });
    
            if (!response.ok) {
                const message = await getResponseError(response);
                this.#hooks.showStatus(statusElement, `설정 저장 실패: ${message}`, 7000);
                return;
            }
    
            const refreshed = await this.#loadConfig();
            this.#hooks.showStatus(statusElement, refreshed
                ? "설정 저장 완료!" : "설정 저장 완료 · 화면 갱신 실패");
            await this.#hooks.refreshCache();
        } catch (error) {
            // 응답 유실 시 저장 여부의 임의 판단 및 자동 재요청 방지.
            this.#settingsReady = false;
            await this.refresh();
            this.#hooks.showStatus(statusElement, "설정 저장 결과를 확인하지 못했습니다.", 7000);
            console.error("[Naify] 설정 저장 실패:", error);
        } finally {
            this.setBusy(false);
        }
    }
}
