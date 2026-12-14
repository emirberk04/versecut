// Generic id → implementation registry with selection metadata (used for entrances and layouts).
import type { MotionMeta, MotionOption } from '../core/types';

export interface Registry<T, M extends MotionMeta = MotionMeta> {
  register(id: string, impl: T, meta: M): void;
  get(id: string): T | undefined;
  meta(id: string): M | undefined;
  has(id: string): boolean;
  /** ids + meta in registration order — this is what PlanBuilder takes as its registry */
  list(): MotionOption[];
}

export function createRegistry<T, M extends MotionMeta = MotionMeta>(kind: string): Registry<T, M> {
  const items = new Map<string, { impl: T; meta: M }>();
  return {
    register(id, impl, meta) {
      if (items.has(id)) throw new Error(`${kind} "${id}" is already registered`);
      items.set(id, { impl, meta });
    },
    get: (id) => items.get(id)?.impl,
    meta: (id) => items.get(id)?.meta,
    has: (id) => items.has(id),
    list: () => [...items].map(([id, v]) => ({ id, meta: v.meta })),
  };
}
