import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type DownloadsApi = { save: (r: { filename: string; data: string }) => Promise<unknown> };
type ClaudeHost = { use: (name: string) => Promise<unknown> };

/**
 * Offer a text file to the user. When FlowSense runs inside a hosted Claude
 * artifact (a sandboxed frame that blocks normal downloads) it uses the
 * host's downloads capability; everywhere else it uses a plain Blob link.
 * Resolves to false if the user declined or saving is unavailable.
 */
export async function downloadText(filename: string, text: string, mime = "text/plain"): Promise<boolean> {
  const host = (window as unknown as { claude?: ClaudeHost }).claude;
  if (host && typeof host.use === "function") {
    try {
      const downloads = (await host.use("downloads")) as DownloadsApi | null;
      if (downloads) {
        await downloads.save({ filename, data: text });
        return true;
      }
    } catch {
      return false;
    }
  }
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
