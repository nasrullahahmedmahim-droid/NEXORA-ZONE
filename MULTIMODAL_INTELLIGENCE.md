# Multimodal document intelligence

## Current pipeline

Study AI dispatches uploads to `parseAcademicDocument`. PDF extraction uses the
existing OpenDataLoader spatial parser and PDF fallback. Office extraction reads
the document package and preserves slide order, notes, chart data and section
labels where available. UVIE supplies local OCR and optional visual inference.
The existing chunker produces page/slide citations and hybrid keyword and
trigram retrieval feeds the existing tutor. Original images go to compatible
vision providers through the existing chat route.

This change adds common Office Math conversion for fractions, scripts, roots,
matrices and operators, associates Word notes with their references, preserves
indexed chart coordinates, repeats table headers in long retrieval chunks, and
routes specific visual questions to ranked retrieval. The new code uses the
existing runtime and adds no packages, services, database migrations or
environment variables.

## Technology review

| Project | Decision |
| --- | --- |
| [Docling](https://github.com/docling-project/docling) | Candidate for layout-heavy pages. Supports Windows and structured document conversion. Its Python/model runtime needs a separate resource and model-license review before adoption. Existing PDF layout handling already covers the baseline. |
| [Marker](https://github.com/datalab-to/marker) | Deferred. Model weights have separate licensing conditions and the documented inference options add runtime requirements. |
| [MinerU](https://github.com/opendatalab/MinerU) | Deferred. Multiple quality tiers and CPU support are available, with model downloads and optional GPU runtimes. Evaluate on representative samples before adding a second parser. |
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) | Apache-2.0 OCR toolkit. Existing RapidOCR already supplies local OCR; adding a second runtime requires measured accuracy gains. |
| [LlamaIndex](https://github.com/run-llama/llama_index) | Deferred because retrieval and model routing already exist. Evaluate individual components if a measured gap appears. |
| [docTR](https://github.com/mindee/doctr) | OCR alternative requiring an additional model runtime. No comparative benchmark was run. |

The [table discussion](https://www.reddit.com/r/Rag/comments/1hyot4n) and
[complex PDF discussion](https://www.reddit.com/r/Rag/comments/1xlxm72/how_are_you_handling_rag_for_complex_pdfs/)
describe lost table context and the value of retaining page provenance and
figure crops. These are anecdotal observations. The table regression tests
exercise header preservation directly.

## Operation and limitations

Use the existing project startup and environment instructions. Run
`node --import tsx --test tests/office-math.test.ts tests/table-retrieval.test.ts tests/document-ocr-fallback.test.ts`
for the focused checks. No additional service is required for these changes.
The Office Math converter handles a subset of OMML and cannot reconstruct
equations stored only as images. Local OCR and heuristic shapes do not establish
visual meaning. Vision interpretation depends on a configured capable model.
The current retrieval is lexical and trigram based, without learned embeddings
or a learned reranker. Large-file background processing, incremental indexing,
complete slide rendering, and broad real-world citation benchmarks remain open.
