import { getInput } from "../core/utils.js";
import { getResponseError } from "../core/api.js";
import { askAction } from "../components/dialog.js";
import { setStatus } from "../components/feedback.js";
import { normalizeResolutionFields, initializeResolutionControls, syncGenerationSummary, GENERATION_IDS, validGeneration, setFieldValue, collectGeneration, applyGenerationPatch } from "../components/fields.js";
import { createButton, WEIGHT_IDS, WEIGHT_NUMBER_IDS, syncWeightCard, loadWeightFields, collectWeights } from "../components/controls.js";

const SETTING_IDS = [
    ...GENERATION_IDS, "base_prompt",
    "negative_prompt", "max_cache_size", "webp_quality", ...WEIGHT_IDS
];

/** 프리셋 관리 요청 및 JSON 결과 반환. */
export async function presetRequest(url, method, body = null, etag = null) {
    const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", "X-Naify-Action": "manage-preset", ...(etag ? {"If-Match": etag} : {}) },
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
    #etag = null;
    #reloadNeeded = false;
    #savedCacheLimit = null;
    #savedTestQuality = 90;
    #savedDimension = "height";
    #activePreset = null;
    #presetNames = [];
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
            setFieldValue("", id, data.generation[id] ?? data.prompt_settings[id]);
        }
        loadWeightFields("", data.prompt_settings);
        this.#lastEditedDimension = dimension;
        this.#hooks.resizePrompt();
        this.syncDirty();
    }

    /** NovelAI 이미지의 공통 프롬프트 및 생성 옵션을 미저장 편집값에 반영. */
    applyNovelAI(data) {
        if (!this.ready || this.busy) return;
        this.#lastEditedDimension = applyGenerationPatch("", data.generation, this.#lastEditedDimension);
        for (const id of ["base_prompt", "negative_prompt"]) {
            if (Object.hasOwn(data.prompt, id)) setFieldValue("", id, data.prompt[id]);
        }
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
            if (this.countChangedFields() && !await askAction("설정 다시 불러오기",
                "편집 중인 변경 사항을 버리고 서버 설정을 불러올까요?", {confirm: "불러오기"})) return;
            this.setBusy(true);
            try { await this.refresh(); } finally { this.setBusy(false); }
        });
        getInput("save-button").addEventListener("click", () => this.save());
        const dialog = getInput("preset-dialog");
        getInput("preset-select").addEventListener("click", () => {
            this.#renderPresets();
            dialog.showModal();
            getInput("preset-list").querySelector('[aria-current="true"]')?.focus();
        });
        getInput("preset-close").addEventListener("click", () => dialog.close());
        getInput("preset-create").addEventListener("click", () => this.managePreset("create"));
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
        getInput("reload-settings").hidden = (this.#settingsReady && !this.#reloadNeeded) || this.#settingsBusy;
        getInput("reload-settings").textContent = this.#reloadNeeded ? "다시 불러오기" : "다시 연결";
        getInput("dirty-status").textContent = this.#settingsBusy ? "설정 동기화 중..."
            : !this.#settingsReady ? "설정 동기화 필요"
            : count ? `저장되지 않은 변경 사항 ${count}개` : "모든 설정 저장됨";
        const bar = getInput("save-button").closest(".save-actions");
        bar.classList.toggle("dirty", count > 0);
        bar.hidden = this.#hooks.isTestTab() ||
            (!this.#reloadNeeded && this.#settingsReady && !this.#settingsBusy && count === 0 && !getInput("save-status").textContent);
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
        for (const id of ["preset-select", "preset-create"]) {
            getInput(id).disabled = busy || !this.#presetsReady;
        }
        getInput("preset-list").inert = busy || !this.#presetsReady;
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
        this.#presetNames = data.names;
        this.#syncPresetLabel();
        this.#presetsReady = true;
        this.setBusy(this.#settingsBusy);
    }

    #syncPresetLabel() {
        getInput("preset-current").textContent = this.#activePreset;
        getInput("preset-select").title = this.#activePreset;
        getInput("preset-count").textContent = this.#presetNames.length + "개";
        this.#presetNames.sort((a, b) => a.localeCompare(b, "ko"));
    }

    #renderPresets(editing = null) {
        const list = getInput("preset-list");
        getInput("preset-error").textContent = "";
        list.replaceChildren();
        for (const name of this.#presetNames) {
            const row = document.createElement("div");
            row.className = "preset-row";
            list.append(row);
            const action = (icon, title, handler, variant = "secondary") => {
                const button = createButton({icon, title, label: name + " " + title, variant, className: "icon-button"});
                button.addEventListener("click", handler);
                row.append(button);
                return button;
            };
            if (name === editing) {
                const input = document.createElement("input");
                input.type = "text";
                input.value = name;
                input.maxLength = 60;
                input.setAttribute("aria-label", "프리셋 이름");
                row.append(input);
                const save = () => {
                    const next = input.value.trim();
                    if (!next || /[\/]/.test(next) || [".", ".."].includes(next)) {
                        getInput("preset-error").textContent = "올바른 프리셋 이름을 입력하세요.";
                        input.focus();
                    } else if (next === name) this.#renderPresets();
                    else if (this.#presetNames.includes(next)) {
                        getInput("preset-error").textContent = "이미 사용 중인 이름입니다.";
                    } else this.managePreset("rename", name, next);
                };
                const cancel = () => this.#renderPresets();
                action("check", "저장", save, "primary");
                action("close", "취소", cancel);
                input.addEventListener("keydown", event => {
                    if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
                    event.preventDefault();
                    if (event.key === "Enter") save();
                    else cancel();
                });
                input.focus();
                input.select();
                continue;
            }
            const active = name === this.#activePreset;
            const choice = createButton({variant: "secondary", className: "preset-choice", title: name, icon: active ? "check" : null});
            const label = document.createElement("span");
            label.textContent = name;
            choice.append(label);
            choice.setAttribute("aria-current", String(active));
            choice.addEventListener("click", () => this.managePreset("activate", name));
            row.append(choice);
            action("rename", "이름 변경", () => this.#renderPresets(name));
            action("delete", "삭제", () => this.managePreset("delete", name), "danger").disabled = this.#presetNames.length <= 1;
        }
    }

    /** 이름 변경과 비활성 항목 삭제는 편집 중인 설정을 유지한다. */
    async managePreset(action, target = null, name = null) {
        if (this.#settingsBusy || !this.#presetsReady) return;
        const dialog = getInput("preset-dialog");
        const active = target === this.#activePreset;
        if (action === "activate" && active) return dialog.close();
        this.setBusy(true);
        const status = getInput("preset-status");
        let committed = false;
        try {
            const dirty = this.countChangedFields() > 0;
            const warning = dirty ? "\n저장되지 않은 변경 사항은 버려집니다." : "";
            const url = "/presets?name=" + encodeURIComponent(target);
            if (action === "rename") {
                const result = await presetRequest(url, "PUT", {name}, this.#etag);
                if (active) {
                    this.#activePreset = result.name;
                    this.#etag = result.etag;
                }
                this.#presetNames = this.#presetNames.map(item => item === target ? result.name : item);
            } else if (action === "delete") {
                if (!await askAction("프리셋 삭제", "'" + target + "' 프리셋을 삭제하시겠습니까?" + (active ? warning : ""),
                    {danger: true, confirm: "삭제"})) return;
                await presetRequest(url, "DELETE", null, this.#etag);
                this.#presetNames = this.#presetNames.filter(item => item !== target);
            } else if (action === "create") {
                name = await askAction("새 프리셋", "현재 저장된 설정을 복사합니다." + warning, {name: "", confirm: "생성"});
                if (name === null) return;
                const result = await presetRequest("/presets", "POST", {name});
                committed = true;
                await presetRequest(`/presets/activate?name=${encodeURIComponent(result.name)}`, "POST");
            } else if (action === "activate") {
                if (dirty && !await askAction("프리셋 변경", "저장되지 않은 변경 사항을 버리고 전환할까요?", {confirm:"전환"})) return;
                await presetRequest(`/presets/activate?name=${encodeURIComponent(target)}`, "POST");
            }
            if (action === "rename" || (action === "delete" && !active)) {
                this.#syncPresetLabel();
                this.#renderPresets();
                status.textContent = "";
                return;
            }
            committed = true;
            const refreshed = await this.refresh();
            if (action === "delete" && refreshed) this.#renderPresets();
            else dialog.close();
            this.#hooks.showStatus(status, refreshed ? `활성 프리셋: ${this.#activePreset}` : "프리셋 작업 완료 · 설정 동기화 실패", refreshed ? "success" : "warning");
        } catch (error) {
            if (dialog.open) getInput("preset-error").textContent = error.message;
            this.#reloadNeeded = true;
            const prefix = committed ? "프리셋 일부 작업 완료" : "프리셋 작업 확인 실패";
            this.#hooks.showStatus(status, `${prefix}: ${error.message} · 편집 내용 유지`, committed ? "warning" : "error", 7000);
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
            const etag = response.headers.get("ETag");
            if (!etag || decodeURIComponent(response.headers.get("X-Naify-Preset") ?? "") !== this.#activePreset) {
                throw new Error("활성 프리셋 변경 감지");
            }
            const config = await response.json();
            const fields = [
                [config?.prompt, ["base_prompt", "negative_prompt"], "string"],
                [config?.cache, ["max_cache_size", "webp_quality", "test_webp_quality"], "number"]
            ];
            const valid = validGeneration(config?.generation) && fields.every(([group, keys, type]) =>
                keys.every(key => typeof group?.[key] === type
                    && (type !== "number" || Number.isFinite(group[key])))
            );
            if (!valid) throw new Error("잘못된 설정 응답");
    
            // 이미지 생성 옵션 및 사용자 정의 선택값 보존.
            for (const id of GENERATION_IDS) setFieldValue("", id, config.generation[id]);

            // 프롬프트 및 캐시 옵션 반영.
            getInput("base_prompt").value = config.prompt.base_prompt;
            getInput("negative_prompt").value = config.prompt.negative_prompt;
            loadWeightFields("", config.prompt);
            this.#hooks.resizePrompt();
            getInput("max_cache_size").value = config.cache.max_cache_size / (1024 * 1024);
            getInput("webp_quality").value = config.cache.webp_quality;
            this.#savedTestQuality = config.cache.test_webp_quality;
            for (const id of SETTING_IDS) getInput(id).removeAttribute("aria-invalid");
            this.#etag = etag;
            this.#reloadNeeded = false;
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
            generation: collectGeneration().generation,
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
        let {invalid} = collectGeneration();
        for (const id of SETTING_IDS.filter(id => !GENERATION_IDS.includes(id))) {
            const input = getInput(id);
            if (input.type !== "number") continue;
            const value = input.valueAsNumber;
            const integer = id === "webp_quality";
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
            this.#hooks.showStatus(getInput("save-status"), "잘못된 숫자 입력값을 확인하세요.", "error", 7000);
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
                    "If-Match": this.#etag,
                    "X-Naify-Resolution-Priority": this.#lastEditedDimension
                },
                body: JSON.stringify(config)
            });
    
            if (!response.ok) {
                if (response.status === 409) this.#reloadNeeded = true;
                const message = await getResponseError(response);
                this.#hooks.showStatus(statusElement, `설정 저장 실패: ${message}`, "error", 7000);
                return;
            }
    
            const refreshed = await this.#loadConfig();
            this.#hooks.showStatus(statusElement, refreshed
                ? "설정 저장 완료!" : "설정 저장 완료 · 화면 갱신 실패", refreshed ? "success" : "warning");
            await this.#hooks.refreshCache();
        } catch (error) {
            // 응답 유실 시 저장 여부의 임의 판단 및 자동 재요청 방지.
            this.#reloadNeeded = true;
            this.#hooks.showStatus(statusElement, "저장 결과 미확인 · 편집 내용 유지. 다시 불러오기로 확인하세요.", "warning", 7000);
            console.error("[Naify] 설정 저장 실패:", error);
        } finally {
            this.setBusy(false);
        }
    }
}
