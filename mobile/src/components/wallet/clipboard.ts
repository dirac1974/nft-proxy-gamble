import * as Clipboard from "expo-clipboard";

export function copyText(text: string): boolean {
  void Clipboard.setStringAsync(text).catch(() => null);
  return true;
}

/** Null when the platform refuses (e.g. clipboard permission denied in a browser). */
export async function pasteText(): Promise<string | null> {
  try {
    return await Clipboard.getStringAsync();
  } catch {
    return null;
  }
}
