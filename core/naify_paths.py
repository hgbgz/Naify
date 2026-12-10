"""운영체제 및 패키징 환경에 따른 데이터와 리소스 경로 관리."""

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Final


def is_development_build() -> bool:
    """패키지에 내장된 채널로 개발 실행 환경 구분."""
    if not getattr(sys, "frozen", False):
        return False
    try:
        info = json.loads((Path(sys._MEIPASS) / "build-info.json").read_text(encoding="utf-8-sig"))
        return info.get("channel") == "development"
    except (OSError, ValueError, TypeError, AttributeError):
        return False


def is_development_source() -> bool:
    """소스 실행 시 현재 Git 브랜치로 개발 표시 판별."""
    if getattr(sys, "frozen", False):
        return False
    try:
        result = subprocess.run(
            ["git", "symbolic-ref", "--quiet", "--short", "HEAD"],
            cwd=Path(__file__).resolve().parent.parent,
            capture_output=True, text=True, timeout=2, check=False
        )
        return result.returncode == 0 and result.stdout.strip() == "regression-check"
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return False


DEVELOPMENT_BUILD: Final[bool] = is_development_build()
DEVELOPMENT_SOURCE: Final[bool] = is_development_source()


def get_data_dir() -> Path:
    """운영체제별 사용자 데이터 디렉터리 반환."""
    if os.name == "nt":
        data_dir = Path(os.environ["LOCALAPPDATA"]) / ("Naify-dev" if DEVELOPMENT_BUILD else "Naify")
    else:
        data_dir = Path.home() / ".local" / "share" / ("naify-dev" if DEVELOPMENT_BUILD else "naify")

    return data_dir


def get_resource_dir() -> Path:
    """일반 Python 및 PyInstaller 실행 환경의 리소스 경로 반환."""
    if getattr(sys, "frozen", False):
        resource_dir = Path(getattr(sys, "_MEIPASS"))
    else:
        resource_dir = Path(__file__).resolve().parent.parent

    return resource_dir


def ensure_data_dirs() -> None:
    """사용자 데이터 및 캐시 디렉터리 생성."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)


DATA_DIR: Final[Path] = get_data_dir()
CONFIG_PATH: Final[Path] = DATA_DIR / "config.json"
SECRETS_PATH: Final[Path] = DATA_DIR / "secrets.json"
CACHE_DIR: Final[Path] = DATA_DIR / "cache"
TEST_CACHE_DIR: Final[Path] = DATA_DIR / "test_cache"
RESOURCE_DIR: Final[Path] = get_resource_dir()
WEB_DIR: Final[Path] = RESOURCE_DIR / "web"
