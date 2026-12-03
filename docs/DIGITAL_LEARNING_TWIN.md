# NEXORA Digital Learning Twin

## Scope

Prompt 07 extends NALI's existing learner model. It does not create a second conversational memory. Topic estimates use verified practice results; document reading, tutor questions, self reports, focus duration, and webcam indicators are not treated as mastery.

## Model and evidence

NEXORA uses the existing TypeScript Bayesian Knowledge Tracing implementation as a transparent baseline. It tracks per-topic mastery separately from confidence, uses guess/slip/learning/forgetting parameters, ignores duplicate evidence IDs, and requires five unique observations before calling mastery demonstrated. The Twin exposes correct/incorrect counts, recent result modules, evidence references, last assessment, confidence labels, stale evidence and a bounded review suggestion. Zero observations remain `unseen`; fewer than five are `weak-evidence`.

The open source reference review included [OATutor](https://github.com/CAHLR/OATutor), its dynamic hinting work at [OATutor-DynamicHinting](https://github.com/CAHLR/OATutor-DynamicHinting), and [pyBKT](https://github.com/CAHLR/pyBKT). NEXORA retained a small TypeScript implementation rather than porting a Python runtime. The interface lists the model assumptions and states that no calibration metrics or predictive accuracy are available until a representative labeled dataset is evaluated.

## NALI integration and correction

Exam Arena and Flashcard review evidence already updates NALI mastery. The Learning Progress area now presents a per-topic Digital Twin and review recommendations. Students can correct a wrong topic mapping; the mastery estimate, counts, and evidence references are moved to the selected skill, while the associated local events retain correction metadata. Cloud persistence uses the active authenticated owner and the existing mastery table.

## Privacy and limits

Existing owner-scoped local storage and authenticated Supabase policies remain the boundary. Persisted events remain append-only in the normal flow. Topic mapping correction is an explicit profile correction flow and does not use one student's evidence for another account. The legacy mastery table does not store raw evidence IDs or correct/incorrect counts; those remain available in the account-scoped local Twin. Remote Supabase setup and policy verification remain part of the later Supabase pass.

## Validation

NALI tests cover BKT duplicate handling, uncertainty, sparse evidence, cold start, stale reassessment, topic correction mapping, and calibration-status transparency. `tests/nali.test.ts` is run with the task validation suite.
