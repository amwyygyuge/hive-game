import { type WebGLRenderer } from 'three';

/** Not in the TS DOM lib for this toolchain. */
interface TimerQueryExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

const SAMPLE_COUNT = 60;
const MAX_PENDING_QUERIES = 4;
const NANOSECONDS_PER_MILLISECOND = 1e6;

interface SectionSamples { readonly values: number[] }

export interface GpuSectionStats { readonly meanMs: number; readonly p95Ms: number; readonly lastMs: number; readonly samples: number }
export interface GpuStats { readonly supported: boolean; readonly frameMs: number; readonly sections: Record<string, GpuSectionStats> }

/**
 * GPU pass timing through EXT_disjoint_timer_query_webgl2. Queries are asynchronous: results arrive a few frames
 * later, are dropped when the disjoint flag fires, and the extension is absent on some browsers (Safari) where this
 * degrades to `supported: false` instead of reporting fake numbers.
 */
export class GpuProfiler {
  private readonly gl: WebGL2RenderingContext | null;
  private readonly extension: TimerQueryExtension | null;
  private readonly samples = new Map<string, SectionSamples>();
  private readonly pending: { query: WebGLQuery; label: string }[] = [];
  private active: { query: WebGLQuery; label: string } | null = null;
  private isAvailable = true;

  constructor(renderer: WebGLRenderer) {
    const context = renderer.getContext();
    this.gl = typeof WebGL2RenderingContext !== 'undefined' && context instanceof WebGL2RenderingContext ? context : null;
    this.extension = this.gl?.getExtension('EXT_disjoint_timer_query_webgl2') ?? null;
  }

  get isSupported(): boolean { return Boolean(this.gl && this.extension && this.isAvailable); }

  begin(label: string): void {
    if (!this.gl || !this.extension) return;
    this.end();
    const query = this.gl.createQuery();
    if (!query) return;
    this.gl.beginQuery(this.extension.TIME_ELAPSED_EXT, query);
    this.active = { query, label };
    while (this.pending.length > MAX_PENDING_QUERIES) {
      const stale = this.pending.shift();
      if (stale) this.gl.deleteQuery(stale.query);
    }
  }

  end(): void {
    if (!this.gl || !this.extension || !this.active) return;
    this.gl.endQuery(this.extension.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
    this.poll();
  }

  /** Mean/p95 in milliseconds per section plus their sum, for the diagnostics panel. */
  getStats(): GpuStats {
    const sections: Record<string, GpuSectionStats> = {};
    let frameMs = 0;
    for (const [label, { values }] of this.samples) {
      const sorted = [...values].sort((a, b) => a - b);
      const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
      sections[label] = {
        meanMs: Number(mean.toFixed(3)),
        p95Ms: Number((sorted[Math.floor((sorted.length - 1) * 0.95)] ?? 0).toFixed(3)),
        lastMs: Number((values[values.length - 1] ?? 0).toFixed(3)),
        samples: values.length,
      };
      frameMs += mean;
    }
    return { supported: this.isSupported, frameMs: Number(frameMs.toFixed(3)), sections };
  }

  private poll(): void {
    if (!this.gl || !this.extension) return;
    if (this.gl.getParameter(this.extension.GPU_DISJOINT_EXT)) {
      for (const { query } of this.pending) this.gl.deleteQuery(query);
      this.pending.length = 0;
      this.samples.clear();
      return;
    }
    while (this.pending.length > 0) {
      const item = this.pending[0];
      const isAvailable = this.gl.getQueryParameter(item.query, this.gl.QUERY_RESULT_AVAILABLE);
      if (!isAvailable) break;
      const nanoseconds = this.gl.getQueryParameter(item.query, this.extension.TIME_ELAPSED_EXT);
      if (typeof nanoseconds !== 'number' || !Number.isFinite(nanoseconds) || nanoseconds <= 0) {
        this.disableQueries();
        return;
      }
      const section = this.samples.get(item.label) ?? { values: [] };
      section.values.push(nanoseconds / NANOSECONDS_PER_MILLISECOND);
      if (section.values.length > SAMPLE_COUNT) section.values.shift();
      this.samples.set(item.label, section);
      this.gl.deleteQuery(item.query);
      this.pending.shift();
    }
  }

  /** Chrome exposes the extension but returns null/0 timings unless GPU benchmarking is allowed; stop pretending. */
  private disableQueries(): void {
    if (!this.gl) return;
    for (const { query } of this.pending) this.gl.deleteQuery(query);
    this.pending.length = 0;
    if (this.active) this.gl.deleteQuery(this.active.query);
    this.active = null;
    this.isAvailable = false;
    this.samples.clear();
  }
}
