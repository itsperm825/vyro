import { describe, expect, it } from "vitest";
import { lruEvictOldest, lruTouch, SeekScheduler } from "./seekScheduler";

describe("SeekScheduler & LRU decoder pool (Phase 2C)", () => {
  it("coalesces rapid intermediate seeks and always preserves the exact final target", () => {
    const sched = new SeekScheduler();

    // First seek dispatches immediately
    const r1 = sched.request(100);
    expect(r1.dispatch).toBe(true);
    expect(sched.isBusy()).toBe(true);

    // Rapid forward & reversed intermediate seeks coalesce into latest target (250)
    const r2 = sched.request(200);
    const r3 = sched.request(350);
    const r4 = sched.request(250);
    expect(r2.dispatch).toBe(false);
    expect(r3.dispatch).toBe(false);
    expect(r4.dispatch).toBe(false);

    // Completing first seek immediately dispatches the exact final target (250)
    const c1 = sched.complete(r1.generation);
    expect(c1.stale).toBe(false);
    expect(c1.nextTarget).toBe(250);
    expect(c1.nextGeneration).not.toBeNull();

    // Completing final seek marks scheduler idle
    const c2 = sched.complete(c1.nextGeneration!);
    expect(c2.stale).toBe(false);
    expect(c2.nextTarget).toBeNull();
    expect(sched.isBusy()).toBe(false);

    expect(sched.getStats()).toEqual({
      requests: 4,
      dispatched: 2,
      coalesced: 3,
      completed: 2,
      staleRejected: 0,
    });
  });

  it("rejects stale callbacks after cancel or newer seek completion", () => {
    const sched = new SeekScheduler();
    const r1 = sched.request(50);
    sched.cancel();
    const stale = sched.complete(r1.generation);
    expect(stale.stale).toBe(true);
    expect(sched.getStats().staleRejected).toBe(1);
  });

  it("maintains true LRU order and evicts the least-recently-used decoder first", () => {
    const pool = new Map<string, string>();
    const evicted: string[] = [];

    lruTouch(pool, "c1", "v1");
    lruTouch(pool, "c2", "v2");
    lruTouch(pool, "c3", "v3");

    // Touch c1 so c2 becomes the LRU entry
    lruTouch(pool, "c1", "v1");

    const count = lruEvictOldest(pool, 3, (k) => evicted.push(k));
    expect(count).toBe(1);
    expect(evicted).toEqual(["c2"]);
    expect(Array.from(pool.keys())).toEqual(["c3", "c1"]);
  });

  it("never evicts protected active decoders during multi-layer compositions", () => {
    const pool = new Map<string, string>();
    const evicted: string[] = [];

    lruTouch(pool, "active_v1", "v1");
    lruTouch(pool, "idle_v2", "v2");
    lruTouch(pool, "active_v3", "v3");

    const protectedSet = new Set(["active_v1", "active_v3"]);
    const count = lruEvictOldest(pool, 3, (k) => evicted.push(k), protectedSet);
    expect(count).toBe(1);
    expect(evicted).toEqual(["idle_v2"]);
    expect(Array.from(pool.keys())).toEqual(["active_v1", "active_v3"]);
  });
});
