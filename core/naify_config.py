"""이미지 생성, 캐시, 프리셋 및 인증 설정 모델과 파일 관리."""

import json
from pathlib import Path
from typing import Any, Literal, Self
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from core.naify_file_io import write_bytes_atomically
from core.naify_paths import CONFIG_PATH, SECRETS_PATH

MIN_RESOLUTION = 512
MAX_RESOLUTION = 3008
RESOLUTION_STEP = 64
MAX_RESOLUTION_SUM = 3520
ResolutionPriority = Literal["width", "height"]


class NaifySecrets(BaseModel):
    """NovelAI 인증 정보."""
    nai_api_key: str = ""


class GenerationPrompt(BaseModel):
    """기본 및 네거티브 프롬프트 설정."""

    model_config = ConfigDict(
        validate_default=True,
        validate_assignment=True
    )

    base_prompt: str = ""
    negative_prompt: str = ""
    url_prompt_weight_enabled: bool = False
    url_prompt_weight: float = Field(default=1.0, ge=0.0, le=10.0, multiple_of=0.1)
    url_character_weight: float = Field(default=1.0, ge=0.0, le=10.0, multiple_of=0.1)


class GenerationConfig(BaseModel):
    """NovelAI 이미지 생성 옵션 및 자동 보정 규칙."""

    model_config = ConfigDict(
        validate_default=True,
        validate_assignment=True
    )

    model: str = "nai-diffusion-4-5-full"
    width: int = 1216
    height: int = 832
    steps: int = 28
    prompt_guidance: float = 7
    sampler: str = "k_euler_ancestral"
    prompt_guidance_rescale: float = 0.4
    noise_schedule: str = "karras"

    @field_validator("width", "height")
    @classmethod
    def normalize_resolution(cls, value: int) -> int:
        """해상도를 허용 범위 및 64픽셀 단위로 보정."""
        rounded_value = ((value + RESOLUTION_STEP // 2) // RESOLUTION_STEP) * RESOLUTION_STEP
        normalized_value = min(MAX_RESOLUTION, max(MIN_RESOLUTION, rounded_value))

        return normalized_value

    def fit_resolution(self, preferred: ResolutionPriority = "height") -> None:
        """마지막 변경 변을 보존하는 해상도 합계 보정."""
        if self.width + self.height <= MAX_RESOLUTION_SUM:
            return
        if preferred == "width":
            self.height = MAX_RESOLUTION_SUM - self.width
        else:
            self.width = MAX_RESOLUTION_SUM - self.height

    @field_validator("steps")
    @classmethod
    def normalize_step_count(cls, value: int) -> int:
        """생성 단계 범위 보정."""
        normalized_value = min(50, max(1, value))

        return normalized_value

    @field_validator("prompt_guidance")
    @classmethod
    def normalize_prompt_guidance(cls, value: float) -> float:
        """프롬프트 가이던스 범위 보정."""
        normalized_value = min(10, max(0, value))

        return normalized_value

    @field_validator("prompt_guidance_rescale")
    @classmethod
    def normalize_prompt_guidance_rescale(cls, value: float) -> float:
        """가이던스 리스케일 범위 보정."""
        normalized_value = min(1, max(0, value))

        return normalized_value


class CacheConfig(BaseModel):
    """공통 캐시 용량 및 WebP 품질 설정."""

    model_config = ConfigDict(
        validate_default=True,
        validate_assignment=True
    )

    max_cache_size: int = Field(
        default=100 * 1024 * 1024,
        gt=0
    )

    webp_quality: int = Field(
        default=90,
        ge=1,
        le=100
    )


    test_webp_quality: int = Field(
        default=90,
        ge=1,
        le=100
    )


class NaifyConfig(BaseModel):
    """현재 이미지 생성, 프롬프트 및 캐시 설정."""
    generation: GenerationConfig = Field(default_factory=GenerationConfig)
    prompt: GenerationPrompt = Field(default_factory=GenerationPrompt)
    cache: CacheConfig = Field(default_factory=CacheConfig)


class PresetConfig(BaseModel):
    """프리셋별 생성 및 프롬프트 설정."""
    generation: GenerationConfig = Field(default_factory=GenerationConfig)
    prompt: GenerationPrompt = Field(default_factory=GenerationPrompt)


class NaifyConfigStore(BaseModel):
    """활성 프리셋 및 공통 캐시 설정 저장소."""
    active_preset: str = "default"
    presets: dict[str, PresetConfig] = Field(default_factory=lambda: {"default": PresetConfig()})
    cache: CacheConfig = Field(default_factory=CacheConfig)

    @model_validator(mode="before")
    @classmethod
    def migrate_legacy_config(cls, value: Any) -> Any:
        """이전 단일 설정 파일의 기본 프리셋 구조 변환."""
        migrated_config = value
        if isinstance(value, dict) and "presets" not in value:
            # 명시적인 구형 구조만 변환. 불명확한 파일의 기본값 덮어쓰기 방지.
            groups = {
                "generation": set(GenerationConfig.model_fields) | {"seed"},
                "prompt": set(GenerationPrompt.model_fields),
                "cache": set(CacheConfig.model_fields) | {"max_images"},
            }
            recognized = any(
                isinstance(value.get(key), dict) and fields.intersection(value[key])
                for key, fields in groups.items()
            )
            if value and (not recognized or set(value).difference(groups)):
                raise ValueError("Unrecognized legacy configuration")
            migrated_config = {
                "active_preset": "default",
                "presets": {"default": {
                    "generation": value.get("generation", {}),
                    "prompt": value.get("prompt", {})
                }},
                "cache": value.get("cache", {})
            }

        return migrated_config

    @model_validator(mode="after")
    def validate_active_preset(self) -> Self:
        """활성 프리셋 존재 여부 검증 및 해상도 보정."""
        if not self.presets or self.active_preset not in self.presets:
            raise ValueError("Active preset must exist")
        for preset in self.presets.values():
            preset.generation.fit_resolution()
        validated_store = self
        return validated_store

    def active_config(self) -> NaifyConfig:
        """현재 활성 프리셋과 공통 캐시 설정의 독립 복사본 반환."""
        preset = self.presets[self.active_preset]
        config = NaifyConfig(
            generation=preset.generation.model_copy(deep=True),
            prompt=preset.prompt.model_copy(deep=True),
            cache=self.cache.model_copy(deep=True)
        )

        return config

    def update_active(self, config: NaifyConfig) -> None:
        """활성 프리셋 및 공통 캐시 설정 갱신."""
        self.presets[self.active_preset] = PresetConfig(
            generation=config.generation.model_copy(deep=True),
            prompt=config.prompt.model_copy(deep=True)
        )
        self.cache = config.cache.model_copy(deep=True)


def save_json_atomically(path: Path, content: str) -> None:
    """UTF-8 JSON 파일의 원자적 저장."""
    write_bytes_atomically(path, content.encode("utf-8"))


def save_config(naify_config: NaifyConfig) -> None:
    """현재 활성 프리셋을 갱신하는 호환 저장 함수."""
    store = load_config_store()
    store.update_active(naify_config)
    save_config_store(store)


def save_config_store(store: NaifyConfigStore) -> None:
    """전체 프리셋 및 캐시 설정 저장."""
    save_json_atomically(CONFIG_PATH, store.model_dump_json(indent=4))


def load_config_store() -> NaifyConfigStore:
    """설정 파일 읽기 및 이전 스키마 마이그레이션."""
    if not CONFIG_PATH.exists():
        store = NaifyConfigStore()
        save_config_store(store)
        return store

    original = CONFIG_PATH.read_bytes()
    raw_data = json.loads(original.decode("utf-8-sig"))
    if not isinstance(raw_data, dict) or not raw_data:
        raise ValueError("Missing configuration")
    if "presets" in raw_data and "active_preset" not in raw_data:
        raise ValueError("Missing active preset")
    store = NaifyConfigStore.model_validate(raw_data)
    if "presets" not in raw_data or "max_images" in raw_data.get("cache", {}):
        # 검증 후 원본 보존. 백업 실패 시 변환 중단.
        backup = CONFIG_PATH.with_suffix(".json.bak")
        if backup.exists() and backup.read_bytes() != original:
            backup = CONFIG_PATH.with_suffix(f".{uuid4().hex}.json.bak")
        write_bytes_atomically(backup, original)
        save_config_store(store)
    return store


def load_config() -> NaifyConfig:
    """활성 프리셋 설정을 읽는 호환 조회 함수."""
    config = load_config_store().active_config()

    return config


def save_secrets(naify_secrets: NaifySecrets) -> None:
    """NovelAI 인증 정보 저장."""
    save_json_atomically(SECRETS_PATH, naify_secrets.model_dump_json(indent=4))


def load_secrets() -> NaifySecrets:
    """인증 정보 조회 및 최초 실행 시 기본 파일 생성."""

    if not SECRETS_PATH.exists():
        naify_secrets = NaifySecrets()
        save_secrets(naify_secrets)
        return naify_secrets

    with open(SECRETS_PATH, "r", encoding="utf-8") as json_file:
        secrets_json: str = json_file.read()

    naify_secrets = NaifySecrets.model_validate_json(secrets_json)

    return naify_secrets
