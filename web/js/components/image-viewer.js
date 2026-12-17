import { createButton } from "./controls.js";

/** 상세 이미지의 순환 탐색, 지연 로딩 및 터치 제스처 소유자. */
export class ImageViewer {
    #dialog;
    #stage;
    #image;
    #position;
    #status;
    #buttons;
    #hooks;
    #pendingId = null;
    #navigationVersion = 0;
    #displayVersion = 0;
    #url = null;
    #gesture = null;
    #suppressClick = false;
    #animation = null;
    #motion = matchMedia("(prefers-reduced-motion: reduce)");

    constructor(dialog, position, hooks) {
        this.#dialog = dialog;
        this.#stage = dialog.querySelector("[data-image-viewer]");
        this.#image = this.#stage.querySelector("img");
        this.#position = position;
        this.#hooks = hooks;
        this.#stage.classList.add("image-viewer");
        this.#image.draggable = false;
        this.#status = document.createElement("span");
        this.#status.className = "image-viewer-status";
        this.#status.setAttribute("role", "status");
        this.#status.hidden = true;
        this.#buttons = [-1, 1].map(offset => {
            const button = createButton({variant: "secondary", className: "image-viewer-zone",
                icon: offset < 0 ? "left" : "right", label: offset < 0 ? "이전 이미지" : "다음 이미지"});
            button.dataset.direction = offset < 0 ? "previous" : "next";
            button.addEventListener("click", () => this.navigate(offset));
            this.#stage.append(button);
            return button;
        });
        this.#stage.append(this.#status);
        this.#stage.addEventListener("pointerdown", event => this.#startGesture(event));
        this.#stage.addEventListener("pointermove", event => this.#moveGesture(event));
        this.#stage.addEventListener("pointerup", event => this.#endGesture(event));
        this.#stage.addEventListener("pointercancel", () => this.#cancelGesture());
        this.#stage.addEventListener("lostpointercapture", () => {
            if (this.#gesture) this.#cancelGesture();
        });
        this.#stage.addEventListener("click", event => {
            if (!this.#suppressClick || event.detail === 0) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            this.#suppressClick = false;
        }, true);
        dialog.addEventListener("keydown", event => {
            if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
                event.target.closest("input, textarea, select, [contenteditable]")) return;
            const offset = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
            if (offset && !this.#buttons[0].disabled) {
                event.preventDefault();
                this.navigate(offset);
            }
        });
        dialog.addEventListener("close", () => this.clear());
        this.sync();
    }

    /** 현재 표시 목록과 실제 선택 위치 동기화. */
    sync() {
        const images = this.#hooks.images();
        const index = images.findIndex(image => image.id === this.#hooks.selectedId());
        if (this.#pendingId !== null && !images.some(image => image.id === this.#pendingId)) {
            this.#navigationVersion += 1;
            this.#pendingId = null;
        }
        this.#position.textContent = index < 0 ? "—" : `${index + 1} / ${images.length}`;
        const disabled = index < 0 || images.length < 2;
        for (const button of this.#buttons) button.disabled = disabled;
    }

    /** 최신 탐색 대상만 사전 로드 후 선택 및 상세 정보 일괄 전환. */
    async navigate(offset) {
        if (!this.#dialog.open || this.#buttons[0].disabled) return;
        const images = this.#hooks.images();
        const index = images.findIndex(image => image.id === (this.#pendingId ?? this.#hooks.selectedId()));
        if (index < 0 || images.length < 2) return;
        const target = images[(index + offset + images.length) % images.length];
        const version = ++this.#navigationVersion;
        this.#pendingId = target.id;
        // 빠른 연속 탐색의 마지막 요청만 실제 선택 반영.
        if (target.id !== this.#hooks.selectedId()) {
            const loader = new Image();
            loader.src = this.#hooks.url(target);
            try { await loader.decode(); } catch (error) { /* 오류 이미지도 선택하여 명시적 실패 표시. */ }
        }
        if (version !== this.#navigationVersion || !this.#dialog.open) return;
        this.#pendingId = null;
        const current = this.#hooks.images().find(image => image.id === target.id);
        if (current && current.id !== this.#hooks.selectedId()) this.#hooks.select(current, offset);
    }

    /** 개별 삭제 완료 후 다음 이미지 우선, 마지막에서는 이전 이미지 선택. */
    afterDeletion(id, previousImages) {
        if (!this.#dialog.open || this.#hooks.selectedId() !== id) {
            this.sync();
            return;
        }
        const images = this.#hooks.images();
        const index = previousImages.findIndex(image => image.id === id);
        const remaining = new Map(images.map(image => [image.id, image]));
        const pending = remaining.get(this.#pendingId);
        const next = index < 0 ? null : previousImages.slice(index + 1).find(image => remaining.has(image.id));
        const previous = index < 0 ? null : previousImages.slice(0, index).reverse().find(image => remaining.has(image.id));
        const target = pending ?? remaining.get(next?.id) ?? remaining.get(previous?.id) ?? images[Math.min(Math.max(0, index), images.length - 1)];
        if (!target) {
            this.#dialog.close();
            return;
        }
        const direction = target.id === previous?.id ? -1 : 1;
        this.#navigationVersion += 1;
        this.#pendingId = null;
        this.#hooks.select(target, direction);
    }

    /** 이미지 선택 변경 및 로딩 완료 시 짧은 방향 전환. */
    setImage(url, direction = 0) {
        if (url === this.#url && !this.#stage.hasAttribute("data-error")) return;
        if (direction || this.#pendingId === null) {
            this.#navigationVersion += 1;
            this.#pendingId = null;
        }
        this.#url = url;
        const version = ++this.#displayVersion;
        this.#animation?.cancel();
        this.#animation = null;
        this.#stage.removeAttribute("data-error");
        this.#stage.setAttribute("data-loading", "");
        this.#status.textContent = "이미지 로딩 중...";
        this.#status.hidden = false;
        this.#image.src = url;
        this.#image.decode().then(() => {
            if (version !== this.#displayVersion) return;
            this.#stage.removeAttribute("data-loading");
            this.#status.hidden = true;
            if (direction && !this.#motion.matches) {
                this.#animation = this.#image.animate([
                    {transform: `translateX(${direction * 16}px)`, opacity: .65},
                    {transform: "translateX(0)", opacity: 1}
                ], {duration: 150, easing: getComputedStyle(this.#stage).getPropertyValue("--motion-ease").trim()});
            }
        }).catch(() => {
            if (version !== this.#displayVersion) return;
            this.#stage.removeAttribute("data-loading");
            this.#stage.setAttribute("data-error", "");
            this.#status.textContent = "이미지를 불러오지 못했습니다.";
        });
    }

    clear() {
        this.#navigationVersion += 1;
        this.#displayVersion += 1;
        this.#pendingId = null;
        this.#url = null;
        this.#animation?.cancel();
        this.#animation = null;
        this.#cancelGesture();
        this.#suppressClick = false;
        this.#image.removeAttribute("src");
        this.#stage.removeAttribute("data-loading");
        this.#stage.removeAttribute("data-error");
        this.#status.hidden = true;
    }

    #startGesture(event) {
        if (event.pointerType === "mouse") {
            this.#suppressClick = false;
            return;
        }
        if (!event.isPrimary || this.#gesture) {
            this.#cancelGesture();
            return;
        }
        this.#suppressClick = false;
        if (this.#buttons[0].disabled) return;
        this.#animation?.cancel();
        this.#gesture = {id: event.pointerId, x: event.clientX, y: event.clientY, axis: null};
    }

    #moveGesture(event) {
        const gesture = this.#gesture;
        if (!gesture || gesture.id !== event.pointerId) return;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        if (gesture.axis === null && Math.max(Math.abs(dx), Math.abs(dy)) >= 10) {
            gesture.axis = Math.abs(dx) > Math.abs(dy) * 1.25 ? "x" : "y";
        }
        if (gesture.axis !== null) this.#suppressClick = true;
        if (gesture.axis === "x" && !this.#motion.matches) {
            this.#stage.setAttribute("data-dragging", "");
            this.#image.style.setProperty("--viewer-drag", Math.max(-24, Math.min(24, dx * .25)) + "px");
        }
    }

    #endGesture(event) {
        const gesture = this.#gesture;
        if (!gesture || gesture.id !== event.pointerId) return;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        const threshold = Math.max(36, Math.min(80, this.#stage.clientWidth * .15));
        const swipe = gesture.axis !== "y" && Math.abs(dx) >= threshold && Math.abs(dx) > Math.abs(dy) * 1.25;
        if (swipe || gesture.axis !== null) this.#suppressClick = true;
        this.#gesture = null;
        this.#stage.removeAttribute("data-dragging");
        this.#image.style.removeProperty("--viewer-drag");
        if (swipe) this.navigate(dx < 0 ? 1 : -1);
    }

    #cancelGesture() {
        if (this.#gesture) this.#suppressClick = true;
        this.#gesture = null;
        this.#stage.removeAttribute("data-dragging");
        this.#image.style.removeProperty("--viewer-drag");
    }
}
