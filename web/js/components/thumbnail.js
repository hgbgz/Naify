import { createButton } from "./controls.js";
import { loadThumbnail } from "./gallery.js";

/** 동일 썸네일 구조와 기능별 조작 영역. 슬롯 자체 및 관찰 대상 유지. */
export function populateThumbnail(slot, {url, alt, label, onOpen, favorite, actions, overlay = null, layout = "equal"}) {
    const thumbnail = document.createElement("div");
    thumbnail.className = "cache-thumbnail";
    const open = createButton({className: "cache-image-link", title: "이미지 상세 보기", label});
    const preview = document.createElement("img");
    preview.alt = alt;
    loadThumbnail(preview, url);
    open.appendChild(preview);
    open.addEventListener("click", onOpen);
    thumbnail.append(open);
    if (overlay) thumbnail.append(overlay);
    thumbnail.append(favorite);
    slot.replaceChildren(thumbnail, createThumbnailActions(actions, layout));
}

/** 표준 썸네일 버튼 영역. 균등 열 또는 텍스트와 아이콘 열 조합. */
export function createThumbnailActions(buttons, layout = "equal") {
    const actions = document.createElement("div");
    actions.className = "cache-thumbnail-actions";
    actions.dataset.layout = layout;
    actions.append(...buttons);
    return actions;
}
