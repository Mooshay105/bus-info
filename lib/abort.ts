/**
 * Makes a signal that aborts after a timeout or when another signal aborts, without AbortSignal.any (missing before Safari 17.4 and Chrome 116).
 * @param ms Milliseconds before the signal aborts with a TimeoutError.
 * @param signal Another signal to follow, if any.
 * @returns A signal that aborts on whichever comes first.
 */
export function timeoutSignal(ms: number, signal?: AbortSignal): AbortSignal {
  if (!signal) return AbortSignal.timeout(ms);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("The operation timed out.", "TimeoutError")), ms);
  const follow = () => {
    clearTimeout(timer);
    controller.abort(signal.reason);
  };
  if (signal.aborted) follow();
  else signal.addEventListener("abort", follow, { once: true });
  return controller.signal;
}
