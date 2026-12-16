"""Manager 모듈의 계층 및 정적 컴포넌트 계약 검증."""
import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web"


class FrontendArchitectureTests(unittest.TestCase):
    def test_module_graph(self) -> None:
        modules = {path.resolve() for path in WEB.rglob("*.js")}
        edges = {}
        for path in modules:
            source = path.read_text(encoding="utf-8")
            targets = []
            for specifier in re.findall(r"""^\s*import\s+.*?\s+from\s+["']([^"']+)["']""", source, re.M):
                self.assertTrue(specifier.startswith("."), (path, specifier))
                target = (path.parent / specifier).resolve()
                self.assertIn(target, modules)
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

    def test_templates_and_entrypoint(self) -> None:
        html = (WEB / "index.html").read_text(encoding="utf-8")
        for template in ("frame-heading-template", "field-template", "generation-fields-template", "weight-card-template"):
            self.assertEqual(html.count(f'<template id="{template}"'), 1)
        self.assertEqual(html.count("data-generation-fields"), 2)
        for classes in re.findall(r'<section[^>]*class="([^"]*)"', html):
            self.assertNotIn("settings-card", classes.split())
        self.assertIn('type="module" src="/static/manager.js', html)
        manager = (WEB / "manager.js").read_text(encoding="utf-8")
        self.assertNotRegex(manager, r"(?m)^let\s")
        self.assertNotIn("new EventSource(", manager)


if __name__ == "__main__":
    unittest.main()
