"""빌드용 Manager CSS 및 ES 모듈 URL의 동일 리비전 지정."""
import hashlib
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web"
HTML_ASSET = re.compile(r'((?:href|src)="/static/[^"?]+\.(?:css|js))(?:\?v=[^"]*)?(")')
MODULE_IMPORT = re.compile(r'(^\s*import\s+.*?\s+from\s+["\']\.[^"\'?]+\.js)(?:\?v=[^"\']*)?(["\'])', re.M)


def stamp(web: Path) -> str:
    """정적 소스 내용 기준 버전 생성 및 내부 참조 일괄 반영."""
    paths = [web / "index.html", *sorted(web.rglob("*.css")), *sorted(web.rglob("*.js"))]
    sources = {}
    digest = hashlib.sha256()
    for path in paths:
        source = path.read_text(encoding="utf-8")
        pattern = HTML_ASSET if path.suffix == ".html" else MODULE_IMPORT
        source = pattern.sub(r"\1\2", source)
        sources[path] = source
        digest.update(path.relative_to(web).as_posix().encode())
        digest.update(b"\0")
        digest.update(source.encode())
        digest.update(b"\0")
    version = digest.hexdigest()[:16]
    for path, source in sources.items():
        if path.suffix == ".css":
            continue
        pattern = HTML_ASSET if path.suffix == ".html" else MODULE_IMPORT
        updated = pattern.sub(lambda match: f"{match[1]}?v={version}{match[2]}", source)
        path.write_text(updated, encoding="utf-8")
    return version


if __name__ == "__main__":
    print("Manager asset revision:", stamp(WEB))
