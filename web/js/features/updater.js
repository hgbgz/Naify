import { getInput } from "../core/utils.js";

import { getResponseError } from "../core/api.js";
import { setStatus } from "../components/feedback.js";

/** 업데이트 상태와 폴링 타이머의 소유자. */
export class Updater {
    #updateBusy = false;
    #updateAvailable = false;
    #updateRestarting = false;
    #updateProgressTimer = null;
    #updateProgressToken = 0;
    #hooks;

    constructor(hooks) {
        this.#hooks = hooks;
    }

    get restarting() {
        return this.#updateRestarting;
    }

    /** 시작 시 최신 빌드 자동 확인 및 수동 재확인 지원. */
    async check() {
        if (this.#updateBusy || this.#updateRestarting) return;
        const panel = getInput("update-panel");
        const status = getInput("update-status");
        const check = getInput("update-check");
        const install = getInput("update-install");
        this.#updateBusy = true;
        this.#updateAvailable = false;
        install.hidden = true;
        check.disabled = true;
        setStatus(status, "업데이트 확인 중...");
        try {
            const response = await fetch("/update", {cache:"no-store"});
            if (!response.ok) throw new Error(await getResponseError(response));
            const data = await response.json();
            if (data.supported !== true) {
                panel.hidden = true;
                return;
            }
            panel.hidden = false;
            getInput("update-version").textContent = data.current;
            this.#updateAvailable = data.available === true;
            install.hidden = !this.#updateAvailable;
            setStatus(status, this.#updateAvailable
                ? "새 빌드 " + data.latest + " · " + (data.size / 1024 / 1024).toFixed(1) + " MB"
                : "최신 빌드 사용 중", this.#updateAvailable ? "success" : "neutral");
        } catch (error) {
            panel.hidden = false;
            setStatus(status, "업데이트 확인 실패 · 다시 확인 가능", "warning");
        } finally {
            this.#updateBusy = false;
            check.disabled = false;
            install.disabled = !this.#updateAvailable;
        }
    }
    
    /** 실제 서버 다운로드 바이트에 따른 진행률 표시. */
    async #pollProgress(token) {
        if (token !== this.#updateProgressToken) return;
        const progress = getInput("update-progress");
        const status = getInput("update-status");
        try {
            const response = await fetch("/update/progress", {cache:"no-store"});
            if (!response.ok) throw new Error("Progress unavailable");
            const data = await response.json();
            if (token !== this.#updateProgressToken) return;
            if (data.stage === "downloading" && Number.isFinite(data.received) && data.total > 0) {
                const percent = Math.max(0, Math.min(100, data.received / data.total * 100));
                progress.value = percent;
                setStatus(status, "다운로드 중 · " + percent.toFixed(1) + "%");
            } else if (data.stage === "verifying" || data.stage === "starting_helper") {
                progress.value = 100;
                setStatus(status, data.stage === "verifying" ? "무결성 검증 중..." : "교체 프로세스 시작 확인 중...");
            }
        } catch (error) {
            // 진행률 조회 실패와 설치 요청 결과의 분리.
        } finally {
            if (token === this.#updateProgressToken) this.#updateProgressTimer = setTimeout(() => this.#pollProgress(token), 500);
        }
    }
    
    /** 검증 다운로드 후 기존 안전 종료 및 재실행 요청. */
    async install() {
        if (this.#updateBusy || !this.#updateAvailable || this.#updateRestarting) return;
        if (!this.#hooks.canInstall()) {
            setStatus(getInput("update-status"), "설정 저장 또는 되돌리기 후 업데이트 가능", "warning");
            return;
        }
        this.#updateBusy = true;
        const install = getInput("update-install");
        const check = getInput("update-check");
        const status = getInput("update-status");
        install.disabled = true;
        check.disabled = true;
        this.#hooks.setSettingsBusy(true);
        setStatus(status, "다운로드 및 무결성 검증 중...");
        const progress = getInput("update-progress");
        progress.hidden = false;
        progress.removeAttribute("value");
        const token = ++this.#updateProgressToken;
        this.#pollProgress(token);
        try {
            const response = await fetch("/update/install", {
                method:"POST", headers:{"X-Naify-Action":"install-update"}
            });
            if (!response.ok) throw new Error(await getResponseError(response));
            this.#updateRestarting = true;
            this.#hooks.onRestart();
            progress.value = 100;
            setStatus(getInput("log-connection-status"), "● 재시작 중...", "warning");
            getInput("connection-help").hidden = true;
            setStatus(status, "대기열 완료 후 자동 재실행 · Naify가 다시 열리면 이 탭을 닫아주세요.", "success");
        } catch (error) {
            setStatus(status, "업데이트 실패: " + error.message, "error");
            progress.hidden = true;
        } finally {
            this.#updateProgressToken += 1;
            clearTimeout(this.#updateProgressTimer);
            this.#updateBusy = false;
            if (!this.#updateRestarting) {
                install.disabled = false;
                check.disabled = false;
                this.#hooks.setSettingsBusy(false);
            }
        }
    }
}
