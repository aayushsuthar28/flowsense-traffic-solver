/**
 * storage.ts — localStorage helpers. Every access is wrapped in try/catch:
 * private browsing, full storage or corrupted data must never crash the app.
 */
import { type Network, parseNetworkJson } from "./network";

const CURRENT = "flowsense:current";
const SAVED = "flowsense:saved";

export interface SavedNetwork {
  name: string;
  savedAt: string;
  network: Network;
}

export function loadCurrent(): Network | null {
  try {
    const raw = localStorage.getItem(CURRENT);
    return raw ? parseNetworkJson(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveCurrent(net: Network): void {
  try {
    localStorage.setItem(CURRENT, JSON.stringify(net));
  } catch {
    /* storage unavailable: autosave is best-effort */
  }
}

export function clearCurrent(): void {
  try {
    localStorage.removeItem(CURRENT);
  } catch {
    /* ignore */
  }
}

export function listSaved(): SavedNetwork[] {
  try {
    const raw = localStorage.getItem(SAVED);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const out: SavedNetwork[] = [];
    for (const item of arr) {
      try {
        out.push({ name: String(item.name), savedAt: String(item.savedAt), network: parseNetworkJson(item.network) });
      } catch {
        /* skip corrupted entry */
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Save (or overwrite by name). Throws a friendly error if storage fails. */
export function saveNamed(name: string, network: Network): void {
  const list = listSaved().filter((s) => s.name !== name);
  list.unshift({ name, savedAt: new Date().toISOString(), network: { ...network, name } });
  try {
    localStorage.setItem(SAVED, JSON.stringify(list));
  } catch {
    throw new Error("Couldn't save: browser storage is full or disabled.");
  }
}

export function deleteSaved(name: string): void {
  try {
    localStorage.setItem(SAVED, JSON.stringify(listSaved().filter((s) => s.name !== name)));
  } catch {
    /* ignore */
  }
}
