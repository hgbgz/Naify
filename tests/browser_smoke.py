"""실제 Manager의 데스크톱 및 모바일 브라우저 기본 회귀 검증."""

import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx
from playwright.sync_api import Page, sync_playwright, expect
from PIL import Image
from browser_generation import verify_generation_ui
from browser_image_viewer import verify_image_viewer
from browser_novelai_import import verify_novelai_import

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "http://127.0.0.1:8000"


def verify_preset_rows(page: Page, screenshot: Path) -> None:
    """선택한 이름만 분리하고 수정·삭제 버튼은 항상 연결하는 배치 검증."""
    dialog = page.locator("#preset-dialog")
    for active in ("true", "false"):
        choice = dialog.locator(f'.preset-choice[aria-current="{active}"]').first
        expect(choice).to_be_visible()
        name, edit, delete = choice.evaluate("""button => Array.from(button.parentElement.children,
            child => child.getBoundingClientRect().toJSON())""")
        assert abs(edit["right"] - delete["left"]) < 1
        gap = edit["left"] - name["right"]
        assert gap > 0 if active == "true" else abs(gap) < 1
    screenshot.parent.mkdir(parents=True, exist_ok=True)
    dialog.screenshot(path=str(screenshot), animations="disabled")


def verify_test_prompts(page: Page, screenshot: Path, *, verify_clipboard: bool = False) -> None:
    """장면·캐릭터 단축 URL 형식과 모든 테스트 프롬프트 자동 높이 검증."""
    page.locator("#tab-test").click()
    expect(page.locator("#test-novelai-import")).to_be_enabled()
    ids = ("base_prompt", "negative_prompt", "prompt", "char1", "char2", "char3")
    original = {name: page.locator("#test-" + name).input_value() for name in ids}
    characters = page.locator("#test-characters")
    was_open = characters.evaluate("el => el.open")
    if not was_open:
        page.locator("#test-characters summary").click()

    for name in ids:
        if name in ("base_prompt", "negative_prompt"):
            page.locator("#test-prompt-tab-" + ("base" if name == "base_prompt" else "nega")).click()
        field = page.locator("#test-" + name)
        field.fill("forest")
        short_height = field.evaluate("el => el.offsetHeight")
        assert field.evaluate("el => getComputedStyle(el).resize") == "none"
        field.fill("night sky, " * 18 + "\n" + "mountain landscape")
        assert field.evaluate("el => el.offsetHeight") > short_height
        assert field.evaluate("el => el.scrollHeight <= el.clientHeight + 1")
        field.fill("forest")
        assert abs(field.evaluate("el => el.offsetHeight") - short_height) <= 1
        field.fill(original[name])

    page.locator("#test-prompt-tab-base").click()
    base = page.locator("#test-base_prompt")
    if verify_clipboard:
        # 줄바꿈이 달라지는 화면 너비 변경 시에도 실제 높이가 재계산되는지 확인.
        viewport = page.viewport_size
        base.fill("mountain landscape, " * 12)
        wide_height = base.evaluate("el => el.offsetHeight")
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_function("""height => {
            const field = document.getElementById("test-base_prompt");
            return field.offsetHeight > height && field.scrollHeight <= field.clientHeight + 1;
        }""", arg=wide_height)
        page.set_viewport_size(viewport)
        page.wait_for_function("height => Math.abs(document.getElementById('test-base_prompt').offsetHeight - height) <= 1", arg=wide_height)
    base.fill("base only")
    scene = page.locator("#test-prompt")
    first = page.locator("#test-char1")
    second = page.locator("#test-char2")
    third = page.locator("#test-char3")
    preview = page.locator("#test-url-preview")
    copy = page.locator("#test-url-copy")
    scene.fill("  night sky,   mountain landscape,\n moon, ,")
    first.fill(" 1girl, blonde hair, blue eyes ")
    second.fill("")
    third.fill(" 1boy, black hair ")
    origin = page.evaluate("async () => (await (await fetch('/server/status')).json()).image_origin")
    expected = f"![]({origin}/?night_sky,mountain_landscape,moon;1girl,blonde_hair,blue_eyes;;1boy,black_hair)"
    expect(preview).to_have_text(expected)
    screenshot.parent.mkdir(parents=True, exist_ok=True)
    preview.scroll_into_view_if_needed()
    page.screenshot(path=str(screenshot), animations="disabled")
    if verify_clipboard:
        copy.click()
        assert page.evaluate("navigator.clipboard.readText()") == expected
    expect(scene).to_have_value("  night sky,   mountain landscape,\n moon, ,")
    expect(base).to_have_value("base only")

    third.fill("  ,  ")
    expect(preview).to_have_text(f"![]({origin}/?night_sky,mountain_landscape,moon;1girl,blonde_hair,blue_eyes)")
    first.fill("tag; name (detail), a+b, x=y")
    expect(preview).to_have_text(f"![]({origin}/?night_sky,mountain_landscape,moon;tag%3B_name_%28detail%29,a%2Bb,x%3Dy)")
    first.fill("")
    expect(preview).to_have_text(f"![]({origin}/?night_sky,mountain_landscape,moon)")
    scene.fill(" ,  ")
    expect(copy).to_be_disabled()

    # 기존 사용자 입력 복원 후 자동 높이가 숨김 탭 전환에서도 유지되는지 검증.
    for name in ids:
        if name in ("base_prompt", "negative_prompt"):
            page.locator("#test-prompt-tab-" + ("base" if name == "base_prompt" else "nega")).click()
        page.locator("#test-" + name).fill(original[name])
    page.locator("#test-prompt-tab-base").click()
    if not was_open:
        page.locator("#test-characters summary").click()
    page.locator("#tab-settings").click()
    page.locator("#tab-test").click()
    assert base.evaluate("el => el.scrollHeight <= el.clientHeight + 1")


def run() -> None:
    with tempfile.TemporaryDirectory(prefix="naify-browser-") as directory:
        env = os.environ.copy()
        env.update(LOCALAPPDATA=directory, NAIFY_NO_BROWSER="1")
        # 실제 캐시 파일과 보호 마커를 사용하여 필터 및 삭제 보호 검증.
        if os.name == "nt":
            for name in ("cache", "test_cache"):
                root = Path(directory) / "Naify" / name
                root.mkdir(parents=True)
                for image_id in ("a" * 64, "b" * 64):
                    Image.new("RGB", (512, 512), "white").save(root / (image_id + ".webp"), "WEBP")
                (root / ("a" * 64 + ".favorite")).touch()
        # CI에서 제한된 80번 대신 임시 포트로 동일한 리스너 충돌 및 복구 검증.
        blocker = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            blocker.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        blocker.bind(("127.0.0.1", 0))
        blocker.listen()
        compact_port = blocker.getsockname()[1]
        code = "import sys; from core import naify_server; naify_server.COMPACT_PORT = int(sys.argv[1]); import main; main.run()"
        server = subprocess.Popen([sys.executable, "-c", code, str(compact_port)], cwd=ROOT, env=env)
        try:
            with httpx.Client(trust_env=False) as client:
                deadline = time.monotonic() + 45
                while time.monotonic() < deadline:
                    try:
                        if client.get(ORIGIN + "/server/status", timeout=1).status_code == 200:
                            break
                    except httpx.HTTPError:
                        pass
                    time.sleep(0.2)
                else:
                    raise RuntimeError("Manager startup failed")
                assert client.get(ORIGIN + "/server/status").json()["compact_available"] is False
                with sync_playwright() as playwright:
                    browser = playwright.chromium.launch(headless=True)
                    desktop = browser.new_context(viewport={"width": 1280, "height": 900}, permissions=["clipboard-read", "clipboard-write"])
                    page = desktop.new_page()
                    errors = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    page.goto(ORIGIN)
                    expect(page.locator("#dashboard-overview")).to_be_visible()
                    expect(page.locator("#overview-port-status")).to_contain_text("8000")
                    expect(page.locator("#tutorial-counter")).to_have_text("1 / 4")
                    page.locator("#tour-key-help summary").click()
                    expect(page.locator("#tour-key-help a")).to_be_visible()
                    page.locator("#tutorial-next").click()
                    expect(page.locator("#tutorial-counter")).to_have_text("2 / 4")
                    base = page.locator("#base_prompt")
                    original = client.get(ORIGIN + "/config").json()
                    original_name = client.get(ORIGIN + "/presets").json()["active_preset"]
                    for name in ("예시 그림체", "예시 그림체 2"):
                        page.locator("#tour-example").click()
                        expect(page.locator("#preset-select")).to_have_text(name)
                        expect(base).to_have_value("masterpiece, best quality, very aesthetic, incredibly absurdres, highly detailed")
                        assert client.get(ORIGIN + "/config").json()["prompt"]["negative_prompt"].endswith("bad portrait, sketch")
                    preserved = client.get(ORIGIN + "/presets/config", params={"name": original_name},
                                           headers={"X-Naify-Action": "read-preset"}).json()
                    assert preserved["prompt"] == original["prompt"]
                    assert preserved["generation"] == original["generation"]
                    page.locator("#tutorial-next").click()
                    page.locator("#tutorial-copy").click()
                    assert ":8000/" in page.evaluate("navigator.clipboard.readText()")
                    page.locator("#tour-placement summary").click()
                    for location in ("profile", "user-note"):
                        page.locator("#tour-location").select_option(location)
                        page.locator("#tour-location-image").evaluate("(img) => img.decode()")
                    page.locator("#tutorial-next").click()
                    expect(page.locator("#tutorial-counter")).to_have_text("4 / 4")
                    page.locator("#tutorial-next").click()
                    expect(page.locator("#tutorial-dialog")).not_to_be_visible()
                    page.locator("#tutorial-copy").click()
                    expect(page.locator("#rules-status")).to_contain_text("복사했어요")
                    verify_novelai_import(browser, ORIGIN, Path(os.environ.get("NAIFY_UI_SCREENSHOTS", directory)))
                    # 가중치 카드의 접기, 비활성화, 수치 동기화 및 되돌리기 검증.
                    toggle = page.locator("#url_prompt_weight_enabled")
                    collapse = page.locator("#weight-collapse")
                    fields = page.locator("#weight-fields")
                    expect(page.locator("#api-key-toggle")).to_have_attribute("aria-expanded", "false")
                    page.locator("#api-key-toggle").click()
                    expect(page.locator("#api-key-fields")).to_be_visible()
                    page.locator("#api-key-toggle").click()
                    expect(page.locator("#api-key-fields")).not_to_be_visible()
                    expect(toggle).to_have_attribute("aria-checked", "false")
                    assert collapse.evaluate("(el) => el.classList.contains('disclosure-button')")
                    expect(page.locator("[data-frame-mounted=true]")).to_have_count(13)
                    assert page.locator("[data-frame-mounted=true]").evaluate_all("(frames) => frames.every(frame => frame.querySelectorAll(':scope > .frame-heading').length === 1)")
                    assert page.locator("#weight-card .frame-heading h2").evaluate("(el) => getComputedStyle(el).fontSize") == page.locator(".api-key-panel .frame-heading h2").evaluate("(el) => getComputedStyle(el).fontSize")
                    assert page.locator("#weight-card").evaluate("(el) => getComputedStyle(el).padding") == page.locator(".api-key-panel").evaluate("(el) => getComputedStyle(el).padding")
                    expect(collapse).to_be_disabled()
                    expect(fields).not_to_be_visible()
                    toggle.click()
                    expect(fields).to_be_visible()
                    page.locator("#url_prompt_weight").fill("2.5")
                    expect(page.locator("#url_prompt_weight-range")).to_have_value("2.5")
                    collapse.click()
                    expect(fields).not_to_be_visible()
                    expect(page.locator("#weight-summary")).to_contain_text("2.5")
                    collapse.click()
                    expect(fields).to_be_visible()
                    toggle.click()
                    expect(collapse).to_be_disabled()
                    expect(fields).not_to_be_visible()
                    toggle.click()
                    expect(page.locator("#url_prompt_weight")).to_have_value("2.5")
                    page.locator("#revert-settings").click()
                    expect(toggle).to_have_attribute("aria-checked", "false")
                    blocker.close()
                    deadline = time.monotonic() + 15
                    while time.monotonic() < deadline:
                        if client.get(ORIGIN + "/server/status").json()["compact_available"]:
                            break
                        time.sleep(0.25)
                    else:
                        raise AssertionError("Port 80 did not recover")
                    assert client.get(f"http://127.0.0.1:{compact_port}/", follow_redirects=False).status_code == 307
                    expect(page.locator("#overview-port-status")).to_contain_text("정상")
                    page.locator("#tutorial-open").click()
                    page.locator("#tutorial-next").click()
                    page.locator("#tutorial-next").click()
                    assert ":8000/" not in page.locator("#tutorial-prompt").input_value()
                    page.locator("#tutorial-skip").click()
                    if os.name == "nt":
                        for prefix, tab, attr in (("cache", "cache", "data-image-id"), ("test-cache", "test", "data-test-image-id")):
                            page.locator("#tab-" + tab).click()
                            gallery = page.locator("#" + prefix + "-gallery")
                            cards = gallery.locator("figure[" + attr + "]")
                            expect(cards).to_have_count(2)
                            page.locator("#" + prefix + "-filter-favorite").click()
                            expect(cards).to_have_count(1)
                            expect(cards.first).to_have_attribute(attr, "a" * 64)
                            cards.first.scroll_into_view_if_needed()
                            expect(cards.first.locator("button[data-" + ("test" if tab == "test" else "cache") + "-action=delete]")).to_be_disabled()
                            cards.first.locator(".cache-favorite-button").click(force=True)
                            expect(cards).to_have_count(0)
                            expect(gallery).to_contain_text("즐겨찾기 이미지가 없습니다.")
                            page.locator("#" + prefix + "-filter-all").click()
                            expect(cards).to_have_count(2)
                            favorite = gallery.locator("figure[" + attr + "='" + "a" * 64 + "'] .cache-favorite-button")
                            gallery.locator("figure[" + attr + "=\u0027" + "a" * 64 + "\u0027]").scroll_into_view_if_needed()
                            favorite.click(force=True)
                            expect(favorite).to_have_attribute("aria-pressed", "true")
                            page.locator("#" + prefix + "-filter-favorite").click()
                            expect(cards).to_have_count(1)
                    page.locator("#tab-cache").click()
                    assert page.locator("#dashboard-content").evaluate("(el) => getComputedStyle(el).scrollbarWidth") == "none"
                    assert page.locator("#cache-gallery-scroll").evaluate("(el) => getComputedStyle(el).overflowY") == "auto"
                    assert page.locator("#cache-gallery-scroll").evaluate("(el) => getComputedStyle(el).scrollbarWidth") == "thin"
                    expect(page.locator("#cache-load-more")).to_have_count(0)
                    expect(page.locator("#test-cache-more")).to_have_count(0)
                    page.locator("#tab-test").click()
                    page.locator("#test-prompt-tab-base").focus()
                    page.keyboard.press("ArrowRight")
                    expect(page.locator("#test-prompt-tab-nega")).to_have_attribute("aria-selected", "true")
                    expect(page.locator("#test-prompt-panel-nega")).to_be_visible()
                    page.keyboard.press("Home")
                    expect(page.locator("#test-prompt-panel-base")).to_be_visible()
                    verify_test_prompts(page, Path(os.environ.get("NAIFY_UI_SCREENSHOTS", directory)) / "test-prompts-desktop.png", verify_clipboard=True)
                    page.locator("#tab-settings").click()
                    page.locator("#prompt-tab-base").focus()
                    page.keyboard.press("ArrowRight")
                    expect(page.locator("#prompt-panel-nega")).to_be_visible()
                    page.keyboard.press("Home")
                    expect(page.locator("#prompt-panel-base")).to_be_visible()
                    mobile = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
                    small = mobile.new_page()
                    small.on("pageerror", lambda error: errors.append(str(error)))
                    small.goto(ORIGIN)
                    expect(small.locator("#dashboard-overview")).to_be_visible()
                    small.locator("#dashboard-toggle").click()
                    expect(small.locator("#dashboard-overview")).not_to_be_visible()
                    small.reload()
                    expect(small.locator("#dashboard-overview")).not_to_be_visible()
                    expect(small.locator("#tutorial-dialog")).not_to_be_visible()
                    small.locator("#tutorial-open").click()
                    expect(small.locator("#tutorial-counter")).to_have_text("1 / 4")
                    small.locator("#tutorial-next").click()
                    small.locator("#tutorial-next").click()
                    expect(small.locator("#tutorial-counter")).to_have_text("3 / 4")
                    expect(small.locator("#tutorial-copy")).to_be_visible()
                    small.locator("#tutorial-copy").click()
                    small.locator("#tutorial-skip").click()
                    small.locator("#url_prompt_weight_enabled").click()
                    expect(small.locator("#weight-fields")).to_be_visible()
                    small.locator("#weight-card .weight-info").tap()
                    expect(small.locator("#weight-warning")).to_be_visible()
                    small.locator("#url_prompt_weight_enabled").click()
                    expect(small.locator("#weight-fields")).not_to_be_visible()
                    expect(small.locator("#revert-settings")).to_be_disabled()
                    expect(small.locator(".save-actions")).not_to_be_visible()
                    # 일반·테스트 이미지 생성 설정의 접기 요약, 편집 및 복원 일관성 검증.
                    normal_summary = small.locator("#settings-summary")
                    normal_toggle = small.locator("#generation-toggle")
                    normal_steps = small.locator("#steps")
                    expect(normal_steps).to_be_enabled()
                    saved_steps = normal_steps.input_value()
                    changed_steps = "31" if saved_steps != "31" else "32"
                    expect(normal_summary).not_to_be_visible()
                    normal_steps.fill(changed_steps)
                    normal_toggle.click()
                    expect(small.locator("#generation-fields")).not_to_be_visible()
                    expect(normal_summary).to_be_visible()
                    expect(normal_summary).to_contain_text(changed_steps + " steps")
                    small.locator("#revert-settings").click()
                    expect(normal_summary).to_contain_text(saved_steps + " steps")
                    saved_summary = normal_summary.inner_text()
                    normal_toggle.click()
                    expect(normal_summary).not_to_be_visible()
                    expect(normal_steps).to_have_value(saved_steps)
                    small.locator("#tab-test").click()
                    verify_test_prompts(small, Path(os.environ.get("NAIFY_UI_SCREENSHOTS", directory)) / "test-prompts-mobile.png")
                    test_summary = small.locator("#test-settings-summary")
                    test_toggle = small.locator("#test-settings-toggle")
                    expect(test_summary).to_be_visible()
                    expect(test_summary).to_have_text(saved_summary)
                    test_toggle.click()
                    expect(test_summary).not_to_be_visible()
                    small.locator("#test-steps").fill(changed_steps)
                    test_toggle.click()
                    expect(test_summary).to_contain_text(changed_steps + " steps")
                    assert normal_summary.text_content() == saved_summary
                    assert normal_summary.evaluate("(el) => getComputedStyle(el).margin") == test_summary.evaluate("(el) => getComputedStyle(el).margin")
                    test_toggle.click()
                    small.locator("#test-steps").fill(saved_steps)
                    test_toggle.click()
                    expect(test_summary).to_have_text(saved_summary)
                    small.locator("#tab-settings").click()
                    expect(normal_summary).not_to_be_visible()
                    expect(normal_steps).to_have_value(saved_steps)
                    picker = small.locator("#preset-select")
                    select_box = picker.bounding_box()
                    add_box = small.locator("#preset-create").bounding_box()
                    assert add_box["x"] > select_box["x"] and abs(add_box["y"] - select_box["y"]) < 2
                    picker.click()
                    expect(small.locator("#preset-list [aria-current=true]")).to_be_visible()
                    screenshot_dir = Path(os.environ.get("NAIFY_UI_SCREENSHOTS", directory))
                    verify_preset_rows(small, screenshot_dir / "mobile-presets.png")
                    small.locator("#preset-close").click()
                    if os.name == "nt":
                        for prefix, tab, attr in (("cache", "cache", "data-image-id"), ("test-cache", "test", "data-test-image-id")):
                            small.locator("#tab-" + tab).click()
                            cards = small.locator("#" + prefix + "-gallery figure[" + attr + "]")
                            expect(cards).to_have_count(2)
                            small.locator("#" + prefix + "-filter-favorite").click()
                            expect(cards).to_have_count(1)
                            small.locator("#" + prefix + "-filter-all").click()
                            expect(cards).to_have_count(2)
                    small.locator("#tab-cache").click()
                    assert small.locator("#dashboard-content").evaluate("(el) => getComputedStyle(el).scrollbarWidth") == "none"
                    assert small.locator("#cache-gallery-scroll").evaluate("(el) => getComputedStyle(el).scrollbarWidth") == "thin"
                    expect(small.locator("[data-frame-mounted=true]")).to_have_count(13)
                    assert small.locator("[data-frame-mounted=true]").evaluate_all("(frames) => frames.every(frame => frame.querySelectorAll(':scope > .frame-heading').length === 1)")
                    assert small.evaluate("document.documentElement.scrollWidth <= innerWidth")
                    if os.name == "nt":
                        verify_image_viewer(page, small, mobile)
                    # 많은 이미지의 전체 슬롯, 먼 위치 우선 로딩 및 스크롤 범위 유지 검증.
                    if os.name == "nt":
                        for name in ("cache", "test_cache"):
                            root = Path(directory) / "Naify" / name
                            for number in range(120):
                                Image.new("RGB", (64, 64), "white").save(root / (f"{number:064x}" + ".webp"), "WEBP")
                        page.locator("#tab-cache").click()
                        page.locator("#cache-filter-all").click()
                        page.locator("#refresh-cache").click()
                        gallery = page.locator("#cache-gallery")
                        expect(gallery.locator("figure[data-image-id]")).to_have_count(122)
                        expect(gallery.locator(".cache-placeholder").first).to_be_attached()
                        scroller = page.locator("#cache-gallery-scroll")
                        height = scroller.evaluate("(el) => el.scrollHeight")
                        assert height > scroller.evaluate("(el) => el.clientHeight")
                        scroller.scroll_into_view_if_needed()
                        gallery.locator("figure[data-image-id]").last.scroll_into_view_if_needed()
                        expect(gallery.locator("figure[data-image-id]").last.locator("img.is-loaded")).to_be_visible()
                        assert abs(scroller.evaluate("(el) => el.scrollHeight") - height) <= 2
                        expect(gallery.locator(".cache-placeholder").first).to_be_attached()
                        page.locator("#tab-test").click()
                        page.locator("#test-cache-filter-all").click()
                        page.locator("#test-cache-refresh").click()
                        test_gallery = page.locator("#test-cache-gallery")
                        expect(test_gallery.locator("figure[data-test-image-id]")).to_have_count(122)
                        expect(test_gallery.locator(".cache-placeholder").first).to_be_attached()
                        test_gallery.locator("figure[data-test-image-id]").last.scroll_into_view_if_needed()
                        expect(test_gallery.locator("figure[data-test-image-id]").last.locator("img.is-loaded")).to_be_visible()
                    # 두 화면에서 동일한 카드 접기, 툴바, 용량 및 상세 UI의 실제 스타일 비교.
                    for screen in (page, small):
                        screen.locator("#tab-settings").click()
                        normal = screen.locator("#generation-toggle")
                        expect(normal).to_be_visible()
                        if normal.get_attribute("aria-expanded") == "true":
                            normal.click()
                        expect(screen.locator("#settings-summary")).to_be_visible()
                        normal_card = normal.locator("xpath=ancestor::section")
                        normal_style = normal_card.evaluate("""el => ({
                            padding: getComputedStyle(el).padding,
                            heading: getComputedStyle(el.querySelector(".frame-heading")).marginBottom,
                            summary: getComputedStyle(el.querySelector(".generation-summary")).margin,
                            font: getComputedStyle(el.querySelector(".generation-summary")).fontSize
                        })""")
                        screen.locator("#tab-test").click()
                        test_toggle = screen.locator("#test-settings-toggle")
                        if test_toggle.get_attribute("aria-expanded") == "true":
                            test_toggle.click()
                        expect(screen.locator("#test-settings-summary")).to_be_visible()
                        test_card = test_toggle.locator("xpath=ancestor::section")
                        assert test_card.evaluate("""el => ({
                            padding: getComputedStyle(el).padding,
                            heading: getComputedStyle(el.querySelector(".frame-heading")).marginBottom,
                            summary: getComputedStyle(el.querySelector(".generation-summary")).margin,
                            font: getComputedStyle(el.querySelector(".generation-summary")).fontSize
                        })""") == normal_style
                        for normal_id, test_id in (("refresh-cache", "test-cache-refresh"), ("clear-cache", "test-cache-clear")):
                            css = """el => {const s = getComputedStyle(el); return [s.width,s.height,s.padding,s.borderRadius,el.dataset.button]}"""
                            assert screen.locator("#" + normal_id).evaluate(css) == screen.locator("#" + test_id).evaluate(css)
                        expect(screen.locator("#test-cache-usage")).to_contain_text("%")
                        screen.locator("#tab-cache").click()
                        expect(screen.locator("#cache-meter-label")).to_contain_text("%")
                        screen.locator("#tab-settings").click()
                        normal.click()
                    # 공통 생성 입력 정의, 버튼 유형 및 툴팁 접근성 검증.
                    assert page.evaluate("""() => ["model", "width", "height", "steps", "prompt_guidance", "sampler", "prompt_guidance_rescale", "noise_schedule"].every(id => {
                        const a = document.getElementById(id), b = document.getElementById("test-" + id);
                        return ["type","min","max","step"].every(attr => a.getAttribute(attr) === b.getAttribute(attr))
                            && (a.tagName !== "SELECT" || JSON.stringify([...a.options].map(o => o.value)) === JSON.stringify([...b.options].map(o => o.value)));
                    })""")
                    assert page.evaluate("""() => [...document.querySelectorAll("button[data-button]")].every(b =>
                        b.classList.contains("secondary-button") === (b.dataset.button === "secondary")
                        && b.classList.contains("danger-button") === (b.dataset.button === "danger"))""")
                    assert page.evaluate("""() => [...document.querySelectorAll("button[data-icon]")].every(b => b.querySelectorAll("svg").length === 1)""")
                    assert page.evaluate("""() => [...document.querySelectorAll("[data-cache-action=delete], [data-test-action=delete]")].every(b =>
                        b.dataset.button === "danger" && b.classList.contains("danger-button"))""")
                    assert page.evaluate("""() => [...document.querySelectorAll("[data-frame-mounted=true] > .frame-heading")].every(h =>
                        ["default","compact","wrap"].includes(h.dataset.variant) &&
                        ["normal","flush"].includes(h.dataset.spacing))""")
                    # 실제 렌더링 결과 보관 및 좁은 창·가로 화면의 가로 넘침 확인.
                    for width, height in ((1920, 1080), (1280, 900), (800, 600), (390, 844), (320, 568), (844, 390)):
                        page.set_viewport_size({"width": width, "height": height})
                        for tab in ("settings", "cache", "logs", "test"):
                            page.locator("#tab-" + tab).click()
                            expect(page.locator("#panel-" + tab)).to_be_visible()
                            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, height, tab)
                            page.screenshot(path=str(screenshot_dir / f"{width}x{height}-{tab}.png"), animations="disabled")
                    assert not errors, errors
                    if os.name == "nt":
                        verify_generation_ui(browser, ORIGIN)
                    # 두 탭의 동시 편집 및 저장 요청 유실 시 초안 보존 검증.
                    first, second = desktop.new_page(), desktop.new_page()
                    for editor in (first, second):
                        editor.goto(ORIGIN)
                        expect(editor.locator("#base_prompt")).to_be_enabled()
                    first.locator("#base_prompt").fill("draft A")
                    second.locator("#base_prompt").fill("draft B")
                    second.route("**/config", lambda route: route.abort())
                    second.locator("#save-button").click()
                    expect(second.locator("#save-status")).to_contain_text("편집 내용 유지")
                    expect(second.locator("#base_prompt")).to_have_value("draft B")
                    second.unroute("**/config")
                    first.locator("#save-button").click()
                    expect(first.locator("#save-status")).to_contain_text("저장 완료")
                    second.locator("#save-button").click()
                    expect(second.locator("#save-status")).to_contain_text("설정이 변경")
                    expect(second.locator("#base_prompt")).to_have_value("draft B")
                    assert client.get(ORIGIN + "/config").json()["prompt"]["base_prompt"] == "draft A"
                    second.locator("#reload-settings").click()
                    second.locator("#action-confirm").click()
                    expect(second.locator("#base_prompt")).to_have_value("draft A")
                    first.close()
                    # 활성 프리셋 이름 변경 및 다른 항목 삭제 후에도 초안 저장 가능.
                    second.locator("#preset-create").click()
                    second.locator("#action-name").fill("Picker A")
                    second.locator("#action-confirm").click()
                    selector = second.locator("#preset-select")
                    expect(selector).to_have_text("Picker A")
                    second.locator("#base_prompt").fill("picker draft")
                    selector.click()
                    verify_preset_rows(second, screenshot_dir / "desktop-presets.png")
                    second.get_by_role("button", name="Picker A 이름 변경").click()
                    edit = second.locator("#preset-list input")
                    edit.fill("Picker B")
                    edit.press("Enter")
                    expect(selector).to_have_text("Picker B")
                    inactive = second.locator(".preset-row:has([aria-current=false])").first
                    count = second.locator(".preset-row").count()
                    inactive.locator(".danger-button").click()
                    second.locator("#action-confirm").click()
                    expect(second.locator(".preset-row")).to_have_count(count - 1)
                    second.locator("#preset-close").click()
                    expect(second.locator("#base_prompt")).to_have_value("picker draft")
                    second.locator("#save-button").click()
                    expect(second.locator("#save-status")).to_contain_text("저장 완료")
                    second.close()
                    # 브라우저 화면 폭과 독립적인 서버 OS별 종료 버튼 및 확인 절차.
                    expect(small.locator("#server-shutdown")).to_be_hidden()
                    phone = mobile.new_page()
                    status = client.get(ORIGIN + "/server/status").json()
                    phone.route("**/server/status", lambda route: route.fulfill(json={**status, "manual_shutdown": True}))
                    shutdowns = []
                    def accept_shutdown(route):
                        shutdowns.append(route.request.method)
                        route.fulfill(json={"message": "Server shutdown requested"})
                    phone.route("**/shutdown", accept_shutdown)
                    phone.goto(ORIGIN)
                    expect(phone.locator("#log-connection-status")).to_contain_text("실행 중")
                    phone.locator("#server-shutdown").click()
                    phone.locator("#action-cancel").click()
                    assert not shutdowns
                    phone.locator("#server-shutdown").click()
                    phone.locator("#action-confirm").click()
                    expect(phone.locator("#log-connection-status")).to_contain_text("종료 요청 완료")
                    assert shutdowns == ["POST"]
                    phone.close()
                    mobile.close()
                    desktop.close()
                    browser.close()
                try:
                    server.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    client.post(ORIGIN + "/shutdown", headers={"Origin": ORIGIN})
                    server.wait(timeout=10)
        finally:
            blocker.close()
            if server.poll() is None:
                server.terminate()
                server.wait(timeout=10)


if __name__ == "__main__":
    run()
