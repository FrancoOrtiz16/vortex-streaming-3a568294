import { isLovablePreviewEnvironment } from './lovablePreview';
import { isPageVisible, setVisibleInterval } from './pageVisibility';

const CHECK_INTERVAL_MS = 60_000;
const MIN_RELOAD_INTERVAL_MS = 120_000;
const RELOAD_ATTEMPT_KEY = 'vortex-version-reload-at';

function isEditingOrInDialog(): boolean {
  return Boolean(
    document.activeElement?.closest('input, textarea, select, [contenteditable="true"]') ||
    document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'),
  );
}

function canReload(): boolean {
  try {
    const now = Date.now();
    const lastAttempt = Number(sessionStorage.getItem(RELOAD_ATTEMPT_KEY));
    if (now - lastAttempt < MIN_RELOAD_INTERVAL_MS) return false;
    sessionStorage.setItem(RELOAD_ATTEMPT_KEY, String(now));
    return true;
  } catch {
    // Without a persisted attempt marker, a stale HTML response could reload in a loop.
    return false;
  }
}

export function installAppVersionSync(): void {
  if (
    typeof __APP_VERSION__ === 'undefined' ||
    window.self !== window.top ||
    isLovablePreviewEnvironment()
  ) return;

  let checking = false;

  async function checkVersion() {
    if (checking || !isPageVisible() || !navigator.onLine) return;
    checking = true;

    try {
      const response = await fetch(`/version.json?t=${Date.now()}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return;
      const manifest: unknown = await response.json();
      const version = (manifest as { version?: unknown } | null)?.version;
      if (typeof version !== 'string' || !/^\d{13}$/.test(version) || version === __APP_VERSION__) return;
      if (isPageVisible() && !isEditingOrInDialog() && canReload()) window.location.reload();
    } catch {
      // Ignore connectivity errors and incomplete deploys. The next check retries.
    } finally {
      checking = false;
    }
  }

  window.addEventListener('focus', checkVersion);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void checkVersion();
  });
  window.addEventListener('online', checkVersion);
  setVisibleInterval(checkVersion, CHECK_INTERVAL_MS);
  void checkVersion();
}
