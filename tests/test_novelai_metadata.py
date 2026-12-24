"""NovelAI 원본 PNG/WebP/알파 메타데이터 및 읽기 전용 API 회귀 검증."""

import gzip
import json
import unittest
from io import BytesIO
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image, PngImagePlugin
from PIL.ExifTags import Base, IFD

import main
from core.naify_config import NaifyConfig
from core.naify_image_optimizer import optimize_image
from core.naify_novelai_metadata import extract_novelai_metadata
from core.naify_regeneration import make_regeneration_metadata

SOURCE = "NovelAI Diffusion V5 0ADF9AB7"
COMMENT = {
    "prompt": "legacy caption",
    "v4_prompt": {"caption": {"base_caption": "forest, river",
                              "char_captions": [{"char_caption": "traveler"}, {"char_caption": "dog"}]}},
    "v4_negative_prompt": {"caption": {"base_caption": "blur", "char_captions": []}},
    "width": 832, "height": 1216, "steps": 32, "scale": 5.5,
    "cfg_rescale": 0.2, "sampler": "k_euler", "noise_schedule": "karras", "seed": 123,
}


def png_image(comment: dict | None = None, alpha: bool = False, source: str = SOURCE) -> bytes:
    """공식 PNG 텍스트 및 열 우선 stealth_pngcomp 형식의 합성 테스트 이미지."""
    meta = {"Software": "NovelAI", "Source": source,
            "Comment": json.dumps(COMMENT if comment is None else comment)}
    output = BytesIO()
    if alpha:
        payload = gzip.compress(json.dumps(meta).encode("utf-8"))
        encoded = b"stealth_pngcomp" + (len(payload) * 8).to_bytes(4, "big") + payload
        # 직사각형으로 열 우선 탐색 순서 검증.
        image = Image.new("RGBA", (64, 96), (160, 160, 160, 255))
        for index, byte in enumerate(encoded):
            for bit in range(8):
                offset = index * 8 + bit
                x, y = divmod(offset, image.height)
                image.putpixel((x, y), (160, 160, 160, 254 | ((byte >> (7 - bit)) & 1)))
        image.save(output, "PNG")
    else:
        info = PngImagePlugin.PngInfo()
        for key, value in meta.items():
            info.add_text(key, value)
        Image.new("RGB", (64, 96)).save(output, "PNG", pnginfo=info)
    return output.getvalue()


def webp_image(novelai: bool = True, naify: bool = False) -> bytes:
    """NovelAI UserComment와 별도 Naify XPComment 공존 이미지."""
    exif = Image.Exif()
    if novelai:
        exif[Base.Software] = SOURCE
        exif[IFD.Exif] = {Base.UserComment: b"ASCII\x00\x00\x00" + json.dumps(COMMENT).encode("ascii")}
    output = BytesIO()
    Image.new("RGB", (64, 96)).save(output, "WEBP", exif=exif)
    data = output.getvalue()
    if naify:
        data = optimize_image(data, metadata=make_regeneration_metadata(
            "Naify scene", "Naify character", "", "", NaifyConfig()
        ))
    return data


class NovelAIMetadataTests(unittest.TestCase):
    def test_png_and_clipboard_alpha_and_exif(self) -> None:
        for image in (png_image(), png_image(alpha=True), webp_image(), webp_image(naify=True)):
            with self.subTest():
                result = extract_novelai_metadata(image)
                self.assertEqual(result["generation"], {
                    "model": "nai-diffusion-5-full", "width": 832, "height": 1216,
                    "steps": 32, "prompt_guidance": 5.5, "prompt_guidance_rescale": 0.2,
                    "sampler": "k_euler", "noise_schedule": "karras"
                })
                self.assertEqual(result["prompt"], {
                    "base_prompt": "forest, river", "negative_prompt": "blur",
                    "characters": ["traveler", "dog"]
                })
                self.assertEqual(result["skipped"], [])

    def test_models_and_partial_metadata(self) -> None:
        for source, model in (
            ("NovelAI Diffusion V4.5 4BDE2A90", "nai-diffusion-4-5-full"),
            ("NovelAI Diffusion V4.5 C02D4F98", "nai-diffusion-4-5-curated"),
            ("NovelAI Diffusion V5 DB276663", "nai-diffusion-5-curated"),
        ):
            with self.subTest(source=source):
                result = extract_novelai_metadata(png_image({"prompt": "legacy", "uc": ""}, source=source))
                self.assertEqual(result["generation"], {"model": model})
                self.assertEqual(result["prompt"], {"base_prompt": "legacy", "negative_prompt": ""})

    def test_supported_fields_only(self) -> None:
        comment = {"prompt": "legacy", "width": 2999, "height": 999, "steps": 60,
                   "scale": 12, "sampler": "unsupported", "noise_schedule": "unknown",
                   "v4_prompt": {"caption": {"base_caption": "main", "char_captions": [
                       {"char_caption": str(index)} for index in range(4)
                   ]}}, "v4_negative_prompt": {"caption": {"base_caption": "", "char_captions": [
                       {"char_caption": "bad"}
                   ]}}}
        result = extract_novelai_metadata(png_image(comment, source="NovelAI Diffusion V3 UNKNOWN"))
        self.assertEqual(result["generation"], {"width": 2496, "height": 1024, "steps": 50, "prompt_guidance": 10})
        self.assertEqual(result["prompt"]["characters"], ["0", "1", "2"])
        self.assertIn("4번째 이후 캐릭터", result["skipped"])
        self.assertIn("캐릭터별 네거티브 프롬프트", result["skipped"])
        self.assertIn("모델", result["skipped"])

    def test_naify_only_and_invalid_rejected(self) -> None:
        for image in (webp_image(novelai=False, naify=True), webp_image(novelai=False),
                      png_image({"steps": 10}), png_image({"prompt": "x", "steps": "invalid"}),
                      png_image({"prompt": "x", "generation": {}}), b"broken"):
            with self.subTest(), self.assertRaises(ValueError):
                extract_novelai_metadata(image)

    def test_read_only_local_api(self) -> None:
        client = TestClient(main.app, base_url=main.MANAGER_ORIGIN)
        path = "/novelai/metadata"
        headers = {"Origin": main.MANAGER_ORIGIN, "X-Naify-Action": "import-novelai"}
        before = main.naify_preset_store.model_dump()
        with patch.object(main, "save_config_store") as save:
            self.assertEqual(client.post(path, content=png_image()).status_code, 403)
            self.assertEqual(client.post(path, headers={**headers, "Origin": "https://example.com"},
                                         content=png_image()).status_code, 403)
            response = client.post(path, headers=headers, content=png_image())
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["prompt"]["base_prompt"], "forest, river")
            self.assertEqual(client.post(path, headers=headers, content=b"bad").status_code, 422)
            self.assertEqual(client.post(path, headers=headers, content=webp_image(novelai=False, naify=True)).status_code, 422)
            with patch.object(main, "MAX_IMAGE_BYTES", 10):
                self.assertEqual(client.post(path, headers=headers, content=png_image()).status_code, 413)
            save.assert_not_called()
        self.assertEqual(main.naify_preset_store.model_dump(), before)


if __name__ == "__main__":
    unittest.main()
