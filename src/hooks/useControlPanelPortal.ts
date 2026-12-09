/**
 * useControlPanelPortal — Manages the detached companion handbook popup window,
 * stylesheet synchronization, title sync, and visibility state.
 *
 * CALLING SPEC:
 *   const { panelDocument, panelVisible, openPanel, closePanel } = useControlPanelPortal({ bridge, petName, setActiveSection });
 *   Side effects: Opens popup window via window.open and syncs stylesheets via prepareControlPanel.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesktopBridge, PanelTab } from '../desktop';
import { useI18n } from '../i18n';
import { prepareControlPanel } from '../utils/panelWindow';

interface UseControlPanelPortalOptions {
  bridge: DesktopBridge;
  petName: string;
  setActiveSection: (tab: PanelTab) => void;
}

export function useControlPanelPortal({ bridge, petName, setActiveSection }: UseControlPanelPortalOptions) {
  const { locale, t } = useI18n();
  const [panelDocument, setPanelDocument] = useState<Document | null>(null);
  const [panelVisible, setPanelVisible] = useState(false);
  const controlRef = useRef<Window | null>(null);
  const stylesCleanupRef = useRef<(() => void) | undefined>(undefined);

  const openPanel = useCallback((tab?: PanelTab) => {
    if (!controlRef.current || controlRef.current.closed) {
      const panel = window.open('about:blank', 'terpsi-control');
      if (!panel) return;
      controlRef.current = panel;
      stylesCleanupRef.current?.();
      stylesCleanupRef.current = prepareControlPanel(panel);
      setPanelDocument(panel.document);
    }
    if (tab) setActiveSection(tab);
    bridge.showPanel();
  }, [bridge, setActiveSection]);

  const closePanel = useCallback(() => {
    controlRef.current?.close();
  }, []);

  useEffect(() => {
    if (!panelDocument) return;
    panelDocument.title = t("{name}'s Partner Handbook", { name: petName });
    panelDocument.documentElement.lang = locale;
  }, [locale, panelDocument, petName, t]);

  useEffect(() => {
    const unsubOpen = bridge.onOpenPanel(openPanel);
    const unsubVis = bridge.onPanelVisibility(setPanelVisible);
    return () => {
      stylesCleanupRef.current?.();
      unsubOpen();
      unsubVis();
    };
  }, [bridge, openPanel]);

  return { panelDocument, panelVisible, openPanel, closePanel } as const;
}
