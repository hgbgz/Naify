"""NovelAI 요청 없이 생성·재생성·SSE 상태 전환의 브라우저 회귀 검증."""
import base64
from io import BytesIO

from PIL import Image
from playwright.sync_api import Browser, Page, expect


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
        assert not errors, errors
        print("PASS: mocked multi-generation, stale preview, regeneration tab change, SSE disconnect and reconnect")
    finally:
        context.close()
