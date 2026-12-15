export interface LoadTestConfig {
  baseUrl?: string;
  taToken?: string;
  obsToken?: string;
  classId?: number;
  studentCount?: number;
  studentTokens?: string;
  studentTokenPrefix?: string;
  waveWindowMs?: number;
  maxWaitMs?: number;
  pollMs?: number;
  verbose?: boolean;
}

export interface LoadTestReport {
  runAt: string;
  baseUrl: string;
  commit: string;
  labId: number;
  studentCount: number;
  waveDurationMs: number;
  accepted: number;
  judged: number;
  failed: number;
  failuresByStatus: Record<string, number>;
  retries429: number;
  duplicates: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  queueDrainSec: number;
  modelCalls: number | null;
  modelCostUsd: number | null;
  passed: boolean;
}

export function runLoadTest(config?: LoadTestConfig): Promise<LoadTestReport>;
