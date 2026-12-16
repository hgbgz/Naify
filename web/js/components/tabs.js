import { getInput } from "../core/utils.js";

/** 탭 선택 및 접근성, 방향키 탐색. */
export class TabGroup {
    #names;
    #buttonPrefix;
    #panelPrefix;

    constructor(names, buttonPrefix, panelPrefix) {
        this.#names = names;
        this.#buttonPrefix = buttonPrefix;
        this.#panelPrefix = panelPrefix;
    }

    select(name, focus = false, direction = 0) {
        for (const tab of this.#names) {
            const selected = tab === name;
            const button = getInput(this.#buttonPrefix + tab);
            button.setAttribute("aria-selected", String(selected));
            button.tabIndex = selected ? 0 : -1;
            const panel = getInput(this.#panelPrefix + tab);
            if (selected && direction !== 0) panel.dataset.slide = direction > 0 ? "next" : "previous";
            panel.hidden = !selected;
            if (selected && focus) button.focus();
        }
    }

    bind(onSelect) {
        for (const name of this.#names) {
            const button = getInput(this.#buttonPrefix + name);
            button.addEventListener("click", () => onSelect(name));
            button.addEventListener("keydown", event => {
                let index = this.#names.indexOf(name);
                if (event.key === "ArrowRight") index = (index + 1) % this.#names.length;
                else if (event.key === "ArrowLeft") index = (index + this.#names.length - 1) % this.#names.length;
                else if (event.key === "Home") index = 0;
                else if (event.key === "End") index = this.#names.length - 1;
                else return;
                event.preventDefault();
                onSelect(this.#names[index], true);
            });
        }
    }
}
