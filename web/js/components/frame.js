import { getInput } from "../core/utils.js";
import { createCacheActionIcon } from "./icons.js";

/** 표준 프레임 헤더 마운트 및 기존 콘텐츠·입력 ID 보존. */
function mountFrame(element) {
    if (element.dataset.frameMounted === "true") return;
    const declaration = element.querySelector(":scope > [data-frame-heading]");
    const title = declaration?.querySelector(":scope > [data-frame-title]");
    if (!title) throw new Error("프레임 제목 선언 누락");
    const header = getInput("frame-heading-template").content.firstElementChild.cloneNode(true);
    const variant = declaration.dataset.frameVariant ?? "default";
    const spacing = declaration.dataset.frameSpacing ?? "normal";
    if (!["default", "compact", "wrap"].includes(variant) || !["normal", "flush"].includes(spacing)) {
        throw new Error("알 수 없는 프레임 변형");
    }
    header.dataset.variant = variant;
    header.dataset.spacing = spacing;
    const heading = header.querySelector("h2");
    for (const attribute of title.attributes) {
        if (attribute.name !== "data-frame-title") heading.setAttribute(attribute.name, attribute.value);
    }
    heading.append(...title.childNodes);
    title.remove();
    header.append(...declaration.childNodes);
    declaration.replaceWith(header);
    element.classList.add("settings-card");
    element.dataset.frameMounted = "true";
    for (const button of header.querySelectorAll(".disclosure-button")) {
        if (!button.querySelector("svg")) button.appendChild(createCacheActionIcon("chevron"));
    }
}

/** 공통 펼침 및 접근성 상태. */
export function setFrameExpanded(button, expanded) {
    const content = getInput(button.getAttribute("aria-controls"));
    button.setAttribute("aria-expanded", String(expanded));
    content.hidden = !expanded;
}

/** 동일 가중치 카드 인스턴스 및 선언된 프레임 마운트. */
export function mountFrames() {
    for (const placeholder of document.querySelectorAll("[data-weight-card]")) {
        const prefix = placeholder.dataset.prefix ?? "";
        const card = getInput("weight-card-template").content.firstElementChild.cloneNode(true);
        for (const element of [card, ...card.querySelectorAll("*")]) {
            for (const name of ["id", "for", "aria-controls", "aria-describedby"]) {
                if (element.hasAttribute(name)) element.setAttribute(name, prefix + element.getAttribute(name));
            }
        }
        if (placeholder.hasAttribute("data-compact")) card.classList.add("compact-fields");
        placeholder.replaceWith(card);
    }
    for (const element of document.querySelectorAll("[data-frame]")) mountFrame(element);
}
