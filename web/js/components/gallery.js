/** 관찰 범위에 진입한 이미지의 요청 및 표시 상태 반영. */
export function loadThumbnail(preview, url) {
    preview.decoding = "async";
    preview.addEventListener("load", () => preview.classList.add("is-loaded"), {once: true});
    preview.addEventListener("error", () => preview.classList.add("is-failed"), {once: true});
    preview.src = url;
}


/** 전체 슬롯, 버전 및 관찰 생명주기의 단일 소유자. */
export class Gallery {
    #element;
    #observer;
    #options;
    #images = new Map();

    constructor(element, options) {
        this.#element = element;
        this.#options = options;
        this.#observer = new IntersectionObserver(entries => this.#hydrate(entries), {
            root: options.root, rootMargin: "160px 0px"
        });
    }

    setImages(images, { leading = null, emptyText = "" } = {}) {
        const gallery = this.#element;
        const { idKey, idAttribute, getUrl } = this.#options;
        this.#images = new Map(images.map(image => [image.id, image]));
        const existing = new Map(Array.from(gallery.querySelectorAll("figure[" + idAttribute + "]"),
            item => [item.dataset[idKey], item]));
        const empty = gallery.querySelector(":scope > p");
        if (images.length > 0) empty?.remove();
        for (const [position, image] of images.entries()) {
            const previous = existing.get(image.id);
            const url = getUrl(image);
            let item = previous;
            if (!previous || previous.dataset.imageUrl !== url) {
                if (previous) {
                    this.#observer.unobserve(previous);
                    previous.remove();
                }
                item = document.createElement("figure");
                item.className = "cache-placeholder";
                item.dataset[idKey] = image.id;
                item.dataset.imageUrl = url;
                item.setAttribute("aria-label", "이미지 로딩 대기");
            }
            existing.delete(image.id);
            const target = gallery.children[position + (leading ? 1 : 0)] ?? null;
            if (item !== target) gallery.insertBefore(item, target);
            if (item.classList.contains("cache-placeholder")) this.#observer.observe(item);
            item.hidden = leading?.dataset.liveId === image.id;
        }
        for (const item of existing.values()) {
            this.#observer.unobserve(item);
            item.remove();
        }
        if (images.length === 0) {
            const message = empty ?? document.createElement("p");
            message.textContent = emptyText;
            message.hidden = leading !== null;
            if (!empty) gallery.appendChild(message);
        }
    }

    #hydrate(entries) {
        if (!this.#options.isActive()) return;
        let changed = false;
        for (const entry of entries) {
            const slot = entry.target;
            if (!entry.isIntersecting || slot.parentElement !== this.#element ||
                !slot.classList.contains("cache-placeholder")) continue;
            this.#observer.unobserve(slot);
            const id = slot.dataset[this.#options.idKey];
            const image = this.#options.getImage?.(id) ?? this.#images.get(id);
            if (!image) continue;
            const card = this.#options.createThumbnail(image);
            slot.className = card.className;
            slot.removeAttribute("aria-label");
            slot.replaceChildren(...card.childNodes);
            this.#options.onHydrate?.(slot);
            changed = true;
        }
        if (changed) this.#options.onBatch?.();
    }

    clear() {
        this.#observer.disconnect();
        this.#images.clear();
        this.#element.replaceChildren();
    }
}
