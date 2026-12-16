"""빌드용 Manager CSS 및 ES 모듈 URL의 동일 리비전 지정."""
import hashlib
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web"
HTML_ASSET = re.compile(r'((?:href|src)="/static/[^"?]+\.(?:css|js))(?:\?v=[^"]*)?(")')
MODULE_IMPORT = re.compile(r'(^[ \t]*(?:import|export)\s+(?:[^;\'"]*?\bfrom\s+)?["\']\.[^"\'?]+\.js)(?:\?v=[^"\']*)?(["\'])', re.M)
CSS_IMPORT = re.compile(r'(@import\s+(?:url\(\s*)?["\']\.[^"\'?]+\.css)(?:\?v=[^"\']*)?(["\'])')


def asset_pattern(path: Path) -> re.Pattern:
    """자산 종류에 따른 내부 참조 패턴."""
    pattern = {".html": HTML_ASSET, ".js": MODULE_IMPORT, ".css": CSS_IMPORT}[path.suffix]
    return pattern


def stamp(web: Path) -> str:
    """정적 소스 내용 기준 버전 생성 및 내부 참조 일괄 반영."""
    paths = [web / "index.html", *sorted(web.rglob("*.css")), *sorted(web.rglob("*.js"))]
    sources = {}
    digest = hashlib.sha256()
    for path in paths:
        source = path.read_text(encoding="utf-8")
        pattern = asset_pattern(path)
        source = pattern.sub(r"\1\2", source)
        sources[path] = source
        digest.update(path.relative_to(web).as_posix().encode())
        digest.update(b"\0")
        digest.update(source.encode())
        digest.update(b"\0")
    version = digest.hexdigest()[:16]
    for path, source in sources.items():
        pattern = asset_pattern(path)
        updated = pattern.sub(lambda match: f"{match[1]}?v={version}{match[2]}", source)
        path.write_text(updated, encoding="utf-8")
    return version


if __name__ == "__main__":
    print("Manager asset revision:", stamp(WEB))
