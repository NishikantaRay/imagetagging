import { randomUUID } from 'node:crypto';
import type { MergedGarment } from './merge.js';

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'canceled';

export interface ProductResult {
  product_id: string;
  name: string;
  images: Array<{ image_id: string; filename: string; usable: boolean; quality_flags: string[]; error?: string }>;
  garments: MergedGarment[];
  summary: ReturnType<typeof import('./merge.js').summarize>;
}

export interface Job {
  id: string;
  /** Creator's user id, or null for an anonymous run. Never returned. */
  owner: string | null;
  status: JobStatus;
  created_at: string;
  updated_at: string;
  total_images: number;
  processed_images: number;
  failed_images: number;
  products: ProductResult[];
  error?: string;
  usage: { input_tokens: number; output_tokens: number };
}

/** In-memory job store. Swap for Postgres/Redis to survive a restart — the
 *  interface is deliberately small so that change stays local. */
class JobStore {
  private jobs = new Map<string, Job>();
  /** Jobs expire so a long-lived process doesn't grow without bound. */
  private readonly ttlMs = 60 * 60 * 1000;

  create(totalImages: number, owner: string | null): Job {
    const now = new Date().toISOString();
    const job: Job = {
      id: `job_${randomUUID().slice(0, 12)}`,
      owner,
      status: 'queued',
      created_at: now,
      updated_at: now,
      total_images: totalImages,
      processed_images: 0,
      failed_images: 0,
      products: [],
      usage: { input_tokens: 0, output_tokens: 0 },
    };
    this.jobs.set(job.id, job);
    this.sweep();
    return job;
  }

  get(id: string): Job | undefined {
    return this.jobs.get(id);
  }

  update(id: string, patch: Partial<Job>): Job | undefined {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    Object.assign(job, patch, { updated_at: new Date().toISOString() });
    return job;
  }

  list(owner: string | null, limit = 25): Job[] {
    return [...this.jobs.values()]
      .filter((j) => j.owner === owner)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  }

  /** Expiry counts from the last update, and never drops a job that is still
   *  queued or running: its worker would lose its progress record mid-run. */
  private sweep(): void {
    const cutoff = Date.now() - this.ttlMs;
    for (const [id, job] of this.jobs) {
      if (job.status === 'queued' || job.status === 'running') continue;
      if (new Date(job.updated_at).getTime() < cutoff) this.jobs.delete(id);
    }
  }
}

export const jobs = new JobStore();
