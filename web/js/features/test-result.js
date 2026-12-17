import { getInput } from "../core/utils.js";
import { decodeImageBlob } from "../components/image-resource.js";

/** 테스트 결과 이미지, 객체 URL과 표시 해상도의 소유자. */
export function createTestResult(hooks) {
    let testResultUrl = null;
    let testResultImageId = null;
    let testResultResolution = null;
    let displayVersion = 0;
    /** 결과 영역의 종횡비 및 최대 높이 제한에 사용할 비율 설정. */
    function setTestPreviewRatio(width, height) {
        if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
        const preview = getInput("test-result-card").querySelector(".test-result-preview");
        preview.style.setProperty("--test-preview-ratio", String(width / height));
    }
    
    /** 이전 이미지 URL 해제 및 최신 결과 표시. */
    async function setTestResult(blob, imageId = null, isCurrent = () => true) {
        const version = ++displayVersion;
        const url = blob === null ? null : await decodeImageBlob(blob);
        if (version !== displayVersion || !isCurrent()) {
            if (url !== null) URL.revokeObjectURL(url);
            return;
        }
        const image = getInput("test-result-image");
        const open = getInput("test-result-open");
        open.hidden = true;
        image.removeAttribute("src");
        if (testResultUrl !== null) URL.revokeObjectURL(testResultUrl);
        testResultUrl = url;
        testResultImageId = imageId;
        if (testResultUrl !== null) image.src = testResultUrl;
        open.hidden = testResultUrl === null;
        getInput("test-result-empty").hidden = testResultUrl !== null;
        hooks.onChange();
    }
    
    function bind() {
        getInput("test-result-image").addEventListener("load", () => {
            const image = getInput("test-result-image");
            if (testResultImageId === null || image.src !== testResultUrl || !image.naturalWidth || !image.naturalHeight) return;
            testResultResolution = {width: image.naturalWidth, height: image.naturalHeight};
            setTestPreviewRatio(image.naturalWidth, image.naturalHeight);
        });
    }
    function setResolution(width, height) {
        testResultResolution = {width, height};
        setTestPreviewRatio(width, height);
    }
    return Object.freeze({
        bind, set: setTestResult, setRatio: setTestPreviewRatio, setResolution,
        clearResolution: () => { testResultResolution = null; },
        get imageId() { return testResultImageId; },
        get hasResolution() { return testResultResolution !== null; }
    });
}
