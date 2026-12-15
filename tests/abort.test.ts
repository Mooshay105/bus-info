import { describe, expect, test } from "bun:test";
import { timeoutSignal } from "../lib/abort";

describe("timeoutSignal", () => {
  test("aborts with a TimeoutError once the time runs out", async () => {
    const signal = timeoutSignal(5, new AbortController().signal);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(signal.aborted).toBe(true);
    expect((signal.reason as DOMException).name).toBe("TimeoutError");
  });

  test("follows the other signal, including one already aborted", () => {
    const controller = new AbortController();
    const signal = timeoutSignal(10_000, controller.signal);
    expect(signal.aborted).toBe(false);
    controller.abort("stop");
    expect(signal.reason).toBe("stop");
    expect(timeoutSignal(10_000, AbortSignal.abort("done")).reason).toBe("done");
  });
});
