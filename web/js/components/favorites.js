import { getInput } from "../core/utils.js";
import { getResponseError } from "../core/api.js";
import { createCacheActionIcon } from "./icons.js";

export function updateFavoriteFilter(prefix, images, only) {
    const all = getInput(prefix + "-filter-all");
    const favorite = getInput(prefix + "-filter-favorite");
    all.textContent = "전체 " + images.length;
    const count = images.filter(image => image.favorite === true).length;
    const label = "즐겨찾기 " + count;
    if (favorite.textContent !== label) favorite.replaceChildren(createCacheActionIcon("favorite"), document.createTextNode(label));
    all.setAttribute("aria-pressed", String(!only));
    favorite.setAttribute("aria-pressed", String(only));
}


/** 갤러리별 즐겨찾기 요청 및 버튼 상태의 독립 소유자. */
export class Favorites {
    #pending = new Set();
    #options;
    constructor(options) { this.#options = options; }
    has(id) { return this.#pending.has(id); }
    sync(button, image) {
        const favorite = image?.favorite === true;
        button.querySelector("svg").setAttribute("fill", favorite ? "currentColor" : "none");
        button.classList.toggle("is-favorite", favorite);
        button.setAttribute("aria-pressed", String(favorite));
        button.title = favorite ? "즐겨찾기 해제" : "즐겨찾기 추가";
        button.setAttribute("aria-label", button.title);
        button.disabled = !image || !this.#options.canUse() || this.has(image?.id) || this.#options.busy(image?.id);
    }
    create(image) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "cache-favorite-button";
        button.appendChild(createCacheActionIcon("favorite"));
        this.sync(button, image);
        button.addEventListener("click", () => {
            const current = this.#options.getImage(image.id);
            if (current) this.toggle(current);
        });
        return button;
    }
    async toggle(image) {
        if (this.has(image.id) || !this.#options.canUse()) return;
        this.#pending.add(image.id);
        this.#options.sync();
        const status = this.#options.status();
        try {
            const response = await fetch(this.#options.prefix + "/image/" + encodeURIComponent(image.id) + "/favorite", {
                method: "PUT", headers: {"Content-Type": "application/json", "X-Naify-Action": "set-favorite"},
                body: JSON.stringify({favorite: !image.favorite})
            });
            if (!response.ok) throw new Error(await getResponseError(response));
            const result = await response.json();
            image.favorite = result.favorite;
            const current = this.#options.getImage(image.id);
            if (current) current.favorite = result.favorite;
            this.#options.changed(image.id, result.favorite);
            await this.#options.refresh();
        } catch (error) {
            this.#options.showStatus(status, "즐겨찾기 변경 실패: " + error.message);
        } finally {
            this.#pending.delete(image.id);
            this.#options.sync();
        }
    }
}
