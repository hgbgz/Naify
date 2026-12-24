"""NovelAI 원본 이미지의 생성 메타데이터만 읽는 독립 파서."""

import gzip
import json
import math
import struct
import zlib
from io import BytesIO
from typing import Any

from PIL import Image
from PIL.ExifTags import Base, IFD

from core.naify_config import GenerationConfig

MAX_IMAGE_BYTES = 32 * 1024 * 1024
MAX_IMAGE_PIXELS = 25_000_000
MAX_METADATA_BYTES = 1024 * 1024
STEALTH_MAGIC = b"stealth_pngcomp"

# NovelAI Source의 확인된 모델 리비전과 현재 Manager의 지원 모델.
SOURCE_MODELS = {
    "NovelAI Diffusion V4.5 4BDE2A90": "nai-diffusion-4-5-full",
    "NovelAI Diffusion V4.5 C02D4F98": "nai-diffusion-4-5-curated",
    "NovelAI Diffusion V5 0ADF9AB7": "nai-diffusion-5-full",
    "NovelAI Diffusion V5 DB276663": "nai-diffusion-5-curated",
}
SAMPLERS = {
    "k_euler_ancestral", "k_euler", "k_dpmpp_2s_ancestral",
    "k_dpmpp_2m_sde", "k_dpmpp_2m", "k_dpmpp_sde"
}
NOISE_SCHEDULES = {"karras", "exponential", "polyexponential"}


def read_alpha_metadata(image: Image.Image) -> dict[str, Any] | None:
    """NovelAI 공식 stealth_pngcomp 알파 채널의 열 우선 LSB 및 gzip JSON 복원."""
    if "A" not in image.getbands():
        return None
    with image.getchannel("A") as alpha, alpha.transpose(Image.Transpose.TRANSPOSE) as columns:
        pixels = columns.tobytes()
    header_size = len(STEALTH_MAGIC) + 4

    def read_bytes(start: int, count: int) -> bytes:
        """8개 픽셀의 최하위 비트로 한 바이트 복원."""
        data = bytes(sum((pixels[offset + bit] & 1) << (7 - bit) for bit in range(8))
                     for offset in range(start * 8, (start + count) * 8, 8))
        return data

    if len(pixels) < header_size * 8:
        return None
    header = read_bytes(0, header_size)
    if not header.startswith(STEALTH_MAGIC):
        return None
    bit_count = int.from_bytes(header[-4:], "big")
    size = bit_count // 8
    if bit_count % 8 or not 0 < size <= MAX_METADATA_BYTES or (header_size + size) * 8 > len(pixels):
        raise ValueError("Invalid NovelAI metadata length")
    with gzip.GzipFile(fileobj=BytesIO(read_bytes(header_size, size))) as stream:
        decoded = stream.read(MAX_METADATA_BYTES + 1)
    if len(decoded) > MAX_METADATA_BYTES:
        raise ValueError("NovelAI metadata too large")
    metadata = json.loads(decoded)
    if not isinstance(metadata, dict):
        raise ValueError("Invalid NovelAI metadata")
    return metadata


def read_file_metadata(image: Image.Image) -> dict[str, Any]:
    """PNG 텍스트 또는 NAI WebP EXIF UserComment 추출, XPComment 미사용."""
    if image.format == "PNG":
        metadata = {key: image.info.get(key) for key in ("Software", "Source", "Comment")}
    else:
        exif = image.getexif()
        comment = exif.get_ifd(IFD.Exif).get(Base.UserComment)
        # NovelAI EXIF는 ASCII 접두사와 ASCII JSON을 사용.
        if isinstance(comment, bytes) and comment.startswith(b"ASCII\x00\x00\x00"):
            comment = comment[8:].rstrip(b"\x00").decode("ascii")
        metadata = {"Source": exif.get(Base.Software), "Comment": comment}
    return metadata


def map_metadata(metadata: dict[str, Any]) -> dict[str, Any]:
    """NAI 필드만 현재 생성 설정의 부분 갱신 자료로 변환."""
    source = metadata.get("Source")
    if (metadata.get("Software") != "NovelAI"
            and not (isinstance(source, str) and source.startswith("NovelAI Diffusion V"))):
        raise ValueError("NovelAI metadata not found")
    comment = metadata.get("Comment")
    if isinstance(comment, str):
        if len(comment.encode("utf-8")) > MAX_METADATA_BYTES:
            raise ValueError("NovelAI metadata too large")
        comment = json.loads(comment)
    if not isinstance(comment, dict):
        raise ValueError("Invalid NovelAI Comment")

    prompts: dict[str, Any] = {}
    skipped: list[str] = []
    for key, legacy, target in (("v4_prompt", "prompt", "base_prompt"),
                                ("v4_negative_prompt", "uc", "negative_prompt")):
        if key in comment and comment[key] is not None:
            caption = comment[key]
            if not isinstance(caption, dict) or not isinstance(caption.get("caption"), dict):
                raise ValueError("Invalid NovelAI caption")
            caption = caption["caption"]
            if "base_caption" in caption:
                if not isinstance(caption["base_caption"], str):
                    raise ValueError("Invalid NovelAI caption")
                prompts[target] = caption["base_caption"]
            if "char_captions" in caption:
                characters = caption["char_captions"]
                if not isinstance(characters, list) or not all(
                    isinstance(item, dict) and isinstance(item.get("char_caption"), str)
                    for item in characters
                ):
                    raise ValueError("Invalid NovelAI character captions")
                if key == "v4_prompt":
                    prompts["characters"] = [item["char_caption"] for item in characters[:3]]
                    if len(characters) > 3:
                        skipped.append("4번째 이후 캐릭터")
                    if any(item.get("centers") for item in characters) and comment[key].get("use_coords"):
                        skipped.append("캐릭터 위치")
                elif any(item["char_caption"] for item in characters):
                    skipped.append("캐릭터별 네거티브 프롬프트")
        if target not in prompts and legacy in comment:
            if not isinstance(comment[legacy], str):
                raise ValueError("Invalid NovelAI prompt")
            prompts[target] = comment[legacy]

    # 생성 프롬프트가 없는 임의 JSON 및 Naify 재생성 스키마의 수용 방지.
    if "base_prompt" not in prompts or "generation" in comment or "prompt_settings" in comment:
        raise ValueError("NovelAI generation prompt not found")
    generation: dict[str, Any] = {}
    for key, target in (("width", "width"), ("height", "height"), ("steps", "steps"),
                        ("scale", "prompt_guidance"), ("cfg_rescale", "prompt_guidance_rescale")):
        if key not in comment:
            continue
        value = comment[key]
        if type(value) not in (int, float) or not math.isfinite(value):
            raise ValueError("Invalid NovelAI numeric setting")
        if key in ("width", "height", "steps") and (type(value) is not int or value <= 0):
            raise ValueError("Invalid NovelAI integer setting")
        generation[target] = value

    model = comment.get("model")
    if model not in SOURCE_MODELS.values():
        model = SOURCE_MODELS.get(source) if isinstance(source, str) else None
    if model in SOURCE_MODELS.values():
        generation["model"] = model
    elif source or comment.get("model"):
        skipped.append("모델")
    for key, choices in (("sampler", SAMPLERS), ("noise_schedule", NOISE_SCHEDULES)):
        if key in comment:
            if isinstance(comment[key], str) and comment[key] in choices:
                generation[key] = comment[key]
            else:
                skipped.append("샘플러" if key == "sampler" else "노이즈 스케줄")

    normalized = GenerationConfig.model_validate(generation)
    if "width" in generation and "height" in generation:
        normalized.fit_resolution()
    result = {
        "generation": {key: getattr(normalized, key) for key in generation},
        "prompt": prompts, "skipped": skipped
    }
    return result


def extract_novelai_metadata(image_bytes: bytes) -> dict[str, Any]:
    """PNG/WebP의 NAI 파일 메타데이터 우선, 클립보드용 알파 채널 차선 검증."""
    if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Invalid or oversized image")
    try:
        with Image.open(BytesIO(image_bytes), formats=["PNG", "WEBP"]) as image:
            if image.width * image.height > MAX_IMAGE_PIXELS or getattr(image, "n_frames", 1) != 1:
                raise ValueError("Unsupported image dimensions or animation")
            image.load()
            try:
                result = map_metadata(read_file_metadata(image))
            except (ValueError, TypeError, OSError, SyntaxError, RecursionError, OverflowError, struct.error):
                alpha = read_alpha_metadata(image)
                if alpha is None:
                    raise ValueError("NovelAI metadata not found") from None
                result = map_metadata(alpha)
    except (ValueError, OSError, TypeError, SyntaxError, EOFError, RecursionError,
            OverflowError, RuntimeError, struct.error, zlib.error, Image.DecompressionBombError) as exc:
        raise ValueError("NovelAI metadata not found or invalid") from exc
    return result
