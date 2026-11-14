import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { isBotUserAgent } from '@/lib/botDetection';
import { hasAnalyticsConsent } from '@/lib/cookieConsent';

const SESSION_STORAGE_KEY = 'vortex_analytics_session_id';

function generateId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function getAnalyticsSessionId(): string {
  if (typeof window === 'undefined') return generateId();

  try {
    let sessionId = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!sessionId) {
      sessionId = generateId();
      window.localStorage.setItem(SESSION_STORAGE_KEY, sessionId);
    }
    return sessionId;
  } catch {
    return generateId();
  }
}

// No queremos ensuciar la analítica de visitantes con la navegación del propio admin.
function shouldSkipTracking(path: string) {
  return path.startsWith('/admin-access');
}

interface TrackOptions {
  userId?: string | null;
  label?: string;
  metadata?: Record<string, unknown>;
}

async function insertEvent(eventType: 'page_view' | 'action', path: string, options: TrackOptions) {
  if (shouldSkipTracking(path)) return;
  // Estadísticas solo con permiso (aviso de cookies, ver cookieConsent.ts).
  if (!hasAnalyticsConsent()) return;
  if (typeof navigator !== 'undefined' && isBotUserAgent(navigator.userAgent)) return;

  try {
    await supabase.from('page_events').insert({
      session_id: getAnalyticsSessionId(),
      user_id: options.userId ?? null,
      event_type: eventType,
      path,
      label: options.label ?? null,
      metadata: (options.metadata as Json | undefined) ?? null,
      referrer: typeof document !== 'undefined' ? document.referrer || null : null,
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
    });
  } catch (error) {
    console.warn('[analytics] Error registrando evento:', error);
  }
}

export function trackPageView(path: string, userId?: string | null) {
  void insertEvent('page_view', path, { userId });
}

export function trackEvent(label: string, path: string, userId?: string | null, metadata?: Record<string, unknown>) {
  void insertEvent('action', path, { userId, label, metadata });
}
