import type { AutopilotEventRecord } from '../types.js';

function eventTimestampMs(evt: AutopilotEventRecord): number {
  const parsed = Date.parse(evt.createdAt ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Merges incoming autopilot events with existing events, deduplicating strictly by event id
 * and ordering newest-first by createdAt so repeated SSE snapshots never duplicate or invert logs.
 */
export function mergeAutopilotEvents(
  existing: readonly AutopilotEventRecord[],
  incoming: readonly AutopilotEventRecord[],
  maxItems = 40,
): AutopilotEventRecord[] {
  const byId = new Map<string, AutopilotEventRecord>();
  for (const evt of existing) {
    if (evt && evt.id) {
      byId.set(evt.id, evt);
    }
  }
  for (const evt of incoming) {
    if (evt && evt.id) {
      byId.set(evt.id, evt);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => {
      const diff = eventTimestampMs(b) - eventTimestampMs(a);
      if (diff !== 0) return diff;
      return b.id.localeCompare(a.id);
    })
    .slice(0, Math.max(1, maxItems));
}
