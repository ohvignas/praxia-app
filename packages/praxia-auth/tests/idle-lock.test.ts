import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IdleLock, UnlockThrottle } from "../src/idle-lock.js";

describe("IdleLock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("calls onLock after idleMs of no activity", () => {
    const onLock = vi.fn();
    const lock = new IdleLock({ idleMs: 1000, onLock });
    lock.start();
    expect(onLock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(onLock).toHaveBeenCalledOnce();
  });

  it("resets the timer on activity", () => {
    const onLock = vi.fn();
    const lock = new IdleLock({ idleMs: 1000, onLock });
    lock.start();
    vi.advanceTimersByTime(800);
    lock.recordActivity();
    vi.advanceTimersByTime(800);
    expect(onLock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(onLock).toHaveBeenCalledOnce();
  });

  it("manual lock() fires onLock and updates state", () => {
    const onLock = vi.fn();
    const lock = new IdleLock({ idleMs: 5000, onLock });
    lock.start();
    lock.lock();
    expect(onLock).toHaveBeenCalledOnce();
    expect(lock.getState()).toBe("locked");
  });

  it("recordActivity is no-op when locked", () => {
    const onLock = vi.fn();
    const onActivity = vi.fn();
    const lock = new IdleLock({ idleMs: 1000, onLock, onActivity });
    lock.start();
    lock.lock();
    lock.recordActivity();
    expect(onActivity).not.toHaveBeenCalled();
  });

  it("setThrottled prevents start() from re-arming the timer", () => {
    const onLock = vi.fn();
    const lock = new IdleLock({ idleMs: 1000, onLock });
    lock.setThrottled();
    lock.start();
    vi.advanceTimersByTime(2000);
    expect(onLock).not.toHaveBeenCalled();
    expect(lock.getState()).toBe("throttled");
  });
});

describe("UnlockThrottle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not throttle below maxFailures", () => {
    const t = new UnlockThrottle({ maxFailures: 5, throttleMs: 1000 });
    expect(t.recordFailure()).toBe(false);
    expect(t.recordFailure()).toBe(false);
    expect(t.recordFailure()).toBe(false);
    expect(t.recordFailure()).toBe(false);
    expect(t.isThrottled()).toBe(false);
  });

  it("throttles at maxFailures", () => {
    const t = new UnlockThrottle({ maxFailures: 3, throttleMs: 1000 });
    t.recordFailure();
    t.recordFailure();
    expect(t.recordFailure()).toBe(true);
    expect(t.isThrottled()).toBe(true);
  });

  it("recordSuccess resets the failure counter", () => {
    const t = new UnlockThrottle({ maxFailures: 3, throttleMs: 1000 });
    t.recordFailure();
    t.recordFailure();
    t.recordSuccess();
    expect(t.recordFailure()).toBe(false);
    expect(t.isThrottled()).toBe(false);
  });

  it("throttle expires after throttleMs", () => {
    const t = new UnlockThrottle({ maxFailures: 1, throttleMs: 1000 });
    t.recordFailure();
    expect(t.isThrottled()).toBe(true);
    vi.advanceTimersByTime(1100);
    expect(t.isThrottled()).toBe(false);
  });

  it("remainingMs decreases over time", () => {
    const t = new UnlockThrottle({ maxFailures: 1, throttleMs: 1000 });
    t.recordFailure();
    expect(t.remainingMs()).toBeGreaterThan(900);
    vi.advanceTimersByTime(500);
    expect(t.remainingMs()).toBeGreaterThan(400);
    expect(t.remainingMs()).toBeLessThan(600);
  });
});
