"""Thin wrapper so the evaluation can be run as a script:

    uv run python eval/run_eval.py --manifest eval/data/fleurs_az/manifest.jsonl --model tiny

Equivalent to ``python -m speaklyt_worker.eval``. See apps/ai-worker/README.md
("Evaluating STT models") and docs/AI_MODELS.md.
"""

from speaklyt_worker.eval.cli import main

if __name__ == "__main__":
    main()
