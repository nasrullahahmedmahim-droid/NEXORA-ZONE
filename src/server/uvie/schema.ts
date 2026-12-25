export type VisualTask = 'auto' | 'notes' | 'geometry' | 'chart' | 'flowchart' | 'photo';
export interface VisualBox { x: number; y: number; width: number; height: number }
export interface VisualText { text: string; confidence: number; box: VisualBox }
export interface VisualShape { kind: 'triangle' | 'rectangle' | 'circle'; box: VisualBox; vertices: number[][]; estimated: true }
export interface VisualNode { id: string; box: VisualBox; label: string }
export interface VisualEvidence {
  version: 1;
  source: { width: number; height: number; format: string };
  processed: { width: number; height: number };
  category: VisualTask;
  transforms: string[];
  text: VisualText[];
  shapes: VisualShape[];
  lines: number[][];
  intersections: { x: number; y: number; estimated: true }[];
  measurements: { shapeIndex: number; angles: number[]; estimated: true }[];
  paragraphs: string[];
  tables: { rows: string[][]; estimated: true }[];
  nodes: VisualNode[];
  connections: { nodes: string[]; direction: 'unknown' }[];
  objects: { label: string; confidence: number; box: VisualBox; polygon: number[][] }[];
  chart: null | { kind: 'bar' | 'line' | 'coordinate' | 'pie'; axisCandidates: number[][]; barCandidates: VisualBox[];
    tickCandidates: VisualText[]; legendCandidates: string[]; values: number[]; estimated: true };
  warnings: string[];
  semanticAnswer: false;
}

const record = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown, max = 500): v is string => typeof v === 'string' && v.length <= max;
const arr = (v: unknown, max: number, check: (x: any) => boolean): v is any[] => Array.isArray(v) && v.length <= max && v.every(check);
const point = (v: unknown) => arr(v, 2, finite) && v.length === 2;
const line = (v: unknown) => arr(v, 4, finite) && v.length === 4;
const box = (v: unknown) => record(v) && [v.x, v.y, v.width, v.height].every(finite) && v.width > 0 && v.height > 0;
const dimensions = (v: unknown) => record(v) && finite(v.width) && finite(v.height) && v.width > 0 && v.height > 0;

/** Validate worker output before using it as evidence or returning it to callers. */
export function isVisualEvidence(v: unknown): v is VisualEvidence {
  if (!record(v) || v.version !== 1 || !dimensions(v.source) || !str(v.source.format, 20) ||
      !dimensions(v.processed) || !['auto','notes','geometry','chart','flowchart','photo'].includes(v.category) ||
      v.semanticAnswer !== false) return false;
  return arr(v.transforms, 20, x => str(x, 40)) &&
    arr(v.text, 300, x => record(x) && str(x.text) && finite(x.confidence) && x.confidence >= 0 && x.confidence <= 1 && box(x.box)) &&
    arr(v.shapes, 80, x => record(x) && ['triangle','rectangle','circle'].includes(x.kind) && box(x.box) && arr(x.vertices, 24, point) && x.estimated === true) &&
    arr(v.lines, 160, line) && arr(v.intersections, 80, x => record(x) && finite(x.x) && finite(x.y) && x.estimated === true) &&
    arr(v.measurements, 80, x => record(x) && finite(x.shapeIndex) && arr(x.angles, 24, finite) && x.estimated === true) &&
    arr(v.paragraphs, 100, x => str(x, 4000)) &&
    arr(v.tables, 30, x => record(x) && x.estimated === true && arr(x.rows, 100, r => arr(r, 30, t => str(t)))) &&
    arr(v.nodes, 80, x => record(x) && str(x.id, 20) && str(x.label) && box(x.box)) &&
    arr(v.connections, 160, x => record(x) && x.direction === 'unknown' && arr(x.nodes, 2, n => str(n, 20)) && x.nodes.length === 2) &&
    arr(v.objects, 40, x => record(x) && str(x.label, 100) && finite(x.confidence) && x.confidence >= 0 && x.confidence <= 1 &&
      box(x.box) && arr(x.polygon, 64, point)) &&
    (v.chart === null || (record(v.chart) && arr(v.chart.axisCandidates, 2, line) &&
      ['bar','line','coordinate','pie'].includes(v.chart.kind) &&
      arr(v.chart.tickCandidates, 60, x => record(x) && str(x.text) && finite(x.confidence) && x.confidence >= 0 && x.confidence <= 1 && box(x.box)) &&
      arr(v.chart.legendCandidates, 20, x => str(x)) &&
      arr(v.chart.barCandidates, 40, box) && arr(v.chart.values, 100, finite) && v.chart.estimated === true)) &&
    arr(v.warnings, 30, x => str(x, 300));
}
