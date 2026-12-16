/** 순환 화살표, 중앙 느낌표 및 휴지통 SVG 생성. */
export function createCacheActionIcon(action) {
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "24");
    svg.setAttribute("height", "24");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.9");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const paths = action === "delete"
        ? ["M3 6h18", "M9 6V4h6v2", "M5 6l1 15h12l1-15", "M10 10v7", "M14 10v7"]
        : action === "favorite" ? ["M12 2.5l2.93 5.94 6.56.95-4.75 4.63 1.12 6.53L12 17.47l-5.86 3.08 1.12-6.53-4.75-4.63 6.56-.95Z"]
        : action === "info" ? ["M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18", "M12 11v5m0-8h.01"]
        : action === "close" ? ["M6 6l12 12", "M18 6 6 18"]
        : action === "chevron" ? ["m6 9 6 6 6-6"]
        : action === "create" ? ["M12 5v14", "M5 12h14"]
        : action === "rename" ? ["M4 20l4-1L20 7l-4-4L4 15Z", "M13 6l4 4"]
        : ["M20 4v7h-7", "M20 11a8 8 0 1 0-2.9 7.2"];
    if (action === "current") paths.push("M12 8v4", "M12 15h0.01");
    for (const value of paths) {
        const path = document.createElementNS(namespace, "path");
        path.setAttribute("d", value);
        svg.appendChild(path);
    }

    return svg;
}

