"""Manager의 실제 이미지 선택, 붙여넣기, 드롭 및 탭 격리 검증."""

from pathlib import Path

import httpx
from playwright.sync_api import Browser, Page, expect

from novelai_metadata_fixture import png_image, webp_image


def dispatch_image(page: Page, data: bytes, event: str) -> None:
    """브라우저의 이미지 클립보드 또는 네이티브 파일 드롭 이벤트 구조 생성."""
    page.evaluate("""({bytes, event}) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([new Uint8Array(bytes)], "novelai.png", {type: "image/png"}));
        if (event === "paste") {
            document.activeElement.dispatchEvent(new ClipboardEvent("paste", {
                bubbles: true, cancelable: true, clipboardData: transfer
            }));
        } else {
            document.dispatchEvent(new DragEvent(event, {bubbles: true, cancelable: true, dataTransfer: transfer}));
        }
    }""", {"bytes": list(data), "event": event})


def verify_novelai_import(browser: Browser, origin: str, screenshot_dir: Path) -> None:
    """실제 서버의 원본 메타데이터 API와 미저장 편집 독립성 확인."""
    with httpx.Client(trust_env=False) as client:
        config = client.get(origin + "/config").json()
        preset = client.get(origin + "/presets").json()["active_preset"]
        for mobile in (False, True):
            context = browser.new_context(viewport={"width": 390 if mobile else 1280, "height": 844 if mobile else 900},
                                          is_mobile=mobile, has_touch=mobile, device_scale_factor=1)
            page = context.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            try:
                page.goto(origin)
                if page.locator("#tutorial-dialog").is_visible():
                    page.locator("#tutorial-skip").click()
                settings = page.locator("#settings-novelai-import")
                test = page.locator("#test-novelai-import")
                expect(settings).to_be_enabled()
                expect(test).not_to_be_visible()
                expect(page.locator("#base_prompt")).to_have_value(config["prompt"]["base_prompt"])
                # 실제 파일 선택창과 같은 파일 재선택 허용.
                with page.expect_file_chooser() as chooser:
                    settings.click()
                chooser.value.set_files({"name": "original.png", "mimeType": "image/png", "buffer": png_image()})
                expect(page.locator("#base_prompt")).to_have_value("forest, river")
                expect(page.locator("#negative_prompt")).to_have_value("blur")
                expect(page.locator("#steps")).to_have_value("32")
                expect(page.locator("#model")).to_have_value("nai-diffusion-5-full")
                expect(page.locator("#save-button")).to_be_enabled()
                expect(page.locator("#settings-novelai-status")).to_contain_text("저장은 수동")
                assert client.get(origin + "/config").json() == config
                screenshot_dir.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(screenshot_dir / f"novelai-settings-{'mobile' if mobile else 'desktop'}.png"))
                # Naify XPComment 전용 캐시는 입력을 변경하지 않음.
                with page.expect_file_chooser() as chooser:
                    settings.click()
                chooser.value.set_files({"name": "cache.webp", "mimeType": "image/webp",
                                         "buffer": webp_image(novelai=False, naify=True)})
                expect(page.locator("#settings-novelai-status")).to_contain_text("불러오기 실패")
                expect(page.locator("#base_prompt")).to_have_value("forest, river")

                page.locator("#tab-test").click()
                expect(test).to_be_enabled()
                expect(settings).not_to_be_visible()
                expect(page.locator("#test-base_prompt")).to_have_value(config["prompt"]["base_prompt"])
                page.locator("#test-prompt").fill("old scene")
                page.locator("#test-characters").evaluate("(element) => element.open = true")
                page.locator("#test-char3").fill("old third")
                # 클립보드에서 텍스트 청크가 유실되어도 알파 메타데이터 복원.
                dispatch_image(page, png_image(alpha=True), "paste")
                expect(page.locator("#test-base_prompt")).to_have_value("forest, river")
                expect(page.locator("#test-prompt")).to_have_value("")
                expect(page.locator("#test-char1")).to_have_value("traveler")
                expect(page.locator("#test-char2")).to_have_value("dog")
                expect(page.locator("#test-char3")).to_have_value("")
                expect(page.locator("#test-steps")).to_have_value("32")
                expect(page.locator("#test-novelai-status")).to_contain_text("불러오기 완료")
                page.screenshot(path=str(screenshot_dir / f"novelai-test-{'mobile' if mobile else 'desktop'}.png"))

                replacement = png_image({"prompt": "new scene", "steps": 37})
                dispatch_image(page, replacement, "dragover")
                expect(page.locator("#novelai-drop-overlay")).to_be_visible()
                dispatch_image(page, replacement, "drop")
                expect(page.locator("#novelai-drop-overlay")).not_to_be_visible()
                expect(page.locator("#test-base_prompt")).to_have_value("new scene")
                expect(page.locator("#test-steps")).to_have_value("37")
                expect(page.locator("#test-negative_prompt")).to_have_value("blur")

                # 이미지 관리·서버 로그에는 버튼 및 활성 드롭·붙여넣기 없음.
                for tab in ("cache", "logs"):
                    page.locator("#tab-" + tab).click()
                    expect(settings).not_to_be_visible()
                    expect(test).not_to_be_visible()
                    dispatch_image(page, png_image(), "dragover")
                    expect(page.locator("#novelai-drop-overlay")).not_to_be_visible()
                    dispatch_image(page, png_image(), "drop")
                    dispatch_image(page, png_image(), "paste")
                page.locator("#tab-test").click()
                expect(page.locator("#test-base_prompt")).to_have_value("new scene")
                page.locator("#tab-settings").click()
                expect(page.locator("#base_prompt")).to_have_value("forest, river")
                expect(page.locator("#steps")).to_have_value("32")
                page.locator("#revert-settings").click()
                expect(page.locator("#base_prompt")).to_have_value(config["prompt"]["base_prompt"])
                assert client.get(origin + "/config").json() == config
                assert client.get(origin + "/presets").json()["active_preset"] == preset
                assert not errors, errors
            finally:
                context.close()
