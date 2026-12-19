/**
 * Cross-platform file downloader for Web browsers and Capacitor Android WebView.
 *
 * Inside the Android APK, `<a href="blob:..." download>` links fail silently because
 * WebView's DownloadManager cannot read renderer `blob:` URLs. When `window.QuickPressFileDownloader`
 * is present (injected by MainActivity.java), this saves the file into Android's public
 * `Downloads/QuickPress-Partner/` directory via MediaStore and opens it natively.
 */

type NativeDownloaderBridge = {
  isAvailable?: () => boolean;
  saveAndOpenBase64File?: (base64Data: string, fileName: string, mimeType: string) => string;
  saveBase64File?: (base64Data: string, fileName: string, mimeType: string) => string;
};

function getNativeDownloader(): NativeDownloaderBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { QuickPressFileDownloader?: NativeDownloaderBridge }).QuickPressFileDownloader;
  if (bridge && typeof bridge.isAvailable === "function" && bridge.isAvailable()) {
    return bridge;
  }
  return null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read downloaded file data."));
    reader.readAsDataURL(blob);
  });
}

export function triggerBlobBrowserDownload(blob: Blob, fileName: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = fileName;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
}

export async function downloadAuthenticatedFile(options: {
  url: string;
  token?: string | null;
  fileName: string;
  mimeType?: string;
  openNative?: boolean;
}): Promise<string> {
  const { url, token, fileName, mimeType = "application/pdf", openNative = true } = options;
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (!response.ok) {
    let errMsg = `Failed to download file (HTTP ${response.status})`;
    try {
      const data = await response.json();
      if (data && typeof data.detail === "string" && data.detail.trim()) {
        errMsg = data.detail;
      } else if (data && typeof data.message === "string" && data.message.trim()) {
        errMsg = data.message;
      }
    } catch {
      // Ignore non-JSON error payloads
    }
    throw new Error(errMsg);
  }

  const blob = await response.blob();
  const safeName = fileName.replace(/\//g, "-");
  const native = getNativeDownloader();

  if (native && typeof native.saveAndOpenBase64File === "function") {
    const base64 = await blobToBase64(blob);
    const rawRes = openNative
      ? native.saveAndOpenBase64File(base64, safeName, mimeType)
      : (native.saveBase64File?.(base64, safeName, mimeType) ?? native.saveAndOpenBase64File(base64, safeName, mimeType));
    try {
      const parsed = JSON.parse(rawRes) as { ok?: boolean; error?: string; fileName?: string };
      if (parsed && parsed.ok === false) {
        throw new Error(parsed.error || "Could not save file on device.");
      }
      return parsed?.fileName || safeName;
    } catch (err) {
      if (err instanceof SyntaxError) {
        return safeName;
      }
      throw err;
    }
  }

  triggerBlobBrowserDownload(blob, safeName);
  return safeName;
}

