import { execa } from "execa";

/**
 * Best-effort "open this URL in the default browser", cross-platform. Never
 * throws — opening a browser is a convenience, not a hard requirement, so the
 * caller can always fall back to printing the URL.
 */
export async function openUrl(url: string): Promise<boolean> {
  const platform = process.platform;
  try {
    if (platform === "darwin") {
      await execa("open", [url], { stdio: "ignore" });
    } else if (platform === "win32") {
      // `start` is a cmd builtin; the empty title arg avoids quoting surprises.
      await execa("cmd", ["/c", "start", "", url], { stdio: "ignore" });
    } else {
      await execa("xdg-open", [url], { stdio: "ignore" });
    }
    return true;
  } catch {
    return false;
  }
}
