"""Manager 모듈의 계층 및 정적 컴포넌트 계약 검증."""
import re
import tempfile
import unittest
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit

from scripts.stamp_manager_assets import stamp

WEB = Path(__file__).resolve().parents[1] / "web"


# 프로젝트의 정적 ES 모듈 문법: 일반/여러 줄 import, side-effect import, 재수출.
IMPORTS = re.compile(r"""^[ \t]*(?:import|export)\s+(?:[^;'"]*?\bfrom\s+)?["']([^"']+)["']""", re.M)


class ManagerMarkup(HTMLParser):
    """HTML 선언을 실제 속성 단위로 수집."""
    def __init__(self) -> None:
        super().__init__()
        self.elements = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.elements.append((tag, dict(attrs)))


class FrontendArchitectureTests(unittest.TestCase):
    def test_module_graph(self) -> None:
        modules = {path.resolve() for path in WEB.rglob("*.js")}
        edges = {}
        for path in modules:
            source = path.read_text(encoding="utf-8")
            if path.parent.name == "components":
                self.assertNotRegex(source, r"\bfetch\s*\(", str(path))
            targets = []
            self.assertNotRegex(source, r"\bimport\s*\(", f"동적 import는 명시적 정적 의존성으로 선언: {path}")
            for specifier in IMPORTS.findall(source):
                self.assertTrue(specifier.startswith("."), (path, specifier))
                target = (path.parent / urlsplit(specifier).path).resolve()
                self.assertIn(target, modules)
                self.assertNotEqual(target, (WEB / "manager.js").resolve(), (path, target))
                if path.parent.name in {"core", "components"}:
                    self.assertNotEqual(target.parent.name, "features", (path, target))
                    self.assertNotEqual(target, (WEB / "manager.js").resolve())
                if path.parent.name == "core":
                    self.assertNotEqual(target.parent.name, "components", (path, target))
                targets.append(target)
            edges[path] = targets
        visiting, visited = set(), set()

        def visit(path: Path) -> None:
            self.assertNotIn(path, visiting, f"순환 참조: {path}")
            if path in visited:
                return
            visiting.add(path)
            for target in edges[path]:
                visit(target)
            visiting.remove(path)
            visited.add(path)

        for path in modules:
            visit(path)

    def test_import_patterns(self) -> None:
        source = 'import "./side.js";\nimport {\n  value\n} from "./multi.js";\nexport { value } from "./again.js";'
        self.assertEqual(IMPORTS.findall(source), ["./side.js", "./multi.js", "./again.js"])

    def test_asset_revision(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            html = root / "index.html"
            module = root / "manager.js"
            css = root / "style.css"
            child = root / "child.js"
            html.write_text('<link href="/static/style.css"><script src="/static/manager.js"></script>', encoding="utf-8")
            module.write_text('import { child } from "./child.js";', encoding="utf-8")
            child.write_text("export const child = 1;", encoding="utf-8")
            css.write_text('@import url("./child.css");', encoding="utf-8")
            (root / "child.css").write_text("body { margin: 0; }", encoding="utf-8")
            version = stamp(root)
            self.assertEqual(html.read_text(encoding="utf-8").count("?v=" + version), 2)
            self.assertIn("./child.js?v=" + version, module.read_text(encoding="utf-8"))
            self.assertIn("./child.css?v=" + version, css.read_text(encoding="utf-8"))
            self.assertEqual(stamp(root), version)
            child.write_text("export const child = 2;", encoding="utf-8")
            self.assertNotEqual(stamp(root), version)

    def test_templates_and_entrypoint(self) -> None:
        html = (WEB / "index.html").read_text(encoding="utf-8")
        markup = ManagerMarkup()
        markup.feed(html)
        for template in ("frame-heading-template", "field-template", "generation-fields-template", "weight-card-template", "cache-toolbar-template"):
            self.assertEqual(sum(tag == "template" and attrs.get("id") == template for tag, attrs in markup.elements), 1)
        self.assertEqual(sum("data-generation-fields" in attrs for _, attrs in markup.elements), 2)
        self.assertEqual(sum("data-cache-toolbar" in attrs for _, attrs in markup.elements), 2)
        for tag, attrs in markup.elements:
            if tag == "section":
                self.assertNotIn("settings-card", (attrs.get("class") or "").split())
            if "data-frame-heading" in attrs:
                self.assertFalse(attrs.get("class"), attrs)
                self.assertIn(attrs.get("data-frame-variant", "default"), ("default", "compact", "wrap"))
                self.assertIn(attrs.get("data-frame-spacing", "normal"), ("normal", "flush"))
            if tag == "button" and attrs.get("data-icon") == "delete":
                self.assertEqual(attrs.get("data-button"), "danger", attrs)
        self.assertTrue(any(tag == "script" and attrs.get("type") == "module" and
                            urlsplit(attrs.get("src", "")).path == "/static/manager.js"
                            for tag, attrs in markup.elements))
        manager = (WEB / "manager.js").read_text(encoding="utf-8")
        self.assertNotRegex(manager, r"(?m)^(?:let|var)\s")
        self.assertNotIn("new EventSource(", manager)


if __name__ == "__main__":
    unittest.main()
