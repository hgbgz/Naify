"""NovelAI 요청 없이 생성·재생성·SSE 상태 전환의 브라우저 회귀 검증."""
import base64
from io import BytesIO

from PIL import Image
from playwright.sync_api import Browser, Page, expect

from browser_image_viewer import open_thumbnail


MOCK = """
(() => {
    const originalFetch = window.fetch.bind(window);
    const pending = [];
    let stream;
    class MockEventSource extends EventTarget {
        static CONNECTING = 0;
        static OPEN = 1;
        static CLOSED = 2;
        constructor() { super(); this.readyState = 0; stream = this; }
        close() { this.readyState = 2; }
    }
    window.EventSource = MockEventSource;
    window.fetch = (input, init) => {
        const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
        if (path === "/test/generate" || path.startsWith("/generation/preview/") ||
            (path.startsWith("/cache/image/") && path.includes("/regenerate/"))) {
            return new Promise(resolve => pending.push({path, body: init?.body ? JSON.parse(init.body) : null, resolve}));
        }
        return originalFetch(input, init);
    };
    window.generationMock = {
        get ready() { return !!stream; },
        open() { stream.readyState = 1; stream.onopen?.(new Event("open")); },
        log(instance, lastEventId, message) {
            stream.dispatchEvent(new MessageEvent("instance", {data: instance}));
            stream.onmessage(new MessageEvent("message", {data: JSON.stringify(message), lastEventId}));
        },
        disconnect() { stream.readyState = 0; stream.onerror?.(new Event("error")); },
        snapshot(active, waiting = [], revision = 0) {
            stream.dispatchEvent(new MessageEvent("queue", {data: JSON.stringify({
                active, waiting, count: waiting.length, cache_revision: revision
            })}));
        },
        requests() { return pending.map(({path, body}) => ({path, body})); },
        complete(index, encoded, imageId = null) {
            const body = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
            const headers = {"Content-Type": "image/png"};
            if (imageId) headers["X-Naify-Image-Id"] = imageId;
            pending[index].resolve(new Response(body, {status: 200, headers}));
        }
    };
})();
"""


def image_bytes(width: int, height: int) -> str:
    """서로 구분되는 모의 이미지 생성."""
    output = BytesIO()
    Image.new("RGB", (width, height), "white").save(output, "PNG")
    encoded = base64.b64encode(output.getvalue()).decode("ascii")
    return encoded


def active(image_id: str, token: str | None = None, revision: int = 0) -> dict:
    """서버 대기열과 같은 형태의 활성 작업."""
    value = {"id": image_id, "started_at": 100.0, "progress": 30,
             "stage": "streaming", "preview_revision": revision, "test_token": token}
    return value


def wait_request(page: Page, path: str, count: int = 1) -> list:
    """지연된 모의 요청 등록 확인."""
    page.wait_for_function("""([path, count]) =>
        generationMock.requests().filter(r => r.path === path).length >= count""", arg=[path, count])
    result = page.evaluate("generationMock.requests()")
    return result


def verify_generation_ui(browser: Browser, origin: str) -> None:
    """서버 응답 순서 변경 및 연결 복구에서 최신 작업만 표시되는지 검증."""
    context = browser.new_context(viewport={"width": 1280, "height": 900})
    try:
        context.add_init_script(MOCK)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin)
        page.wait_for_function("generationMock.ready")
        page.evaluate("generationMock.open(); generationMock.snapshot(null)")
        # 튜토리얼 조회 완료 후 기존 서버에서 기록된 방문 상태 사용.
        expect(page.locator("#tutorial-dialog")).not_to_be_visible()
        page.evaluate("""generationMock.log("one", "90", "old");
            generationMock.log("one", "90", "duplicate")""")
        output = page.locator("#server-log-output")
        expect(output).to_have_text("old")
        page.evaluate('generationMock.log("two", "1", "new")')
        expect(output).to_have_text("new")
        page.locator("#tab-test").click()
        generate = page.locator("#test-generate")
        expect(generate).to_be_enabled()
        page.locator("#test-prompt").fill("test fixture")
        generate.click()
        requests = wait_request(page, "/test/generate")
        first = requests[0]["body"]["token"]
        expect(generate).to_have_text("테스트 생성 추가")
        generate.click()
        requests = wait_request(page, "/test/generate", 2)
        second = requests[1]["body"]["token"]
        assert first != second
        page.evaluate("a => generationMock.snapshot(a)", active("a" * 64, first, 1))
        wait_request(page, "/generation/preview/1")
        page.evaluate("a => generationMock.snapshot(a)", active("b" * 64, second, 2))
        wait_request(page, "/generation/preview/2")
        # 두 번째 작업의 프리뷰와 최종 결과를 먼저 완료하고 첫 번째 지연 응답 무시 확인.
        page.evaluate("args => generationMock.complete(...args)", [3, image_bytes(19, 13)])
        page.wait_for_function("document.getElementById('test-result-image').naturalWidth === 19")
        page.evaluate("args => generationMock.complete(...args)", [1, image_bytes(23, 17), "b" * 64])
        page.wait_for_function("document.getElementById('test-result-image').naturalWidth === 23")
        page.evaluate("args => generationMock.complete(...args)", [2, image_bytes(11, 7)])
        page.evaluate("args => generationMock.complete(...args)", [0, image_bytes(31, 21), "a" * 64])
        expect(generate).to_have_text("테스트 생성")
        assert page.locator("#test-result-image").evaluate("img => img.naturalWidth") == 23
        page.evaluate("generationMock.snapshot(null, [], 1)")
        # 실제 캐시 썸네일의 재생성 버튼 조작 및 탭 전환.
        page.locator("#tab-cache").click()
        card = page.locator("#cache-gallery figure[data-image-id='" + "b" * 64 + "']")
        if card.count() == 0:
            expect(card).to_be_attached()
        card.scroll_into_view_if_needed()
        regenerate = card.locator("[data-cache-action=original]")
        expect(regenerate).to_be_enabled()
        regenerate.click()
        path = "/cache/image/" + "b" * 64 + "/regenerate/original"
        wait_request(page, path)
        page.evaluate("a => generationMock.snapshot(a)", active("b" * 64, revision=3))
        wait_request(page, "/generation/preview/3")
        expect(page.locator(".live-generation-card")).to_be_visible()
        page.locator("#tab-logs").click()
        page.evaluate("args => generationMock.complete(...args)", [5, image_bytes(29, 19)])
        expect(page.locator(".live-generation-card")).to_have_count(0)
        page.locator("#tab-cache").click()
        expect(page.locator(".live-generation-card")).to_be_visible()
        page.evaluate("generationMock.disconnect()")
        expect(page.locator(".live-generation-card")).to_have_count(0)
        expect(page.locator("#log-connection-status")).to_contain_text("재연결")
        page.locator("#tab-test").click()
        expect(generate).to_be_disabled()
        page.evaluate("generationMock.open(); generationMock.snapshot(null, [], 2)")
        expect(generate).to_be_enabled()
        page.evaluate("args => generationMock.complete(...args)", [4, image_bytes(29, 19)])
        page.locator("#tab-cache").click()
        expect(page.locator(".live-generation-card")).to_have_count(0)
        # 잘못된 프리뷰는 이전 정상 이미지 유지, 동일 리비전 재조회 가능.
        page.locator("#tab-test").click()
        start = len(page.evaluate("generationMock.requests()"))
        generate.click()
        wait_request(page, "/test/generate", 3)
        token = page.evaluate("generationMock.requests()")[start]["body"]["token"]
        page.evaluate("a => generationMock.snapshot(a)", active("b" * 64, token, 4))
        wait_request(page, "/generation/preview/4")
        page.evaluate("args => generationMock.complete(...args)", [start + 1, image_bytes(41, 29)])
        page.wait_for_function("document.getElementById('test-result-image').naturalWidth === 41")
        current = active("b" * 64, token, 5)
        page.evaluate("a => generationMock.snapshot(a)", current)
        wait_request(page, "/generation/preview/5")
        page.evaluate("args => generationMock.complete(...args)", [start + 2, base64.b64encode(b"not an image").decode("ascii")])
        page.wait_for_function("""a => {
            generationMock.snapshot(a);
            return generationMock.requests().filter(r => r.path === "/generation/preview/5").length >= 2;
        }""", arg=current)
        assert page.locator("#test-result-image").evaluate("img => img.naturalWidth") == 41
        page.evaluate("args => generationMock.complete(...args)", [start + 3, image_bytes(43, 29)])
        page.wait_for_function("document.getElementById('test-result-image').naturalWidth === 43")
        page.evaluate("args => generationMock.complete(...args)", [start, image_bytes(47, 31), "b" * 64])
        expect(generate).to_have_text("테스트 생성")
        page.wait_for_function("document.getElementById('test-result-image').naturalWidth === 47")
        page.evaluate("generationMock.snapshot(null, [], 3)")
        verify_test_detail_actions(page)
        verify_detail_deletion_navigation(page)
        assert not errors, errors
        print("PASS: mocked multi-generation, invalid preview recovery, stale preview, regeneration tab change, SSE disconnect and reconnect")
    finally:
        context.close()


def verify_test_detail_actions(page: Page) -> None:
    """필터 외 결과 및 지연 상세 조작, 삭제 성공 후 조회 실패의 독립 검증."""
    gallery = page.locator("#test-cache-gallery")
    result = page.locator("#test-result-open")
    expect(result).to_be_enabled()
    page.locator("#test-cache-filter-favorite").click()
    expect(gallery.locator("figure[data-test-image-id]")).to_have_count(1)
    result.click()
    dialog = page.locator("#test-image-dialog")
    expect(dialog).to_be_visible()
    expect(page.locator("#test-cache-filter-all")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#test-image-position")).not_to_have_text("—")
    selected = page.locator("#test-image-preview")
    original_url = selected.get_attribute("src")
    assert "/test-cache/image/" + "b" * 64 in original_url
    next_image = dialog.get_by_role("button", name="다음 이미지")
    metadata = []
    config = page.request.get(page.url.rstrip("/") + "/config").json()
    response = {"available": True, "metadata": {"generation": config["generation"],
                "prompt_settings": config["prompt"], "prompt": "restored fixture",
                "char1": "", "char2": "", "char3": ""}}
    metadata_pattern = "**/test-cache/image/" + "b" * 64 + "/metadata"
    page.route(metadata_pattern, lambda route: metadata.append(route))
    page.locator("#test-image-restore").click()
    page.wait_for_function("document.getElementById('test-image-restore').disabled")
    next_image.click()
    expect(selected).not_to_have_attribute("src", original_url)
    assert metadata
    metadata.pop().fulfill(json=response)
    expect(page.locator("#test-prompt")).to_have_value("restored fixture")
    expect(dialog).to_be_visible()
    expect(page.locator("#test-image-restore")).to_be_enabled()
    page.unroute(metadata_pattern)
    page.locator("#test-image-close").click()
    # 실제 파일을 삭제하지 않고 삭제 응답과 목록 조회 실패를 지연 재현.
    result.click()
    expect(selected).to_have_attribute("src", original_url)
    deletes = []
    fail_status = [False]
    delete_pattern = "**/test-cache/image/" + "b" * 64
    def delay_delete(route):
        if route.request.method == "DELETE":
            deletes.append(route)
        else:
            route.continue_()
    def status_route(route):
        if fail_status[0]:
            route.fulfill(status=503, json={"detail": "fixture unavailable"})
        else:
            route.continue_()
    page.route(delete_pattern, delay_delete)
    page.route("**/test-cache/status", status_route)
    page.locator("#test-image-delete").click()
    next_image.click()
    expect(selected).not_to_have_attribute("src", original_url)
    assert deletes
    fail_status[0] = True
    deletes.pop().fulfill(json={"deleted_count": 1})
    expect(page.locator("#test-cache-action-status")).to_contain_text("목록 갱신 실패")
    expect(page.locator("#test-cache-action-status")).to_have_class("status-warning")
    expect(gallery.locator("figure[data-test-image-id='" + "b" * 64 + "']")).to_have_count(0)
    expect(dialog).to_be_visible()
    expect(page.locator("#test-cache-meter")).not_to_have_attribute("aria-valuenow", "0")
    assert page.locator("#test-cache-meter").get_attribute("aria-valuenow") is None
    page.locator("#test-image-close").click()
    page.unroute(delete_pattern)
    page.unroute("**/test-cache/status")
    page.locator("#test-cache-refresh").click()
    expect(result).to_be_enabled()
    # 외부 삭제 목록 응답에서 상세창 경고와 조작 비활성 상태 검증.
    result.click()
    expect(dialog).to_be_visible()
    def remove_selected(route):
        data = route.fetch().json()
        data["images"] = [image for image in data["images"] if image["id"] != "b" * 64]
        route.fulfill(json=data)
    page.route("**/test-cache/status", remove_selected)
    page.evaluate("generationMock.snapshot(null, [], 4)")
    expect(page.locator("#test-image-status")).to_have_text("캐시에 이미지가 없습니다.")
    expect(page.locator("#test-image-status")).to_have_class("status-warning")
    for action in ("restore", "delete", "favorite"):
        expect(page.locator("#test-image-" + action)).to_be_disabled()
    page.locator("#test-image-close").click()
    page.unroute("**/test-cache/status")
    print("PASS: result outside favorite filter, delayed restore/delete, failed refresh and external deletion")


def verify_detail_deletion_navigation(page: Page) -> None:
    """일반·테스트 상세의 다음·이전·마지막 삭제와 실패 시 선택 유지 검증."""
    for tab, prefix, dialog_id, position_id, preview_id, delete_id, status_id, refresh_id, attr in (
        ("cache", "cache", "image-dialog", "image-position", "image-dialog-preview", "image-delete",
         "image-dialog-status", "refresh-cache", "data-image-id"),
        ("test", "test-cache", "test-image-dialog", "test-image-position", "test-image-preview", "test-image-delete",
         "test-image-status", "test-cache-refresh", "data-test-image-id"),
    ):
        origin = page.url.rstrip("/")
        # 실제 Manager와 동일한 테스트 캐시 조회 헤더 및 HTTP 계약 확인.
        headers = {"X-Naify-Action": "read-test-cache"} if tab == "test" else {}
        status_response = page.request.get(origin + "/" + prefix + "/status", headers=headers)
        assert status_response.ok, f"{prefix} status: HTTP {status_response.status} {status_response.text()}"
        response = status_response.json()
        assert isinstance(response.get("images"), list), f"{prefix} status: missing image list"
        images = [dict(image, favorite=False) for image in response["images"] if not image.get("favorite")][:3]
        assert len(images) == 3
        # 정렬 순서 고정, 실제 이미지 파일에는 변경 없음.
        for index, image in enumerate(images):
            image["modified_at"] = 1000 - index
        ids = [image["id"] for image in images]
        failed = [True]

        def status_route(route):
            route.fulfill(json={**response, "images": images, "image_count": len(images),
                                "cache_size": sum(image.get("size", 0) for image in images)})

        def delete_route(route):
            if route.request.method != "DELETE":
                route.continue_()
                return
            if failed[0]:
                route.fulfill(status=503, json={"detail": "fixture unavailable"})
                return
            image_id = route.request.url.rsplit("/", 1)[-1]
            images[:] = [image for image in images if image["id"] != image_id]
            route.fulfill(json={"deleted_count": 1})

        status_pattern = "**/" + prefix + "/status"
        delete_pattern = "**/" + prefix + "/image/*"
        page.route(status_pattern, status_route)
        page.route(delete_pattern, delete_route)
        try:
            page.locator("#tab-" + tab).click()
            page.locator("#" + prefix + "-filter-all").click()
            if tab == "cache":
                page.locator("#cache-sort").select_option("newest")
            page.locator("#" + refresh_id).click()
            cards = page.locator("#" + prefix + "-gallery figure[" + attr + "]")
            expect(cards).to_have_count(3)
            expect(cards.first).to_have_attribute(attr, ids[0])
            cards.first.scroll_into_view_if_needed()
            open_thumbnail(cards.first)
            dialog = page.locator("#" + dialog_id)
            position = page.locator("#" + position_id)
            preview = page.locator("#" + preview_id)
            remove = page.locator("#" + delete_id)
            expect(position).to_have_text("1 / 3")
            original_url = preview.get_attribute("src")
            expect(remove).to_be_enabled()
            remove.click()
            expect(page.locator("#" + status_id)).to_contain_text("삭제 결과 확인 실패")
            expect(remove).to_be_enabled()
            expect(dialog).to_be_visible()
            expect(preview).to_have_attribute("src", original_url)
            failed[0] = False
            remove.click()
            expect(position).to_have_text("1 / 2")
            assert ids[1] in preview.get_attribute("src")
            expect(dialog).to_be_visible()
            dialog.get_by_role("button", name="다음 이미지").click()
            expect(position).to_have_text("2 / 2")
            assert ids[2] in preview.get_attribute("src")
            expect(remove).to_be_enabled()
            remove.click()
            expect(position).to_have_text("1 / 1")
            assert ids[1] in preview.get_attribute("src")
            expect(dialog).to_be_visible()
            expect(remove).to_be_enabled()
            remove.click()
            expect(dialog).not_to_be_visible()
            expect(cards).to_have_count(0)
        finally:
            page.unroute(status_pattern)
            page.unroute(delete_pattern)
            page.locator("#" + refresh_id).click()
    print("PASS: shared detail deletion next, previous, empty and failure navigation")
