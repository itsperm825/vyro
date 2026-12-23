/**
 * Authoritative seek coalescing scheduler (Phase 2C).
 * - Prioritizes the latest requested preview position.
 * - Coalesces obsolete intermediate seek requests while a decoder is busy.
 * - Always preserves the exact final target for frame-accurate resting position.
 * - Rejects stale async completion callbacks via monotonic generation IDs.
 */

export interface SeekScheduleStats {
  requests: number;
  dispatched: number;
  coalesced: number;
  completed: number;
  staleRejected: number;
}

export class SeekScheduler {
  private generation = 0;
  private inFlight = false;
  private pendingTarget: number | null = null;
  private stats: SeekScheduleStats = {
    requests: 0,
    dispatched: 0,
    coalesced: 0,
    completed: 0,
    staleRejected: 0,
  };

  request(targetTicks: number): {
    dispatch: boolean;
    generation: number;
    targetTicks: number;
  } {
    const safeTarget = Math.max(0, targetTicks);
    this.stats.requests += 1;
    this.generation += 1;

    if (this.inFlight) {
      this.pendingTarget = safeTarget;
      this.stats.coalesced += 1;
      return {
        dispatch: false,
        generation: this.generation,
        targetTicks: safeTarget,
      };
    }

    this.inFlight = true;
    this.pendingTarget = null;
    this.stats.dispatched += 1;
    return {
      dispatch: true,
      generation: this.generation,
      targetTicks: safeTarget,
    };
  }

  complete(generation: number): {
    stale: boolean;
    nextTarget: number | null;
    nextGeneration: number | null;
  } {
    if (generation !== this.generation && this.pendingTarget === null) {
      this.stats.staleRejected += 1;
      return { stale: true, nextTarget: null, nextGeneration: null };
    }

    this.stats.completed += 1;
    if (this.pendingTarget !== null) {
      const next = this.pendingTarget;
      this.pendingTarget = null;
      this.generation += 1;
      this.stats.dispatched += 1;
      return {
        stale: false,
        nextTarget: next,
        nextGeneration: this.generation,
      };
    }

    this.inFlight = false;
    return { stale: false, nextTarget: null, nextGeneration: null };
  }

  cancel(): void {
    this.generation += 1;
    this.inFlight = false;
    this.pendingTarget = null;
  }

  isBusy(): boolean {
    return this.inFlight;
  }

  getStats(): SeekScheduleStats {
    return { ...this.stats };
  }

  reset(): void {
    this.cancel();
    this.stats = {
      requests: 0,
      dispatched: 0,
      coalesced: 0,
      completed: 0,
      staleRejected: 0,
    };
  }
}

/**
 * Promotes an accessed key to the MRU end of a Map and evicts the LRU entry
 * when inserting a new entry at capacity.
 */
export function lruTouch<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
}

export function lruEvictOldest<K, V>(
  map: Map<K, V>,
  maxSize: number,
  onEvict?: (key: K, value: V) => void
): number {
  let evicted = 0;
  while (map.size >= maxSize && map.size > 0) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    const val = map.get(oldestKey)!;
    map.delete(oldestKey);
    onEvict?.(oldestKey, val);
    evicted += 1;
  }
  return evicted;
}
