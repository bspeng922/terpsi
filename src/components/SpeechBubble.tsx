/**
 * SpeechBubble — Liquid-glass speech, paginated reading, tool-confirmation, and media bubble
 * above/below the pet, featuring Galgame-style sentence pagination, one-click copy, and expand-to-panel.
 *
 * CALLING SPEC:
 *   <SpeechBubble text isReminderAlert isError isLoading isSpeaking image pendingTool
 *     onInteractionChange onPageTurn onExpandText onDismiss onApproveTool onRejectTool />
 *   Side effects: Optional clipboard copy on user click.
 */
import { BellRing, Check, ChevronLeft, ChevronRight, Copy, Download, Maximize2, ShieldAlert, Volume2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GeneratedImage } from '../desktop';
import { useI18n } from '../i18n';
import type { PendingToolCall } from '../types/terpsi';
import { paginateBubbleText } from '../utils/bubblePagination';
import { GlassRefraction } from './GlassRefraction';

interface SpeechBubbleProps {
  petName?: string;
  text: string | null;
  isReminderAlert?: boolean;
  isError?: boolean;
  isLoading?: boolean;
  isSpeaking?: boolean;
  image?: GeneratedImage | null;
  pendingTool?: PendingToolCall | null;
  onInteractionChange?: (element: HTMLElement, interacting: boolean) => void;
  onPageTurn?: () => void;
  onExpandText?: (fullText: string) => void;
  onDismiss: () => void;
  onApproveTool?: (tool: PendingToolCall) => void;
  onRejectTool?: (tool: PendingToolCall) => void;
}

export function SpeechBubble({
  petName = 'Terpsi',
  text,
  isReminderAlert = false,
  isError = false,
  isLoading = false,
  isSpeaking = false,
  image = null,
  pendingTool = null,
  onInteractionChange,
  onPageTurn,
  onExpandText,
  onDismiss,
  onApproveTool,
  onRejectTool,
}: SpeechBubbleProps) {
  const { t } = useI18n();
  const pointerInside = useRef(false);
  const wheelLockRef = useRef(0);
  const copyTimerRef = useRef(0);
  const [pageIndex, setPageIndex] = useState(0);
  const [copied, setCopied] = useState(false);

  const trackBubble = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    return () => {
      pointerInside.current = false;
      onInteractionChange?.(element, false);
    };
  }, [onInteractionChange]);

  const maxUnits = pendingTool || image ? 48 : 74;
  const pages = useMemo(() => (text && !isLoading ? paginateBubbleText(text, maxUnits) : []), [isLoading, maxUnits, text]);
  const totalPages = pages.length;
  const safePage = totalPages > 0 ? Math.min(pageIndex, totalPages - 1) : 0;
  const currentText = totalPages > 0 ? pages[safePage] : text;
  const isPaginated = totalPages > 1;

  useEffect(() => {
    setPageIndex(0);
    setCopied(false);
  }, [text]);

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);

  const goPage = useCallback((delta: number) => {
    if (totalPages <= 1) return;
    setPageIndex((prev) => {
      const next = Math.max(0, Math.min(totalPages - 1, prev + delta));
      if (next !== prev) onPageTurn?.();
      return next;
    });
  }, [onPageTurn, totalPages]);

  const handleCopy = useCallback(() => {
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => {});
  }, [text]);

  if (!text && !isLoading && !pendingTool && !image) return null;

  const imageUrl = image ? `data:${image.mime};base64,${image.base64}` : '';
  const stateClass = isError ? ' is-error' : isReminderAlert ? ' is-reminder' : isSpeaking && !isLoading ? ' is-speaking' : '';

  return (
    <div
      ref={trackBubble}
      role="status"
      aria-live="polite"
      data-testid="terpsi-speech-bubble"
      data-pet-interactive
      onMouseEnter={({ currentTarget }) => {
        pointerInside.current = true;
        onInteractionChange?.(currentTarget, true);
      }}
      onMouseLeave={({ currentTarget }) => {
        pointerInside.current = false;
        onInteractionChange?.(currentTarget, currentTarget.matches(':focus-within'));
      }}
      onFocus={({ currentTarget }) => onInteractionChange?.(currentTarget, true)}
      onBlur={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget)) onInteractionChange?.(currentTarget, pointerInside.current);
      }}
      onWheel={(event) => {
        if (!isPaginated || Math.abs(event.deltaY) < 4) return;
        event.preventDefault();
        const now = performance.now();
        if (now - wheelLockRef.current < 160) return;
        wheelLockRef.current = now;
        goPage(event.deltaY > 0 ? 1 : -1);
      }}
      className={`desktop-bubble-shell${stateClass}`}
    >
      <div className={`desktop-bubble-card${stateClass}`}>
        <GlassRefraction />
        <div className="desktop-bubble-head">
          <div className={`desktop-bubble-tag${isError ? ' is-error' : isSpeaking && !isLoading ? ' is-speaking' : ''}`}>
            {isReminderAlert ? (
              <>
                <BellRing className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{t('Reminder')}</span>
              </>
            ) : isSpeaking && !isLoading ? (
              <>
                <Volume2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{t('Speaking…')}</span>
              </>
            ) : (
              <>
                <span className="desktop-bubble-tag-dot" aria-hidden="true" />
                <span className="truncate">{petName}</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t('Dismiss bubble')}
            className="desktop-bubble-close"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="min-w-0">
          {isLoading ? (
            <div className="desktop-bubble-thinking">
              <span className="desktop-bubble-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span>{t('{name} is thinking…', { name: petName })}</span>
            </div>
          ) : (
            currentText && (
              <p
                className={`desktop-bubble-body${isError ? ' is-error' : ''}${isPaginated ? ' cursor-pointer select-text' : ''}`}
                onClick={isPaginated && safePage < totalPages - 1 ? () => goPage(1) : undefined}
                title={isPaginated && safePage < totalPages - 1 ? t('Click or scroll for next page') : undefined}
              >
                {currentText}
              </p>
            )
          )}

          {isPaginated && !isLoading && (
            <div className="desktop-bubble-pager">
              <div className="desktop-bubble-pager-nav">
                <button
                  type="button"
                  disabled={safePage <= 0}
                  onClick={() => goPage(-1)}
                  aria-label={t('Previous page')}
                  className="desktop-bubble-pager-btn"
                >
                  <ChevronLeft className="w-3 h-3" aria-hidden="true" />
                </button>
                <span className="font-mono-tabular text-[10.5px] text-[var(--bubble-muted)]">
                  {safePage + 1}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages - 1}
                  onClick={() => goPage(1)}
                  aria-label={t('Next page')}
                  className="desktop-bubble-pager-btn"
                >
                  <ChevronRight className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>
              <div className="desktop-bubble-pager-tools">
                <button
                  type="button"
                  onClick={handleCopy}
                  aria-label={t('Copy full text')}
                  title={copied ? t('Copied') : t('Copy full text')}
                  className="desktop-bubble-tool-btn"
                >
                  {copied ? <Check className="w-2.5 h-2.5 text-[#1c7d47]" aria-hidden="true" /> : <Copy className="w-2.5 h-2.5" aria-hidden="true" />}
                  <span>{copied ? t('Copied') : t('Copy')}</span>
                </button>
                {onExpandText && text && (
                  <button
                    type="button"
                    onClick={() => onExpandText(text)}
                    aria-label={t('Read full text in window')}
                    title={t('Read full text in Handbook')}
                    className="desktop-bubble-tool-btn"
                  >
                    <Maximize2 className="w-2.5 h-2.5" aria-hidden="true" />
                    <span>{t('Expand')}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {image && (
            <div className="mt-2 flex flex-col gap-1.5">
              <img
                src={imageUrl}
                alt={t('AI generated image')}
                className="w-full max-h-24 object-cover rounded-xl border border-[var(--glass-line)]"
              />
              <a
                href={imageUrl}
                download={`terpsi-${Date.now()}.${image.mime.split('/')[1]}`}
                className="desktop-bubble-link inline-flex items-center gap-1 text-[11px] font-medium hover:underline w-fit"
              >
                <Download className="w-3 h-3" aria-hidden="true" />
                {t('Save image')}
              </a>
            </div>
          )}

          {pendingTool && (
            <div className="mt-2 pt-2 border-t border-[var(--glass-divider)]">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[var(--glass-accent-deep)]">
                <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{t('Confirm Action · {name}', { name: pendingTool.serverName })}</span>
              </div>
              <p className="mt-0.5 whitespace-pre-wrap break-all text-[11px] leading-relaxed text-[var(--bubble-muted)]">{pendingTool.summary}</p>
              <div className="mt-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onApproveTool?.(pendingTool)}
                  className="desktop-primary desktop-bubble-action"
                >
                  <Check className="w-3 h-3" aria-hidden="true" />
                  {t('Allow')}
                </button>
                <button
                  type="button"
                  onClick={() => onRejectTool?.(pendingTool)}
                  className="desktop-secondary desktop-bubble-action"
                >
                  {t('Deny')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
