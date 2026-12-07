import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AlertTriangle, X } from 'lucide-react';

const STORAGE_KEY = 'muchi_downtime_notice_v1';

// Never render where the page is captured into a PDF (headless report-card render).
const EXCLUDED_PREFIXES = ['/render-class-report-cards'];

/**
 * One-time apology for the recent outage. Acknowledging it stores a flag in
 * localStorage so it never shows again on that browser. It is excluded from the
 * headless render route and hidden from print so it can never leak into a PDF.
 */
export function DowntimeNotice() {
  const location = useLocation();
  const [visible, setVisible] = useState(false);

  const excluded = EXCLUDED_PREFIXES.some((prefix) => location.pathname.startsWith(prefix));

  useEffect(() => {
    if (excluded) {
      setVisible(false);
      return;
    }
    try {
      setVisible(localStorage.getItem(STORAGE_KEY) !== 'dismissed');
    } catch {
      setVisible(true);
    }
  }, [excluded]);

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(STORAGE_KEY, 'dismissed');
    } catch {
      // Storage unavailable (private mode) — hide for this session only.
    }
  };

  if (!visible || excluded) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 px-4 print:hidden sm:bottom-6">
      <div className="pointer-events-auto mx-auto flex max-w-xl items-start gap-3 rounded-xl border border-slate-200 bg-white/95 p-3.5 shadow-lg backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 sm:p-4">
        <div className="shrink-0 rounded-lg bg-amber-50 p-2 dark:bg-amber-950/30">
          <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            We're sorry for the recent downtime
          </p>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            MUCHI is back to normal. Thank you for your patience.
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss notice"
          className="-m-1 shrink-0 rounded-full p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-300"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
