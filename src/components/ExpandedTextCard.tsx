/**
 * ExpandedTextCard — Full-width readable reply viewer shown inside the Companion Panel
 * when the user expands a long paginated speech bubble from the desktop pet.
 *
 * CALLING SPEC:
 *   <ExpandedTextCard petName text onClose />
 *   Side effects: Optional clipboard copy on user click.
 */
import { useEffect, useRef, useState } from 'react';
import { Check, Copy, MessageSquareText, X } from 'lucide-react';
import { useI18n } from '../i18n';

interface ExpandedTextCardProps {
  petName: string;
  text: string;
  onClose: () => void;
}

export function ExpandedTextCard({ petName, text, onClose }: ExpandedTextCardProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(0);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  function copy() {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => {});
  }

  return (
    <section className="settings-section" aria-label={t("{name}'s Full Reply", { name: petName })}>
      <div className="settings-section-head">
        <div>
          <h2 className="settings-heading">
            <MessageSquareText size={15} aria-hidden="true" /> {t("{name}'s Full Reply", { name: petName })}
          </h2>
        </div>
        <div className="settings-actions">
          <button type="button" className="desktop-secondary desktop-compact-btn" onClick={copy}>
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            {copied ? t('Copied') : t('Copy full text')}
          </button>
          <button type="button" className="desktop-secondary desktop-compact-btn" onClick={onClose} aria-label={t('Close')}>
            <X size={13} aria-hidden="true" /> {t('Close')}
          </button>
        </div>
      </div>
      <div className="rounded-lg border border-[#e5e8ef] bg-[#f9fafc] px-4 py-3 text-[13px] leading-relaxed text-[#181d27] whitespace-pre-wrap break-words max-h-72 overflow-y-auto terpsi-scroll">
        {text}
      </div>
    </section>
  );
}
