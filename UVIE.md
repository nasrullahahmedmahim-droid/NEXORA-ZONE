# UVIE

UVIE replaces the NVIE orchestration with a vision-capable response path. The existing Study AI sends original attachments to a configured image-capable model. Optional local Ollama inference can answer first. The local OCR and geometric worker contributes uncertain candidates as context and supplies an explicitly qualified fallback when providers fail. No text-only provider receives image requests.

The existing upload previews, history, PDF/RAG and provider settings remain in place. Repository search found no dedicated image-generation UI, route or integration to remove. The old NVIE orchestrator was removed, its low-level extraction routines and worker were retained under UVIE names. Existing NVIE environment variables remain compatible.

## Setup

See NVIE.md for the Python environment setup. Set OPENROUTER_VISION_MODELS to an entitled image-input model, or configure an existing Gemini/OpenAI vision provider. Alternatively set NVIE_OLLAMA_MODEL to an installed local vision model. Models are never downloaded automatically. UVIE_TRACE=1 enables request-stage diagnostics.

## Technology review

- [Surya](https://github.com/datalab-to/surya) provides layout, reading order and tables. Review its model-weight license and GPU/runtime requirements before adoption. Not installed.
- [Nanonets OCR2](https://huggingface.co/nanonets/Nanonets-OCR2-3B) provides image-to-Markdown using a multimodal model. Its Transformers or vLLM deployment adds substantial model memory and serving requirements. Not installed.
- [Ocean OCR](https://github.com/Tele-AI/Ocean-OCR) was not accessible for verification in this session. No dependency was added.
- Existing OpenRouter, Gemini, OpenAI and optional Ollama paths are retained. Provider availability and model entitlement determine semantic capability.
- RapidOCR, OpenCV, NumPy and Pillow remain the local CPU extraction dependencies. No new image libraries were added.

## Validation

Run node --import tsx tests/nvie.test.ts for local extraction tests, and node scripts/check-uvie-vision.mjs for a local mock-provider transmission test. The mock checks exact image bytes and SSE delivery. It cannot establish model accuracy.

The existing fixture set covers printed and handwritten-style text, equations, geometry, circuits, charts, flowcharts and blur. These are largely synthetic. Complex calculus, chemical structures, multilingual and real messy handwriting require representative labeled samples and a working semantic model for accuracy evaluation. No universal recognition guarantee is established.
