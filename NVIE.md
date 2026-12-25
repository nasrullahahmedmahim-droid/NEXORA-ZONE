# NEXORA Visual Intelligence Engine

## Architecture

The existing Study AI image route validates attachments and calls the NVIE orchestrator. A persistent, isolated Python worker performs CPU extraction. The Node process validates the structured result against `src/server/nvie/schema.ts`. The worker is reused while active and stopped after idle time. A busy worker, missing environment, timeout or failed process leaves the existing provider route available. Text-only chat bypasses NVIE. Original image data is not rewritten or persisted by NVIE.

Task hints select notes, geometry, chart, flowchart or photo processing. Automatic classification uses heuristic candidates. The local fallback reports evidence when vision providers fail. An explicitly configured loopback Ollama model can answer questions using the image and extracted evidence. NVIE never pulls models.

## Extraction

Pillow decodes and corrects EXIF orientation. OpenCV performs resizing, denoising, contrast enhancement, sharpening, adaptive thresholding, Canny, Hough lines and circles, contour approximation, estimated intersections and polygon angles. Page perspective and deskew are heuristic. RapidOCR uses PaddleOCR-derived ONNX models for text, bounding boxes and confidence. Reading order, rows and table candidates are inferred. Charts use candidate axes, OCR labels and calibrated bar estimates when sufficient ticks exist. Flowcharts use candidate boxes and undirected connector candidates. All coordinates refer to the processed image, which can differ from the original. The schema does not establish semantic correctness.

Photographs require an optional semantic model for reliable interpretation. Grounding DINO and SAM hooks require separately installed compatible packages and local checkpoints. No GPU is required for the baseline. The optional hooks are not verified in this environment.

## Setup

Use Python 3.11 or 3.12 with a compatible wheel platform. From the repository root on Windows

```powershell
python -m venv .venv-nvie
.\.venv-nvie\Scripts\python.exe -m pip install -r nvie-requirements.txt
node node_modules/tsx/dist/cli.mjs --test tests/nvie.test.ts
```

On Linux use `.venv-nvie/bin/python` for installation. Alternatively set `NVIE_PYTHON` to the absolute interpreter path. Restart the existing NEXORA server after installation. The RapidOCR package includes its baseline ONNX weights. No Python environment is installed automatically. Render requires an explicitly provisioned compatible Python environment and sufficient memory. The current deployment configuration has not been changed or verified.

For optional local semantics, install Ollama separately, obtain an appropriate vision model explicitly, and set `NVIE_OLLAMA_MODEL` to its installed name. `NVIE_OLLAMA_URL` defaults to `http://127.0.0.1:11434`. Only loopback HTTP is accepted. For optional detection set `NVIE_DINO_CONFIG`, `NVIE_DINO_WEIGHTS` and `NVIE_OBJECT_LABELS`. Optional SAM uses a compatible ViT-B checkpoint at `NVIE_SAM_WEIGHTS`. `NVIE_DEVICE=cuda` requests CUDA when available. These model packages and weights are not part of the baseline requirements.

CPU and RAM vary with resolution and concurrency. The baseline processes one image at a time, limits input to 40 megapixels and resizes to a maximum side of 1600 pixels. Budget additional memory for Python, OpenCV and ONNX Runtime. Local language models require model-dependent RAM or VRAM in addition to the application. Benchmark on the target host before enabling them.

## Component review

| Project | Decision |
| --- | --- |
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) | Apache 2.0. PaddleOCR-derived ONNX recognition via RapidOCR. PP-StructureV3 provides richer layout and tables with a heavier runtime. |
| [docTR](https://github.com/mindee/doctr) | Apache 2.0. Detection and recognition with deep-learning dependencies. Deferred. |
| [Tesseract](https://github.com/tesseract-ocr/tesseract) | Apache 2.0. Mature CPU OCR alternative; not installed. |
| [OpenCV / OpenCV.js](https://github.com/opencv/opencv) | Apache 2.0 in current releases. Python bindings used for server processing. JS/Wasm adds browser runtime and transfer considerations. |
| [Grounding DINO](https://github.com/IDEA-Research/GroundingDINO) | Apache 2.0. Text-conditioned detection, optional local checkpoint and PyTorch stack. |
| [SAM](https://github.com/facebookresearch/segment-anything) | Apache 2.0. Prompted masks, optional checkpoint and PyTorch. |
| [DePlot](https://github.com/google-research/google-research/tree/master/deplot) | Chart-to-table research implementation. Deferred because of model dependencies and inference cost. Review checkpoint terms separately. |
| [Qwen2.5-VL](https://huggingface.co/Qwen/Qwen2.5-VL-3B-Instruct) | Optional open-weight semantic model family. Check the specific checkpoint license and memory requirements. |
| [Ollama](https://github.com/ollama/ollama) | MIT. Optional local generation endpoint. |

The baseline uses [RapidOCR](https://github.com/RapidAI/RapidOCR), OpenCV, NumPy, Pillow and ONNX Runtime. No upstream source was copied into the application. Review individual model and package terms before redistribution.

## Limitations

OCR confidence is model confidence, not proof of accuracy. Handwriting, mathematical notation, multilingual text, dense tables, pie slices, line-chart values and arrow direction remain uncertain. General photographs cannot be explained by geometry alone. The extracted schema can be consumed by tutor and retrieval code, but durable RAG indexing of visual evidence is not implemented. Optional model inference and deployment require separate verification.
