/**
 * PanelWindow — Prepares the detached light-theme control panel document and incrementally
 * syncs Vite/CSS stylesheets (including production lazy-loaded chunks) without FOUC.
 *
 * CALLING SPEC:
 *   prepareControlPanel(panelWindow: Window) -> () => void (cleanup observer)
 *   Side effects: Sets popup document language/class and mirrors stylesheet nodes from main head.
 */
export function prepareControlPanel(panel: Window): () => void {
  const doc = panel.document;
  doc.documentElement.lang = 'zh-CN';
  doc.body.className = 'desktop-panel-body';

  const cloned = new Map<Element, Element>();

  const syncStyles = () => {
    const sources = new Set(document.head.querySelectorAll('style, link[rel="stylesheet"]'));
    for (const [src, dst] of cloned) {
      if (!sources.has(src)) {
        dst.remove();
        cloned.delete(src);
      }
    }
    for (const src of sources) {
      const existing = cloned.get(src);
      if (existing) {
        if (src.tagName === 'STYLE' && existing.textContent !== src.textContent) {
          existing.textContent = src.textContent;
        }
        continue;
      }
      const dst = doc.importNode(src, true);
      if (dst.tagName === 'LINK') {
        (dst as HTMLLinkElement).href = (src as HTMLLinkElement).href;
      }
      doc.head.appendChild(dst);
      cloned.set(src, dst);
    }
  };

  syncStyles();
  // Always observe <head> in both DEV and PROD so React.lazy CSS chunks sync automatically
  const observer = new MutationObserver(syncStyles);
  observer.observe(document.head, { childList: true, characterData: import.meta.env.DEV, subtree: import.meta.env.DEV });
  return () => {
    observer.disconnect();
    cloned.clear();
  };
}
