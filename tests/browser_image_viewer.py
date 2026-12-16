"""일반·테스트 상세 순환 탐색 및 실제 터치 제스처 검증."""
from playwright.sync_api import BrowserContext, Locator, Page, expect


def open_thumbnail(card: Locator) -> None:
    """즐겨찾기 오버레이와 겹치지 않는 썸네일 왼쪽 아래 클릭."""
    button = card.locator(".cache-image-link")
    expect(button.locator("img.is-loaded")).to_be_visible()
    box = button.bounding_box()
    assert box is not None
    button.click(position={"x": box["width"] * 0.2, "y": box["height"] * 0.75})


def swipe(context: BrowserContext, page: Page, stage: Locator, dx: float, dy: float, *, center: bool = False) -> None:
    """Chromium 터치 입력을 사용한 실제 포인터 제스처."""
    stage.scroll_into_view_if_needed()
    box = stage.bounding_box()
    assert box is not None
    x = box["x"] + box["width"] * (0.5 if center else (0.85 if dx < 0 else 0.15))
    y = box["y"] + box["height"] * (0.85 if dy < 0 else 0.15)
    session = context.new_cdp_session(page)
    try:
        session.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        for step in range(1, 6):
            session.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [
                {"x": x + dx * step / 5, "y": y + dy * step / 5}]})
        session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    finally:
        session.detach()


def verify_image_viewer(desktop: Page, mobile: Page, mobile_context: BrowserContext) -> None:
    """두 상세 모달에서 순환·필터·키보드·스와이프 검증."""
    for tab, gallery_id, dialog_id, position_id, preview_id, close_id in (
        ("cache", "cache-gallery", "image-dialog", "image-position", "image-dialog-preview", "image-dialog-close"),
        ("test", "test-cache-gallery", "test-image-dialog", "test-image-position", "test-image-preview", "test-image-close"),
    ):
        prefix = "cache" if tab == "cache" else "test-cache"
        for page in (desktop, mobile):
            page.locator("#tab-" + tab).click()
            page.locator("#" + prefix + "-filter-all").click()
            cards = page.locator("#" + gallery_id + " figure")
            expect(cards).to_have_count(2)
            cards.first.scroll_into_view_if_needed()
            open_thumbnail(cards.first)
            dialog = page.locator("#" + dialog_id)
            stage = dialog.locator(".image-viewer")
            position = page.locator("#" + position_id)
            preview = page.locator("#" + preview_id)
            expect(dialog).to_be_visible()
            expect(position).to_have_text("1 / 2")
            expect(stage).not_to_have_attribute("data-loading", "")
            page.wait_for_function("(id) => document.getElementById(id).naturalWidth > 0", arg=preview_id)
            first_url = preview.get_attribute("src")
            previous = stage.get_by_role("button", name="이전 이미지", include_hidden=True)
            following = stage.get_by_role("button", name="다음 이미지", include_hidden=True)
            expect(previous).to_be_enabled()
            expect(following).to_be_enabled()
            # 이미지 안의 좌우 30% 및 중앙 40% 실측, 기본 화살표 표시 확인.
            stage_box = stage.bounding_box()
            assert stage_box is not None
            for zone in (previous, following):
                box = zone.bounding_box()
                assert box is not None
                assert abs(box["width"] / stage_box["width"] - 0.3) < 0.01
                assert zone.evaluate("(el) => getComputedStyle(el).backgroundColor") == "rgba(0, 0, 0, 0)"
            center = {"x": stage_box["width"] / 2, "y": stage_box["height"] / 2}
            if page == desktop:
                stage.click(position=center)
                expect(position).to_have_text("1 / 2")
                for zone in (previous, following):
                    expect(zone.locator("svg")).to_have_css("opacity", "0.85")
                for zone in (previous, following):
                    zone.hover()
                    expect(zone.locator("svg")).to_have_css("opacity", "1")
                    expect(stage.locator("button:hover")).to_have_count(1)
                    page.wait_for_function("""() => {
                        const zone = document.querySelector("dialog[open] .image-viewer-zone:hover");
                        if (!zone) return false;
                        const other = zone.parentElement.querySelector(".image-viewer-zone:not(:hover)");
                        return getComputedStyle(zone, "::before").opacity === "1" &&
                            getComputedStyle(other, "::before").opacity === "0";
                    }""")
                previous.click()
                expect(position).to_have_text("2 / 2")
                expect(preview).not_to_have_attribute("src", first_url)
                page.keyboard.press("ArrowRight")
                expect(position).to_have_text("1 / 2")
                expect(preview).to_have_attribute("src", first_url)
                following.click()
                expect(position).to_have_text("2 / 2")
                following.click()
                expect(position).to_have_text("1 / 2")
            else:
                stage.tap(position=center)
                expect(position).to_have_text("1 / 2")
                for zone in (previous, following):
                    expect(zone.locator("svg")).to_have_css("opacity", "0.85")
                box = stage.bounding_box()
                assert box is not None and box["width"] >= 120
                distance = min(100, box["width"] * 0.5)
                swipe(mobile_context, page, stage, -min(100, box["width"] * 0.35), 0, center=True)
                expect(position).to_have_text("2 / 2")
                swipe(mobile_context, page, stage, -distance, 0)
                expect(position).to_have_text("1 / 2")
                swipe(mobile_context, page, stage, distance, 0)
                expect(position).to_have_text("2 / 2")
                swipe(mobile_context, page, stage, 0, -42)
                expect(position).to_have_text("2 / 2")
                previous.tap()
                expect(position).to_have_text("1 / 2")
            page.locator("#" + close_id).click()
            expect(dialog).not_to_be_visible()
            page.locator("#" + prefix + "-filter-favorite").click()
            expect(cards).to_have_count(1)
            cards.first.scroll_into_view_if_needed()
            open_thumbnail(cards.first)
            expect(position).to_have_text("1 / 1")
            expect(previous).to_be_disabled()
            expect(following).to_be_disabled()
            expect(previous).not_to_be_visible()
            expect(following).not_to_be_visible()
            page.keyboard.press("ArrowRight")
            expect(position).to_have_text("1 / 1")
            page.locator("#" + close_id).click()
            page.locator("#" + prefix + "-filter-all").click()
    print("PASS: shared image viewer 30/40/30 zones, hover overlay, circular navigation, pointer swipe and favorite filter")
