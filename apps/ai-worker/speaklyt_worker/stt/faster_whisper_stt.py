"""faster-whisper (CTranslate2) implementation of the SpeechToText protocol."""

from __future__ import annotations

import logging
import threading
from collections.abc import Iterator

import numpy as np

from speaklyt_worker.config import SUPPORTED_LANGUAGES, Settings
from speaklyt_worker.errors import ErrorCode, PermanentError
from speaklyt_worker.stt.base import LanguageDetection, SttSegment, TranscribeOptions

log = logging.getLogger(__name__)

# Anti-hallucination / quality settings (rationale in docs/AI_MODELS.md):
TRANSCRIBE_KWARGS = {
    # Long-form loops ("Thank you. Thank you. ...") mostly come from feeding
    # the previous window's text back in; we prefer independent windows.
    "condition_on_previous_text": False,
    # Temperature fallback: re-decode a window at higher temperature when the
    # output looks degenerate (too repetitive / too unlikely).
    "temperature": (0.0, 0.2, 0.4, 0.6, 0.8, 1.0),
    "compression_ratio_threshold": 2.4,
    "log_prob_threshold": -1.0,
    "no_speech_threshold": 0.6,
    # VAD removes long silences where Whisper would otherwise invent text.
    "vad_parameters": {"min_silence_duration_ms": 500, "speech_pad_ms": 300},
    "word_timestamps": False,
}


def resolve_device(device: str) -> str:
    if device in ("cpu", "cuda"):
        return device
    try:
        import ctranslate2

        return "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
    except Exception:
        return "cpu"


def resolve_compute_type(device: str, compute_type: str | None) -> str:
    if compute_type:
        return compute_type
    return "float16" if device == "cuda" else "int8"


class FasterWhisperSTT:
    def __init__(self, model_name: str, *, device: str, compute_type: str, cpu_threads: int = 0,
                 download_root: str | None = None):
        from faster_whisper import WhisperModel

        self.name = model_name
        self.device = device
        self.compute_type = compute_type
        try:
            self._model = WhisperModel(
                model_name,
                device=device,
                compute_type=compute_type,
                cpu_threads=cpu_threads,
                download_root=download_root,
            )
        except Exception as exc:
            raise PermanentError(
                f"cannot load STT model {model_name!r} on {device}/{compute_type}: {exc}",
                ErrorCode.STT_MODEL_UNAVAILABLE,
            ) from exc

    def detect_language(self, audio: np.ndarray) -> LanguageDetection:
        """Detect on (up to) the first 30 s of speech, restricted to the
        languages Speaklyt supports (Whisper often confuses az with tr; we
        still let the model choose between them, but never return e.g. 'uz')."""
        language, prob, all_probs = self._model.detect_language(
            audio=audio[: 30 * 16000 * 4],  # VAD keeps speech; cap the input size
            vad_filter=True,
            language_detection_segments=1,
        )
        probs = dict(all_probs or [])
        supported = {lang: probs.get(lang, 0.0) for lang in SUPPORTED_LANGUAGES}
        if language not in SUPPORTED_LANGUAGES and any(supported.values()):
            best = max(supported, key=lambda k: supported[k])
            log.info("detected %s (p=%.2f) not supported; using %s (p=%.2f)", language, prob, best,
                     supported[best])
            language, prob = best, supported[best]
        return LanguageDetection(language=language, probability=float(prob), all_probabilities=supported)

    def transcribe(self, audio: np.ndarray, options: TranscribeOptions) -> Iterator[SttSegment]:
        segments, _info = self._model.transcribe(
            audio,
            language=options.language,
            task="transcribe",
            beam_size=options.beam_size,
            vad_filter=options.vad,
            initial_prompt=options.initial_prompt,
            **TRANSCRIBE_KWARGS,
        )
        for seg in segments:
            yield SttSegment(
                start=float(seg.start),
                end=float(seg.end),
                text=seg.text,
                avg_logprob=float(seg.avg_logprob),
                no_speech_prob=float(seg.no_speech_prob),
            )


class FasterWhisperProvider:
    """Loads models lazily and caches them for the life of the process."""

    def __init__(self, settings: Settings):
        self._settings = settings
        self.device = resolve_device(settings.stt_device)
        self.compute_type = resolve_compute_type(self.device, settings.stt_compute_type)
        self._cache: dict[str, FasterWhisperSTT] = {}
        self._lock = threading.Lock()

    def get(self, model_name: str) -> FasterWhisperSTT:
        with self._lock:
            model = self._cache.get(model_name)
            if model is None:
                log.info("loading STT model %s (%s/%s)", model_name, self.device, self.compute_type)
                model = FasterWhisperSTT(
                    model_name,
                    device=self.device,
                    compute_type=self.compute_type,
                    cpu_threads=self._settings.stt_cpu_threads,
                    download_root=self._settings.stt_model_dir,
                )
                self._cache[model_name] = model
            return model

    def loaded_models(self) -> list[str]:
        return list(self._cache)
