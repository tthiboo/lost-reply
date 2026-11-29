export function deriveClientState(entries) {
  let status = 'idle', attempts = 0, key = '—', confirmed = 'none';
  for (const { type, detail } of entries) {
    if (type === 'sent') {
      attempts++;
      status = 'waiting';
      const m = detail.match(/key: ([^\]]+)/);
      if (m) key = m[1];
    }
    if (type === 'timeout') status = 'timed out — retrying';
    if (type === 'received' && confirmed === 'none' &&
        /^Client received (?:ack|confirmation): /.test(detail)) {
      status = 'confirmed';
      const m = detail.match(/:\s+(\S+)$/);
      if (m) confirmed = m[1];
    }
  }
  return { status, attempts, key, confirmed };
}
