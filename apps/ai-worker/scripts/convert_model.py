"""Convert a Hugging Face Transformers Whisper checkpoint (e.g. an Azerbaijani
fine-tune) to CTranslate2 so faster-whisper can load it.

Needs the optional ``convert`` extra (pulls torch + transformers, several GB):

    cd apps/ai-worker
    uv sync --extra convert
    uv run python scripts/convert_model.py LocalDoc/azerbaijani-whisper-turbo models/azerbaijani-whisper-turbo-ct2 \
        --quantization int8_float16

Then point the worker at the output directory:

    STT_MODEL_AZ=/models/azerbaijani-whisper-turbo-ct2

Equivalent CLI (shipped with ctranslate2):

    ct2-transformers-converter --model <hf-id-or-dir> --output_dir <out> \
        --copy_files tokenizer.json preprocessor_config.json --quantization int8_float16

Notes
- Check the source model's licence before redistributing the converted weights.
- If a CTranslate2 export already exists (e.g. ``hasan0v/whisper-turbo-az-ct2``),
  no conversion is needed: use the repo id directly as STT_MODEL_AZ.
- Quantization: ``float16`` (GPU), ``int8_float16`` (GPU, less VRAM),
  ``int8`` (CPU; faster-whisper can also quantize at load time via
  STT_COMPUTE_TYPE, so storing float16 is the most flexible choice).
- ``tokenizer.json`` must be copied; ``preprocessor_config.json`` carries the
  mel-bin count (128 for large-v3 / turbo models; faster-whisper reads it).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("model", help="HF repo id or local Transformers checkpoint directory")
    p.add_argument("output_dir", type=Path)
    p.add_argument("--quantization", default="float16",
                   choices=["float32", "float16", "int8_float16", "int8", "int8_float32", "bfloat16"])
    p.add_argument("--force", action="store_true", help="overwrite output_dir")
    a = p.parse_args(argv)

    try:
        from ctranslate2.converters import TransformersConverter
    except ImportError:
        sys.exit("ctranslate2 is not installed. Run: uv sync --extra convert")
    try:
        import transformers  # noqa: F401
    except ImportError:
        sys.exit("transformers/torch are not installed. Run: uv sync --extra convert")

    converter = TransformersConverter(
        a.model,
        copy_files=["tokenizer.json", "preprocessor_config.json"],
        load_as_float16=a.quantization in ("float16", "int8_float16"),
    )
    out = converter.convert(str(a.output_dir), quantization=a.quantization, force=a.force)
    print(f"converted {a.model} → {out} ({a.quantization})")
    print(f"use it with: STT_MODEL_AZ={Path(out).resolve()}")


if __name__ == "__main__":
    main()
