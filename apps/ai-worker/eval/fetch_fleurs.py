"""Fetch a small FLEURS sample (streams the tar.gz and stops after N clips):

    uv run python eval/fetch_fleurs.py --lang az_az --count 25 --out eval/data/fleurs_az

Equivalent to ``python -m speaklyt_worker.eval.fleurs``. FLEURS is CC-BY-4.0
(google/fleurs on Hugging Face). Data goes to eval/data/ (git-ignored).
"""

from speaklyt_worker.eval.fleurs import main

if __name__ == "__main__":
    main()
