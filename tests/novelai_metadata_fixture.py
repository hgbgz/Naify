"""서버 모듈에 의존하지 않는 합성 NovelAI 이미지 픽스처."""

import gzip
import json
from io import BytesIO

from PIL import Image, PngImagePlugin
from PIL.ExifTags import Base, IFD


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
    if naify:
        # Naify의 별도 XPComment 포맷을 생성하는 테스트 픽스처.
        exif[Base.XPComment] = ("Naify:" + json.dumps({
            "schema": 1, "prompt": "Naify scene", "char1": "Naify character",
            "char2": "", "char3": "", "generation": {}, "prompt_settings": {}
        })).encode("utf-16le") + b"\x00\x00"
    output = BytesIO()
    Image.new("RGB", (64, 96)).save(output, "WEBP", exif=exif)
    return output.getvalue()
