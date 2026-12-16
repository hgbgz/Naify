"""URL 프롬프트 가중치 및 기존 설정 호환성 검증."""

import unittest

from pydantic import ValidationError

from core.naify_api_work import build_payload
from core.naify_config import GenerationPrompt, NaifyConfig, NaifyConfigStore
from core.naify_regeneration import make_regeneration_metadata


class PromptWeightTests(unittest.TestCase):
    def test_legacy_defaults(self) -> None:
        config = NaifyConfig.model_validate({"prompt": {"base_prompt": "base"}})
        self.assertFalse(config.prompt.url_prompt_weight_enabled)
        self.assertEqual(config.prompt.url_prompt_weight, 1.0)
        payload = build_payload(config, "scene", "first", "", "")
        self.assertEqual(payload["input"], "base, scene")
        self.assertEqual(payload["parameters"]["v4_prompt"]["caption"]["char_captions"][0]["char_caption"], "first")

    def test_weighted_slots_and_metadata(self) -> None:
        config = NaifyConfig(prompt=GenerationPrompt(
            base_prompt="base", negative_prompt="negative", url_prompt_weight_enabled=True,
            url_prompt_weight=1.5, url_character_weight=2.0
        ))
        payload = build_payload(config, "scene_tag", "first", "3::second::", "")
        self.assertEqual(payload["input"], "base, 1.5::scene tag::")
        parameters = payload["parameters"]
        self.assertEqual(parameters["negative_prompt"], "negative")
        self.assertEqual([item["char_caption"] for item in parameters["v4_prompt"]["caption"]["char_captions"]], ["2.0::first::", "3::second::"])
        metadata = make_regeneration_metadata("scene_tag", "first", "3::second::", "", config)
        self.assertEqual(metadata["prompt"], "scene_tag")
        self.assertEqual(metadata["prompt_settings"]["url_prompt_weight"], 1.5)
        store = NaifyConfigStore()
        store.update_active(config)
        self.assertEqual(store.active_config().prompt, config.prompt)

    def test_zero_and_existing_weights(self) -> None:
        config = NaifyConfig(prompt=GenerationPrompt(
            base_prompt="base", url_prompt_weight_enabled=True,
            url_prompt_weight=0.0, url_character_weight=0.0
        ))
        payload = build_payload(config, "scene", "first", "2::second::", "")
        self.assertEqual(payload["input"], "base")
        parameters = payload["parameters"]
        self.assertEqual([item["char_caption"] for item in parameters["v4_prompt"]["caption"]["char_captions"]], ["2::second::"])
        self.assertEqual(len(parameters["v4_negative_prompt"]["caption"]["char_captions"]), 1)
        self.assertEqual(build_payload(config, "2::scene::", "", "", "")["input"], "base, 2::scene::")

    def test_off_and_one(self) -> None:
        config = NaifyConfig(prompt=GenerationPrompt(url_prompt_weight=0.0, url_character_weight=10.0))
        self.assertEqual(build_payload(config, "scene", "first", "", "")["input"], "scene")
        config.prompt.url_prompt_weight_enabled = True
        config.prompt.url_prompt_weight = 1.0
        self.assertEqual(build_payload(config, "scene", "", "", "")["input"], "scene")

    def test_invalid_weights(self) -> None:
        for value in (-0.1, 10.1, 1.25, float("nan")):
            with self.subTest(value=value), self.assertRaises(ValidationError):
                GenerationPrompt(url_prompt_weight=value)
