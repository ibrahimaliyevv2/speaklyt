# AI models

Speaklyt runs every model itself. No paid AI APIs are called. This page covers:

- which models we use and why
- what we found about Azerbaijani
- hardware sizing
- how to install the models
- known limitations
- how to evaluate a model before adopting it

Worker configuration (environment variables) is listed in
[`apps/ai-worker/README.md`](../apps/ai-worker/README.md).

> **Measured vs. estimated.** A number marked *measured* was produced on the
> dev machine described below. Everything else is an **estimate** taken from
> upstream benchmarks or model cards, or from model sizes. Verify on your own
> hardware with the evaluation tool (§7) before relying on it.
>
> Dev machine: Intel i3-1115G4 (2 cores / 4 threads), 7.7 GB RAM, no GPU.

## 1. Selected models

| Role | Default | Engine | Licence | Why |
|---|---|---|---|---|
| Speech-to-text | `large-v3-turbo` (`STT_MODEL`) | faster-whisper 1.2 (CTranslate2 4.x), int8 on CPU / float16 on CUDA | MIT (OpenAI Whisper weights) | Close to large-v3 quality on many languages, with 4 decoder layers instead of 32, so decoding is several times faster. It is multilingual (az/en/tr/ru) and has built-in language ID. |
| Azerbaijani STT (optional) | unset (`STT_MODEL_AZ`) | same | depends on model | Lets you plug in a fine-tune for `az` without changing anything else. Candidate: `hasan0v/whisper-turbo-az-ct2` (§2). It is **not enabled by default until it is measured.** |
| Voice activity detection | Silero VAD (bundled with faster-whisper) | onnxruntime | MIT | Removes silence before decoding, which is the main defence against Whisper "hallucinating" text in silent stretches. |
| Audio decoding | PyAV (bundled FFmpeg libs) | — | BSD (PyAV) / LGPL (FFmpeg) | Decodes mp3/wav/m4a/webm without an ffmpeg CLI. |
| Meeting analysis | `qwen3:4b` (`OLLAMA_MODEL`) | Ollama, JSON-schema structured output, `think:false` | Apache-2.0 | Multilingual (Qwen3 reports 119 languages), runs on CPU in about 3 GB RAM at Q4, follows JSON schemas, and its licence allows commercial use. |

### Speech-to-text settings and why we chose them

These are set in `speaklyt_worker/stt/faster_whisper_stt.py`:

| Setting | Value | Reason |
|---|---|---|
| `vad_filter` | on (`min_silence_duration_ms=500`, `speech_pad_ms=300`) | Whisper invents text in silence ("Thank you for watching"). VAD drops silent stretches before decoding. The padding keeps word onsets and endings. |
| `condition_on_previous_text` | **off** | Feeding the previous window's text back to the model is the main cause of repetition loops and runaway hallucinations in long recordings. It costs a little cross-window consistency, which is acceptable for meetings. |
| `temperature` | 0 → 0.2 … 1.0 fallback | If a window fails the quality checks below, it is decoded again at a higher temperature instead of keeping degenerate output. |
| `compression_ratio_threshold` | 2.4 | Flags repetitive output: text that compresses too well. |
| `log_prob_threshold` | −1.0 | Flags low-confidence decodes. |
| `no_speech_threshold` | 0.6 | Together with the log-prob check, a window that is probably not speech is skipped. |
| `beam_size` | 5 (`STT_BEAM_SIZE`) | Standard accuracy/speed trade-off. On slow CPUs, 1–2 is roughly 1.5–2× faster for a small loss in accuracy. |
| `word_timestamps` | off | Segment-level timestamps are enough for the UI. Word timestamps add cost. They also enable `hallucination_silence_threshold`, which is an option to evaluate later. |
| `initial_prompt` | per-language and opt-in (`STT_INITIAL_PROMPT_AZ`, …) | A short Azerbaijani sentence such as `Salam. Bu, Azərbaycan dilində işgüzar görüşdür.` biases spelling towards ə/ğ/ı/ö/ü/ş/ç. It is off by default: initial prompts can leak into the output on near-silent audio, and we have not measured the gain. |
| Speakers | always `null` | No diarization model is configured. We never fake speaker labels. |

**Long audio.** Audio longer than `STT_CHUNK_SECONDS` (1200 s) is split. The worker computes frame energy (50 ms frames, smoothed over 0.5 s) and cuts at the quietest point within ±10 s of each nominal boundary, so words are not split. Segment timestamps are offset by the chunk start, and segment ids are renumbered 0..n. Progress is reported as `last segment end / duration`.

**Language selection.** When the language is `auto`:

1. The worker runs language ID with `STT_MODEL` on the first 30 s of speech (VAD-filtered). The result is restricted to az/en/tr/ru.
2. If the result is `az` and `STT_MODEL_AZ` is set, the audio is transcribed with the Azerbaijani model.

If the user picks a language explicitly, detection is skipped. A user who knows the meeting is Azerbaijani should pick `az`. Whisper sometimes confuses Azerbaijani with Turkish on short or noisy openings.

## 2. Azerbaijani findings

### `hasan0v/whisper-turbo-az`

Sources:
- [model card](https://huggingface.co/hasan0v/whisper-turbo-az)
- [HF API](https://huggingface.co/api/models/hasan0v/whisper-turbo-az)
- [CT2 export](https://huggingface.co/api/models/hasan0v/whisper-turbo-az-ct2)

All facts below were checked on 2026-11-21. No weights were downloaded.

| | |
|---|---|
| Base model | Full fine-tune that continues from `LocalDoc/azerbaijani-whisper-turbo`, which is a fine-tune of `openai/whisper-large-v3-turbo`. About 809 M parameters. |
| Training data (from the card) | LocalDoc/azerbaijani_asr 338.4 h (CER-filtered); asmarhajizada/azerbaijani-audiobooks 25.1 h; espnet/yodas2 az000 10.9 h (pseudo-labelled, card says CC-BY 3.0); LocalDoc/fleurs-azerbaijani-asr **train** 9.25 h. The card reports a leak check against FLEURS dev and test with "0 matches". |
| Reported quality (self-reported, `verified: false`) | **WER 10.90 %, CER 2.86 %** on FLEURS-az test ("all 921 utterances"; the dataset lists 923). Scored with faster-whisper, fp16, beam 5, **no VAD**, `language="az"`, NFC + lowercase + no punctuation. For comparison: its starting point LocalDoc/azerbaijani-whisper-turbo scores 13.11 % / 3.39 %, and v1 scored 11.72 % / 3.06 %. |
| Licence | The card says **Apache-2.0**. It also claims this is "the same licence as the base model", but `openai/whisper-large-v3-turbo` is MIT. Both are permissive. Treat Apache-2.0 as the operative licence, and check the training-data licences (yodas2 is CC-BY 3.0) if you redistribute. |
| Format | `hasan0v/whisper-turbo-az` is a **Transformers checkpoint**: `model.safetensors` in F32 (about 3.2 GB), `config.json`, `generation_config.json`, `tokenizer.json`, `preprocessor_config.json`. It **cannot be loaded by faster-whisper directly.** |
| faster-whisper compatibility | The author also publishes **`hasan0v/whisper-turbo-az-ct2`** (library `ctranslate2`, tags `faster-whisper`; files `model.bin`, `config.json`, `tokenizer.json`, `vocabulary.json`, `preprocessor_config.json`; about 1.6 GB, fp16 per the card). Use it directly with `STT_MODEL_AZ=hasan0v/whisper-turbo-az-ct2`; no conversion is needed. CTranslate2 converts fp16 to int8 at load time on CPU (`STT_COMPUTE_TYPE=int8`). |
| Other Azerbaijani Whisper repos | `LocalDoc/azerbaijani-whisper-turbo` (Transformers; would need `scripts/convert_model.py`); `LocalDoc/azerbaijani-whisper-small`; CT2-named but unverified: `emreaiorg/whisper-large-v3-azerbaijani-v1-ct2`, `farukclk/whisper-medium-azerbaijani-v1-ct2`, `dosht/whisper-large-v2-az-ct2-float16`, `AlexAnoshka/fast-whisper-azerbaijani-v1-ct2`. |

**Our position.** We have **not** measured `hasan0v/whisper-turbo-az-ct2`. It is a 1.6 GB download over a roughly 100–300 KB/s link on a 2-core laptop, so we could not test it here. The published numbers are promising, but they are self-reported, scored without VAD on read speech (FLEURS), and our pipeline differs (VAD, `condition_on_previous_text=False`, int8 on CPU). Real meetings are conversational, with crosstalk, code-switching to Russian or English, and phone-quality audio. **Run §7 on a GPU or a faster box, and ideally also on 20–50 of your own labelled meeting clips, before setting `STT_MODEL_AZ` in production.**

### Measured on the dev machine (faster-whisper `tiny`, CPU int8)

These numbers only show that the pipeline works end to end. `tiny` is far too small for production Azerbaijani.

All runs used FLEURS test clips (CC-BY-4.0), beam 5 and VAD on. They were run on 2026-11-22 with `eval/fetch_fleurs.py` and `python -m speaklyt_worker.eval`.

| Data | Language mode | Clips / audio | WER | CER | RTF | Language-ID accuracy |
|---|---|---|---|---|---|---|
| FLEURS az_az test | forced `az` | 10 / 80 s | **99.3 %** | **33.9 %** | 0.21 | — |
| FLEURS az_az test | `auto` | 10 / 80 s | 103.0 % | 38.5 % | 0.33 | 0.8 (2 of 10 misdetected) |
| FLEURS en_us test | forced `en` | 3 / 18.8 s | 13.7 % | 6.7 % | 0.13 | 1.0 |

Example Azerbaijani output from `tiny`:
- REF: "Körpünün istifadəyə verilişi 2017-ci ilin sentyabr ayına, yəni Braziliya gömrük nəzarəti məntəqələrinin işlərini bitirəcəyi vaxta planlaşdırılır."
- HYP: "Çörbünün istvada evirlişi, kümnoy, tüncələn, sənci abrahina, yeni brazilə görmünün azara tüm məntə gələrlən işlərni bit rəzeyə vakta põlmaşdırlır."

What this shows:
- **Use a large model for Azerbaijani.** Small multilingual Whisper models are unusable for it: `tiny` gets nearly every word wrong.
- **Auto-detection is fragile** on short Azerbaijani clips with small models. Pick `az` explicitly when known.
- **English works** even with `tiny`. Clip: "All nouns, alongside the word Sie for you…" was transcribed as "All now is alongside the world's safe for you…". WER 19 % on this clip.

We could not measure `large-v3-turbo` and the az fine-tune on this machine (1.6 GB each over a slow link). Running the same command with `--model large-v3-turbo --model hasan0v/whisper-turbo-az-ct2` is the first thing to do on a production-class host.

## 3. Hardware requirements

### Speech-to-text (faster-whisper)

| Model | Disk (CT2) | RAM, CPU int8 | VRAM, CUDA fp16 | RTF, 4-core modern CPU int8 *(estimate)* | RTF, 2c/4t i3 int8 *(estimate)* | RTF, RTX 3060-class GPU *(estimate)* |
|---|---|---|---|---|---|---|
| tiny | 75 MB | ~0.3 GB | ~0.5 GB | 0.03–0.06 | **0.13–0.33 measured** on short clips (includes per-clip VAD and detection overhead) | <0.01 |
| base | 145 MB | ~0.4 GB | ~0.6 GB | 0.05–0.1 | 0.1–0.2 | <0.01 |
| small | 480 MB | ~0.8 GB | ~1 GB | 0.15–0.3 | 0.3–0.6 | ~0.02 |
| medium | 1.5 GB | ~1.8 GB | ~2.5 GB | 0.4–0.8 | 1–2 | ~0.04 |
| **large-v3-turbo** (default) | 1.6 GB | ~1.5–2 GB | ~2.5–3 GB | 0.3–0.6 | **0.8–1.5** | ~0.03–0.05 |
| large-v3 | 3.1 GB | ~3.5 GB | ~4.5 GB | 1.5–3 | 4–6 | ~0.1 |
| hasan0v/whisper-turbo-az-ct2 | 1.6 GB | ~1.5–2 GB | ~2.5–3 GB | same as turbo | same as turbo | same as turbo |

RTF = processing time ÷ audio duration. At RTF 1.0, a 60-minute meeting takes about 60 minutes to transcribe.

The estimates are extrapolated from the upstream faster-whisper benchmarks, the turbo model's 4 decoder layers, and our tiny measurement. VAD lowers RTF on meetings with pauses. Peak RAM also holds the decoded audio: 16 kHz float32 is about 230 MB per hour of audio.

### LLM (Ollama, Q4_K_M quantisations)

| Model | Download | RAM/VRAM to run (8k ctx) | CPU tokens/s, 4-core *(estimate)* | Notes |
|---|---|---|---|---|
| qwen3:1.7b | ~1.4 GB | ~2.5 GB | 15–25 | Fallback for very weak hosts. Expect noticeably worse az/tr summaries. |
| **qwen3:4b** (default) | ~2.5 GB | ~4 GB | 6–12 | Best fit for CPU-only 8 GB boxes. |
| qwen3:8b | ~5.2 GB | ~7 GB | 3–6 | Recommended when you have 16 GB RAM or a 8 GB GPU. Clearly better multilingual writing. |
| qwen3:14b | ~9.3 GB | ~11 GB | 1.5–3 | GPU (12 GB+) recommended. |
| qwen3:30b-a3b (MoE) | ~19 GB | ~21 GB | 8–15 (only about 3 B parameters active) | Good quality per unit of speed if RAM allows. |

Each analysis makes at least 2 LLM calls (pass 1 + pass 2). A transcript longer than about 4.6 k tokens (about 16 k characters, or about 25–30 minutes of speech) is map-reduced, which costs 2 × chunks + 2 calls. Each call reads the chunk (up to about 4.6 k prompt tokens) and writes up to about 2 k JSON tokens.

**Estimate:** on a 4-core CPU with qwen3:4b, a 30-minute meeting takes about 3–8 minutes to analyse. On the 2-core dev box, expect 2–3× that. Raise `OLLAMA_TIMEOUT` if calls time out.

### Recommended profiles

| Profile | Hardware | STT | LLM |
|---|---|---|---|
| Minimum (demo) | 4 cores, 8 GB RAM, no GPU | `large-v3-turbo` int8 (or `small` for speed) | `qwen3:4b` |
| Recommended | 8 cores, 16–32 GB RAM | `large-v3-turbo` int8 | `qwen3:8b` |
| GPU | 8–12 GB NVIDIA (CUDA 12, cuDNN 9) | `large-v3-turbo` float16 (+ az fine-tune) | `qwen3:8b`/`14b` on the same GPU if VRAM allows, else a separate box |

## 4. LLM choice for az / tr / ru / en output

| Model (Ollama) | Licence | Multilingual notes | Status |
|---|---|---|---|
| **qwen3 (1.7b–32b, 30b-a3b)** | Apache-2.0 | Trained on 119 languages including Azerbaijani, Turkish and Russian. Solid at structured JSON output. Small sizes can produce Turkish-flavoured Azerbaijani; the prompt pins the orthography and vocabulary. | **Default** |
| gemma3 (1b/4b/12b/27b) | Gemma Terms of Use: commercial use allowed, with a use policy and redistribution conditions | Strong multilingual coverage (140+ languages advertised). The 4b and 12b models are reasonable alternatives. Has no thinking mode, so the worker falls back automatically when `think` is rejected. | Needs evaluation |
| aya-expanse (8b/32b) | **CC-BY-NC-4.0, non-commercial** | Built for 23 languages including Turkish and Russian. **Azerbaijani is not one of them.** | Needs evaluation; **licence blocks commercial SaaS use** |
| llama3.1:8b / llama3.2:3b | Llama Community Licence | Weaker in Azerbaijani. | Not recommended for az |

Notes on the default:

- `OLLAMA_MODEL` is the only place the model name is set. Changing it needs no code change, but every candidate should be checked on real meetings in each output language. Check grounding drop rate (`generation_metadata.droppedUngrounded`), JSON repair rate (`repairs`) and human ratings.
- `qwen3` thinking mode is disabled (`think:false`) to keep calls fast and the output pure JSON.

## 5. How the analysis stays grounded

Pass 1 (`ANALYZING`) produces:
- executive summary
- detailed summary
- key points
- decisions
- action items

Pass 2 (`GENERATING_INSIGHTS`) produces:
- sentiment and tone shifts
- sales insights: objections, purchase intent, pricing concerns, unanswered questions, follow-up opportunities
- follow-up suggestions, always labelled as suggestions

How each call is made:
- `/api/chat` with `stream:false`, `think:false`, `format:` the JSON schema generated from the pydantic models, `temperature 0.2` and `num_ctx = OLLAMA_NUM_CTX`.
- The output is validated with pydantic. One repair round-trip is allowed; after that the job fails with `LLM_INVALID_OUTPUT`.
- The stored document is re-validated against the pydantic mirror of `packages/shared/src/analysis.ts`.

What the prompts instruct (in English, which small models follow best):
- write in the requested output language, with an orthography note for Azerbaijani
- keep evidence quotes verbatim in the transcript's language
- never invent facts
- return null or `[]` when something is absent
- keep names as spoken
- leave the assignee empty unless the evidence names the person
- give a due date only when an absolute date was stated

How evidence is verified:
- Matching ignores case, punctuation and whitespace, works on Unicode NFC/NFKC text, and folds Turkic I (İ/I/ı/i).
- An evidence quote passes if it is an exact token-boundary substring of the transcript, or a fuzzy match (similarity ≥ 0.9 over sliding windows found by token voting).
- When a quote passes, the evidence is replaced with the verbatim transcript words, and `timestamp` is set to the start of the matching segment.
- When a quote fails, required-evidence items (decisions, action items, objections, pricing concerns, unanswered questions) are **dropped**, and optional evidence (key points, purchase intent) is set to null.
- An assignee is kept only if the evidence names them. Inflected forms like "İlhama" count; pronouns do not.
- `dueDate` is kept only if the phrase contains a day number or a month name.
- Counts of dropped items go into `generation_metadata.droppedUngrounded`.

## 6. Installing models

```bash
# LLM
ollama pull qwen3:4b                      # or qwen3:8b on bigger hosts
ollama list

# Whisper — pre-download into the worker's cache (Docker: the /models volume)
cd apps/ai-worker
uv run python -c "from faster_whisper import WhisperModel; WhisperModel('large-v3-turbo', device='cpu', compute_type='int8')"
uv run python -c "from faster_whisper import WhisperModel; WhisperModel('hasan0v/whisper-turbo-az-ct2', device='cpu', compute_type='int8')"   # optional az model

# Docker
docker compose run --rm ai-worker python -c "from faster_whisper import WhisperModel; WhisperModel('large-v3-turbo')"
```

Notes:
- **Slow or unreliable links.** The Hugging Face hub client may stall on very slow connections. On the dev box the Xet transfer sat at 0 bytes for minutes. Workarounds:
  - set `HF_HUB_DISABLE_XET=1`, or
  - download the repo files (`model.bin`, `config.json`, `tokenizer.json`, `vocabulary.*`, `preprocessor_config.json`) with `curl -C -` into a folder and set `STT_MODEL=/path/to/folder`. A local CTranslate2 directory works anywhere a model name does.
- **Converting a Transformers fine-tune.** Run `uv sync --extra convert`, then `uv run python scripts/convert_model.py <hf-id> models/<name>-ct2 --quantization float16`. The `convert` extra pulls torch and transformers (several GB), so it is not installed by default.

## 7. Evaluating a model before using it

1. **Get data.**
   - FLEURS sample (CC-BY-4.0). The command below streams the archive and stops after N clips, so it costs about 2.2 MB per clip instead of the full 592 MB:
     ```bash
     uv run python eval/fetch_fleurs.py --lang az_az --count 50 --out eval/data/fleurs_az
     ```
   - Better: your own meetings. Write a JSONL manifest of `{audio, reference, language}`; see `eval/manifest.example.jsonl`.
2. **Run.**
   ```bash
   uv run python -m speaklyt_worker.eval --manifest eval/data/fleurs_az/manifest.jsonl \
       --model large-v3-turbo --model hasan0v/whisper-turbo-az-ct2 --out eval/results
   ```
   Add `--language auto` to also measure language-ID accuracy.
3. **Read the results.** `eval/results/eval-*.md` and `.json` contain, per model:
   - corpus WER and CER
   - RTF
   - model load time
   - per-clip hypotheses

   How the metrics are normalised:
   - Text is NFC-normalised and lowercased with Turkic rules (I→ı, İ→i).
   - Punctuation and apostrophes are removed.
   - Diacritics are **kept**, so ə≠e and ı≠i count as errors.
   - Edit distance is implemented in `speaklyt_worker/eval/metrics.py`.
4. **Decide.** Adopt `STT_MODEL_AZ` only if it beats the default on *your* data by a clear margin (for example ≥ 3 WER points absolute) at an acceptable RTF.

Our normalisation keeps the ı/i distinction. The hasan0v card does not say whether its normalisation does, so the two sets of numbers may not be directly comparable.

## 8. Known limitations

- **No speaker diarization.** Segments have `speaker: null`, so the analysis cannot attribute statements to people unless they are named in the speech. Diarization could be added later (for example pyannote, which needs torch and a GPU in practice) behind the STT interface.
- **CPU-only hosts are slow.** Transcription runs near real time with turbo on a weak CPU. LLM analysis of an hour-long meeting with qwen3:4b can take tens of minutes. Jobs run one at a time per worker, so scale by adding workers.
- **Small LLMs make mistakes.** Grounding removes unsupported decisions, actions and objections, but summaries and key-point wording are not verifiable the same way and can be imprecise. Azerbaijani output from 4B-class models may contain Turkish-isms. Use `qwen3:8b`+ where quality matters.
- **Code-switching.** Meetings mixing Azerbaijani with Russian or English are transcribed with a single language setting, so the other language's passages degrade.
- **Language ID** looks at the first 30 s only. A meeting that starts in another language, or with music, can be misdetected; choosing the language explicitly avoids this.
- **The database must be UTF-8.** Azerbaijani and Cyrillic text cannot be stored otherwise. The worker logs an error at start-up when `server_encoding` is not UTF8.
- **No TTS.** `speaklyt_worker/tts/` is an extension point only. Piper or Kokoro are candidates; check their az/tr/ru voices first.
