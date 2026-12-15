// 共用網路逾時：避免單一資料來源卡住整個更新流程。
// 使用 AbortSignal.timeout，逾時會連同尚未讀完的 response body 一起中止。
function makeTimeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function combineSignals(signals) {
  const active = signals.filter(Boolean);
  if (active.length === 1) return active[0];
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return AbortSignal.any(active);
  }
  const controller = new AbortController();
  for (const signal of active) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      break;
    }
    signal.addEventListener('abort', () => {
      if (!controller.signal.aborted) controller.abort(signal.reason);
    }, { once: true });
  }
  return controller.signal;
}

/**
 * Fetch with a bounded wait. Existing request options and upstream AbortSignal
 * are preserved. The timeout signal remains active while the response body is
 * being consumed by response.json(), response.text(), etc.
 */
export async function fetchWithTimeout(input, init = {}, timeoutMs = 15_000) {
  const ms = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 15_000;
  const timeout = makeTimeoutSignal(ms);
  const signal = init.signal ? combineSignals([init.signal, timeout]) : timeout;
  try {
    return await fetch(input, { ...init, signal });
  } catch (cause) {
    if (timeout.aborted && !init.signal?.aborted) {
      const error = new Error(`資料來源請求逾時（${Math.ceil(ms / 1000)} 秒）`);
      error.name = 'TimeoutError';
      error.cause = cause;
      throw error;
    }
    throw cause;
  }
}
