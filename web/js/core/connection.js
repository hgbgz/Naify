/** SSE 연결, 타임아웃 및 페이지 생명주기의 소유자. DOM 조작 없음. */
export class Connection {
    #stream = null;
    #tabId = null;
    #timeout = null;
    #unavailable = false;
    #hooks;
    constructor(hooks) {
        this.#hooks = hooks;
    }
    close() {
        clearTimeout(this.#timeout);
        this.#timeout = null;
        this.#stream?.close();
        this.#stream = null;
    }
    connect() {
        if (this.#hooks.restarting()) return;
        this.close();
        this.#unavailable = false;
        this.#hooks.onStatus("connecting");
        this.#tabId = crypto.randomUUID();
        const stream = new EventSource("/logs/stream?tab=" + this.#tabId);
        this.#stream = stream;
        stream.onopen = () => {
            if (this.#stream !== stream) return;
            clearTimeout(this.#timeout);
            this.#timeout = null;
            this.#unavailable = false;
            this.#hooks.onStatus("open");
            this.#hooks.onOpen();
        };
        stream.addEventListener("instance", event => {
            if (this.#stream === stream) this.#hooks.onInstance(event.data);
        });
        stream.onmessage = event => {
            if (this.#stream === stream) this.#hooks.onLog(event);
        };
        stream.addEventListener("queue", event => {
            if (this.#stream === stream) this.#hooks.onQueue(event);
        });
        stream.onerror = () => {
            if (this.#stream !== stream) return;
            if (stream.readyState === EventSource.CLOSED) {
                clearTimeout(this.#timeout);
                this.#timeout = null;
                this.#unavailable = true;
                this.#hooks.onStatus("unavailable");
            } else if (this.#timeout === null && !this.#unavailable) {
                this.#hooks.onStatus("retrying");
                this.#timeout = setTimeout(() => {
                    this.#timeout = null;
                    if (this.#stream !== stream) return;
                    this.#unavailable = true;
                    this.#hooks.onStatus("unavailable");
                }, 10000);
            }
            this.#hooks.onDisconnect();
        };
    }
    bind() {
        window.addEventListener("pagehide", () => {
            if (this.#stream && !this.#hooks.restarting()) {
                navigator.sendBeacon("/manager/closed?tab=" + this.#tabId, "");
            }
            this.close();
            this.#hooks.onPageHide();
        });
        window.addEventListener("pageshow", event => {
            if (event.persisted) {
                this.#hooks.onPageShow();
                this.connect();
            }
        });
    }
}
