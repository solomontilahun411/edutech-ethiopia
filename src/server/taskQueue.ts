import type { AuthenticatedCaller } from './security';

export type BackgroundTaskStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface BackgroundTaskRecord<T = unknown> {
  id: string;
  ownerUid: string;
  kind: string;
  status: BackgroundTaskStatus;
  createdAt: string;
  updatedAt: string;
  result?: T;
  error?: string;
}

export class AsyncTaskQueue {
  private readonly tasks = new Map<string, BackgroundTaskRecord>();
  private readonly maxTasks: number;

  constructor(maxTasks = 500) {
    this.maxTasks = maxTasks;
  }

  enqueue<T>(ownerUid: string, kind: string, work: () => Promise<T>): BackgroundTaskRecord<T> {
    const id = `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date().toISOString();
    const record: BackgroundTaskRecord<T> = {
      id,
      ownerUid,
      kind,
      status: 'queued',
      createdAt: now,
      updatedAt: now,
    };

    this.tasks.set(id, record);
    this.prune();

    queueMicrotask(async () => {
      record.status = 'running';
      record.updatedAt = new Date().toISOString();
      try {
        record.result = await work();
        record.status = 'completed';
      } catch (err: unknown) {
        record.status = 'failed';
        record.error = err instanceof Error ? err.message : 'Background task failed.';
      } finally {
        record.updatedAt = new Date().toISOString();
      }
    });

    return record;
  }

  getTask(taskId: string): BackgroundTaskRecord | null {
    return this.tasks.get(taskId) ?? null;
  }

  canReadTask(task: BackgroundTaskRecord, caller: Pick<AuthenticatedCaller, 'uid' | 'role'>): boolean {
    return caller.role === 'super_admin' || task.ownerUid === caller.uid;
  }

  private prune(): void {
    while (this.tasks.size > this.maxTasks) {
      const oldestKey = this.tasks.keys().next().value;
      if (!oldestKey) break;
      this.tasks.delete(oldestKey);
    }
  }
}
