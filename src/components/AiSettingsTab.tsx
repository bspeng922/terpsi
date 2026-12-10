/**
 * AiSettingsTab — Manages AI providers, upstream model discovery, default model routing
 * (chat / image / TTS speech / STT transcribe), and live image/speech test benches.
 *
 * CALLING SPEC:
 *   <AiSettingsTab
 *     autoSpeakReplies={boolean}
 *     speechVoice={string}
 *     onToggleAutoSpeak={() => void}
 *     onSpeechVoiceChange={(voice: string) => void}
 *     onSettingsSaved={(settings: AiSettings) => void}
 *   />
 *   Side effects: Invokes window.terpsi IPC for get/save AI settings, model discovery, image, and speech.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  TestTubeDiagonal,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  AiSettings,
  AiSettingsDraft,
  GeneratedAudio,
  GeneratedImage,
  ModelSlot,
  ProviderProtocol,
} from '../desktop';
import { useI18n } from '../i18n';
import { ModelPicker } from './settings/ModelPicker';
import { StyledSelect, type SelectOption } from './settings/StyledSelect';

const BASE_URLS: Record<ProviderProtocol, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
};

const PROTOCOL_OPTIONS: readonly SelectOption[] = [
  { value: 'openai', label: 'OpenAI-Compatible', hint: 'Chat, /models, image, TTS/STT & realtime' },
  { value: 'anthropic', label: 'Anthropic-Compatible', hint: 'Messages chat & tool calling' },
];

const VOICE_OPTIONS: readonly SelectOption[] = [
  { value: 'alloy', label: 'alloy · Clear Neutral' },
  { value: 'nova', label: 'nova · Warm Lively' },
  { value: 'shimmer', label: 'shimmer · Bright Light' },
  { value: 'echo', label: 'echo · Calm Steady' },
  { value: 'fable', label: 'fable · Storyteller' },
  { value: 'onyx', label: 'onyx · Deep Resonant' },
];

const MODEL_SLOTS: { id: ModelSlot; label: string; hint: string; requiresOpenAi: boolean }[] = [
  { id: 'chat', label: 'Chat & Review', hint: 'Desktop chat, music commentary, and tool calling.', requiresOpenAi: false },
  { id: 'image', label: 'Image Generation', hint: 'OpenAI-compatible /images/generations endpoint.', requiresOpenAi: true },
  { id: 'speech', label: 'Text-to-Speech (TTS)', hint: 'OpenAI-compatible /audio/speech endpoint.', requiresOpenAi: true },
  { id: 'transcribe', label: 'Speech-to-Text (STT)', hint: 'OpenAI-compatible /audio/transcriptions for mic input.', requiresOpenAi: true },
  { id: 'realtime', label: 'Realtime Voice', hint: 'WebRTC /realtime/calls model for live voice chat.', requiresOpenAi: true },
];

interface AiSettingsTabProps {
  autoSpeakReplies: boolean;
  speechVoice: string;
  onToggleAutoSpeak: () => void;
  onSpeechVoiceChange: (voice: string) => void;
  onSettingsSaved?: (settings: AiSettings) => void;
}

function draftSignature(draft: AiSettingsDraft): string {
  return JSON.stringify({
    providers: draft.providers.map(({ id, name, protocol, baseUrl, apiKey, hasKey, models }) => ({
      id, name, protocol, baseUrl, apiKey: apiKey ?? null, hasKey, models: models ?? null,
    })),
    defaults: draft.defaults,
  });
}

function validateDraft(
  draft: AiSettingsDraft,
  saved: AiSettingsDraft | null,
  t: (enKey: string, vars?: Record<string, string | number>) => string,
): string[] {
  const issues: string[] = [];
  const ids = new Set<string>();
  for (const provider of draft.providers) {
    const label = provider.name.trim() || t('Unnamed Provider');
    if (!provider.name.trim()) issues.push(t('Every provider must have a name.'));
    if (ids.has(provider.id)) issues.push(t('Provider "{label}" has a duplicate ID.', { label }));
    ids.add(provider.id);
    try {
      const url = new URL(provider.baseUrl);
      if (!['http:', 'https:'].includes(url.protocol)) issues.push(t('{label}: API URL must use HTTP(S).', { label }));
      if (url.username || url.password || url.search || url.hash) issues.push(t('{label}: API URL cannot contain credentials, query params, or hash.', { label }));
      if (/\/(chat\/completions|images\/generations|audio\/speech|audio\/transcriptions|messages|realtime(?:\/calls)?|models)\/?$/.test(provider.baseUrl.replace(/\/+$/, ''))) {
        issues.push(t('{label}: Enter the base URL (e.g. ending in /v1), not a specific endpoint.', { label }));
      }
    } catch {
      issues.push(t('{label}: Invalid API URL format.', { label }));
    }
    const previous = saved?.providers.find(({ id }) => id === provider.id);
    if (previous && provider.apiKey === undefined && previous.hasKey &&
      (previous.baseUrl !== provider.baseUrl || previous.protocol !== provider.protocol)) {
      issues.push(t('{label}: Base URL or protocol changed. Re-enter the API key or clear it first.', { label }));
    }
  }
  for (const { id, label, requiresOpenAi } of MODEL_SLOTS) {
    const route = draft.defaults[id];
    if (!route) continue;
    const slotLabel = t(label);
    const provider = draft.providers.find(({ id: providerId }) => providerId === route.providerId);
    if (!provider) issues.push(t('The default provider for {slot} was removed. Please select another.', { slot: slotLabel }));
    else if (requiresOpenAi && provider.protocol !== 'openai') issues.push(t('{slot} only supports OpenAI-compatible providers.', { slot: slotLabel }));
    if (!route.model.trim()) issues.push(t('Please select or enter a model ID for {slot}.', { slot: slotLabel }));
  }
  return [...new Set(issues)];
}

export function AiSettingsTab({
  autoSpeakReplies,
  speechVoice,
  onToggleAutoSpeak,
  onSpeechVoiceChange,
  onSettingsSaved,
}: AiSettingsTabProps) {
  const { t } = useI18n();
  const [saved, setSaved] = useState<AiSettingsDraft | null>(null);
  const [draft, setDraft] = useState<AiSettingsDraft | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  const [expandedProviders, setExpandedProviders] = useState<Record<string, boolean>>({});
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [fetchingByProvider, setFetchingByProvider] = useState<Record<string, boolean>>({});
  const [fetchStatusByProvider, setFetchStatusByProvider] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [focusProviderId, setFocusProviderId] = useState<string | null>(null);

  const [showTestTools, setShowTestTools] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [image, setImage] = useState<GeneratedImage | null>(null);
  const [imageStatus, setImageStatus] = useState('');
  const [generatingImage, setGeneratingImage] = useState(false);

  const [ttsText, setTtsText] = useState(() => t('Hi there! I am ready to work and vibe to music with you!'));
  const [voiceDraft, setVoiceDraft] = useState(speechVoice);
  useEffect(() => { setVoiceDraft(speechVoice); }, [speechVoice]);
  const [speechAudio, setSpeechAudio] = useState<GeneratedAudio | null>(null);
  const [speechStatus, setSpeechStatus] = useState('');
  const [generatingSpeech, setGeneratingSpeech] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadError('');
    window.terpsi.getAiSettings().then(
      (settings) => {
        if (!active) return;
        setSaved(settings);
        setDraft(settings);
        setExpandedProviders(
          Object.fromEntries(settings.providers.map((p, idx) => [p.id, idx === 0 || !p.hasKey])),
        );
      },
      (error: Error) => { if (active) setLoadError(error.message); },
    );
    return () => { active = false; };
  }, [loadAttempt]);

  const issues = useMemo(() => (draft ? validateDraft(draft, saved, t) : []), [draft, saved, t]);
  const dirty = Boolean(draft && saved && draftSignature(draft) !== draftSignature(saved));
  const chatRoute = draft?.defaults.chat ?? null;
  const chatProvider = chatRoute ? draft?.providers.find(({ id }) => id === chatRoute.providerId) : undefined;
  const isPresetVoice = VOICE_OPTIONS.some((opt) => opt.value === speechVoice);

  if (!draft || !saved) {
    return (
      <div className="settings-section">
        <p role="status" className="settings-note">{loadError || t('Loading AI service settings...')}</p>
        {loadError && (
          <button type="button" className="desktop-secondary" onClick={() => setLoadAttempt((n) => n + 1)}>
            {t('Reload')}
          </button>
        )}
      </div>
    );
  }

  function updateProvider(id: string, changes: Partial<AiSettingsDraft['providers'][number]>) {
    setDraft((prev) => {
      if (!prev) return prev;
      const nextDefaults = { ...prev.defaults };
      if (changes.protocol === 'anthropic') {
        for (const { id: slot, requiresOpenAi } of MODEL_SLOTS) {
          if (requiresOpenAi && nextDefaults[slot]?.providerId === id) nextDefaults[slot] = null;
        }
      }
      return {
        providers: prev.providers.map((provider) => (provider.id === id ? { ...provider, ...changes } : provider)),
        defaults: nextDefaults,
      };
    });
    setStatus('');
  }

  function addProvider() {
    const id = crypto.randomUUID();
    setDraft((prev) => (prev ? {
      ...prev,
      providers: [...prev.providers, { id, name: '', protocol: 'openai', baseUrl: BASE_URLS.openai, hasKey: false }],
    } : prev));
    setExpandedProviders((prev) => ({ ...prev, [id]: true }));
    setFocusProviderId(id);
    setStatus('');
  }

  function removeProvider(id: string) {
    setDraft((prev) => {
      if (!prev) return prev;
      const defaults = { ...prev.defaults };
      for (const { id: slot } of MODEL_SLOTS) {
        if (defaults[slot]?.providerId === id) defaults[slot] = null;
      }
      return { providers: prev.providers.filter((provider) => provider.id !== id), defaults };
    });
    setStatus('');
  }

  async function handleFetchModels(providerId: string) {
    if (!draft) return;
    const provider = draft.providers.find((item) => item.id === providerId);
    if (!provider) return;
    setFetchingByProvider((prev) => ({ ...prev, [providerId]: true }));
    setFetchStatusByProvider((prev) => ({ ...prev, [providerId]: { ok: true, text: t('Fetching upstream model list...') } }));
    try {
      const models = await window.terpsi.fetchModels({
        id: provider.id,
        protocol: provider.protocol,
        baseUrl: provider.baseUrl.trim().replace(/\/+$/, ''),
        apiKey: provider.apiKey,
      });
      updateProvider(providerId, { models });
      setFetchStatusByProvider((prev) => ({
        ...prev,
        [providerId]: { ok: true, text: t('Fetched {count} upstream models (remember to click Save).', { count: models.length }) },
      }));
    } catch (error) {
      setFetchStatusByProvider((prev) => ({
        ...prev,
        [providerId]: { ok: false, text: error instanceof Error ? error.message : t('Failed to fetch model list.') },
      }));
    } finally {
      setFetchingByProvider((prev) => ({ ...prev, [providerId]: false }));
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || saving || !dirty || issues.length) return;
    setSaving(true);
    setStatus('');
    try {
      const next = await window.terpsi.saveAiSettings(draft);
      setSaved(next);
      setDraft(next);
      setStatus(t('AI service settings saved.'));
      onSettingsSaved?.(next);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t('Save failed.'));
    } finally {
      setSaving(false);
    }
  }

  async function generateImage(event: FormEvent) {
    event.preventDefault();
    if (generatingImage || !prompt.trim()) return;
    setGeneratingImage(true);
    setImageStatus(t('Generating image...'));
    try {
      setImage(await window.terpsi.generateImage(prompt.trim()));
      setImageStatus(t('Image generated.'));
    } catch (error) {
      setImageStatus(error instanceof Error ? error.message : t('Image generation failed.'));
    } finally {
      setGeneratingImage(false);
    }
  }

  async function generateSpeech(event: FormEvent) {
    event.preventDefault();
    if (generatingSpeech || !ttsText.trim()) return;
    setGeneratingSpeech(true);
    setSpeechStatus(t('Synthesizing speech...'));
    try {
      setSpeechAudio(await window.terpsi.generateSpeech({ text: ttsText.trim(), voice: speechVoice }));
      setSpeechStatus(t('Speech ready. Click play to preview.'));
    } catch (error) {
      setSpeechStatus(error instanceof Error ? error.message : t('Speech synthesis failed.'));
    } finally {
      setGeneratingSpeech(false);
    }
  }

  const imageUrl = image ? `data:${image.mime};base64,${image.base64}` : '';
  const speechUrl = speechAudio ? `data:${speechAudio.mime};base64,${speechAudio.base64}` : '';

  return (
    <div className="settings-stack">
      <div className="settings-statusbar" role="status" aria-live="polite">
        <div className="min-w-0">
          <span className="text-[var(--glass-text)] font-medium">
            {chatProvider
              ? t('Default Chat: {provider} · {model}', { provider: chatProvider.name, model: chatRoute?.model ?? '' })
              : t('No default Chat model configured yet; desktop chat is unavailable.')}
          </span>
        </div>
        <span className={dirty ? 'settings-dirty' : 'settings-clean'}>
          {saving ? t('Saving…') : dirty ? t('Unsaved changes') : t('Synced')}
        </span>
      </div>

      <form onSubmit={save} className="settings-stack" autoComplete="off">
        <section className="settings-section">
          <div className="settings-section-head">
            <div>
              <h2 className="settings-heading"><Sparkles size={15} aria-hidden="true" /> {t('Model Providers')}</h2>
              <p className="settings-note">
                {t('Supports OpenAI and Anthropic compatible endpoints. API keys are encrypted via OS keychain; fetch models to pick from dropdowns below.')}
              </p>
            </div>
            <button
              type="button"
              className="desktop-secondary desktop-compact-btn"
              disabled={saving || draft.providers.length >= 32}
              onClick={addProvider}
            >
              <Plus size={14} aria-hidden="true" /> {t('Add Provider')}
            </button>
          </div>

          {draft.providers.length === 0 && (
            <p className="settings-empty">{t('No providers yet. Click "Add Provider" above to configure an endpoint and fetch models.')}</p>
          )}

          <div className="provider-list">
            {draft.providers.map((provider, index) => {
              const keyWillClear = provider.apiKey === '';
              const isExpanded = expandedProviders[provider.id] ?? true;
              const isFetching = Boolean(fetchingByProvider[provider.id]);
              const fetchState = fetchStatusByProvider[provider.id];
              const isRevealed = Boolean(revealedKeys[provider.id]);
              const modelCount = provider.models?.length ?? 0;

              return (
                <div className="provider-accordion" key={provider.id}>
                  <div className="provider-accordion-head">
                    <button
                      type="button"
                      onClick={() => setExpandedProviders((prev) => ({ ...prev, [provider.id]: !isExpanded }))}
                      aria-expanded={isExpanded}
                      className="provider-accordion-toggle"
                    >
                      <ChevronDown
                        size={14}
                        className={`provider-accordion-chevron${isExpanded ? ' rotate-180' : ''}`}
                        aria-hidden="true"
                      />
                      <span className="provider-title">{provider.name || t('Provider {n}', { n: index + 1 })}</span>
                      <span className={`settings-badge ${provider.protocol === 'anthropic' ? 'settings-badge-rose' : 'settings-badge-blue'}`}>
                        {provider.protocol === 'anthropic' ? 'Anthropic' : 'OpenAI'}
                      </span>
                      <span className={`settings-badge ${provider.hasKey || keyWillClear ? 'settings-badge-green' : 'settings-badge-muted'}`}>
                        <KeyRound size={10} aria-hidden="true" />
                        {keyWillClear ? t('Clearing') : provider.hasKey ? t('Encrypted') : t('No Key')}
                      </span>
                      {modelCount > 0 && (
                        <span className="settings-badge settings-badge-gold">{t('{count} models', { count: modelCount })}</span>
                      )}
                    </button>

                    <div className="settings-actions">
                      <button
                        type="button"
                        disabled={saving || isFetching || !provider.baseUrl.trim()}
                        onClick={() => void handleFetchModels(provider.id)}
                        className="desktop-secondary desktop-compact-btn"
                      >
                        <RefreshCw size={12} className={isFetching ? 'motion-safe:animate-spin' : ''} aria-hidden="true" />
                        {isFetching ? t('Fetching…') : t('Fetch Models')}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => removeProvider(provider.id)}
                        aria-label={`${t('Remove Provider')} ${provider.name || index + 1}`}
                        className="desktop-icon-btn desktop-icon-danger"
                        title={t('Remove Provider')}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {fetchState && (
                    <p
                      role="status"
                      className={`px-3.5 pb-2 text-[11.5px] font-medium ${fetchState.ok ? 'text-[#1c7d47]' : 'text-[#c23a3a]'}`}
                    >
                      {fetchState.text}
                    </p>
                  )}

                  {isExpanded && (
                    <div className="provider-accordion-body">
                      <div className="settings-field">
                        <label htmlFor={`name-${provider.id}`}>{t('Provider Name')}</label>
                        <input
                          id={`name-${provider.id}`}
                          required
                          disabled={saving}
                          maxLength={80}
                          placeholder="e.g. OpenAI / OpenRouter / Ollama"
                          autoFocus={focusProviderId === provider.id}
                          value={provider.name}
                          onChange={(event) => updateProvider(provider.id, { name: event.target.value })}
                        />
                      </div>

                      <div className="settings-field">
                        <label htmlFor={`protocol-${provider.id}`}>{t('API Protocol')}</label>
                        <StyledSelect
                          id={`protocol-${provider.id}`}
                          disabled={saving}
                          value={provider.protocol}
                          options={PROTOCOL_OPTIONS.map((o) => ({ ...o, label: t(o.label), hint: o.hint ? t(o.hint) : undefined }))}
                          onChange={(nextValue) => {
                            const protocol = nextValue as ProviderProtocol;
                            updateProvider(provider.id, {
                              protocol,
                              baseUrl: provider.baseUrl === BASE_URLS[provider.protocol]
                                ? BASE_URLS[protocol]
                                : provider.baseUrl,
                            });
                          }}
                        />
                      </div>

                      <div className="settings-field settings-field-wide">
                        <label htmlFor={`url-${provider.id}`}>{t('API Base URL')}</label>
                        <input
                          id={`url-${provider.id}`}
                          type="url"
                          required
                          disabled={saving}
                          spellCheck={false}
                          maxLength={2048}
                          placeholder={BASE_URLS[provider.protocol]}
                          value={provider.baseUrl}
                          onChange={(event) => updateProvider(provider.id, { baseUrl: event.target.value })}
                        />
                      </div>

                      <div className="settings-field settings-field-wide">
                        <label htmlFor={`key-${provider.id}`}>{t('API Key')}</label>
                        <div className="input-with-trailing">
                          <input
                            id={`key-${provider.id}`}
                            type={isRevealed ? 'text' : 'password'}
                            disabled={saving}
                            autoComplete="new-password"
                            spellCheck={false}
                            maxLength={4096}
                            value={provider.apiKey ?? ''}
                            placeholder={provider.hasKey ? t('Leave blank to keep existing encrypted key') : t('Optional for local keyless endpoints (e.g. Ollama)')}
                            onChange={(event) => updateProvider(provider.id, { apiKey: event.target.value || undefined })}
                          />
                          <button
                            type="button"
                            onClick={() => setRevealedKeys((prev) => ({ ...prev, [provider.id]: !isRevealed }))}
                            aria-label={isRevealed ? t('Hide Key') : t('Show Key')}
                            className="input-trailing-btn"
                          >
                            {isRevealed ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                          </button>
                        </div>
                        <div className="settings-field-footer">
                          <span className="settings-note">
                            {keyWillClear
                              ? t('Saving will delete the stored encrypted key for this provider.')
                              : provider.hasKey
                                ? t('Encrypted in OS keychain; re-enter if you change Base URL or protocol.')
                                : t('Keys are never stored in plaintext or echoed back to the UI.')}
                          </span>
                          {provider.hasKey && !keyWillClear && (
                            <button
                              type="button"
                              className="text-xs font-medium text-[#c23a3a] hover:underline cursor-pointer"
                              onClick={() => updateProvider(provider.id, { apiKey: '' })}
                            >
                              {t('Clear Key')}
                            </button>
                          )}
                          {keyWillClear && (
                            <button
                              type="button"
                              className="text-xs font-medium text-[var(--glass-accent-deep)] hover:underline cursor-pointer"
                              onClick={() => updateProvider(provider.id, { apiKey: undefined })}
                            >
                              {t('Undo Clear')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="settings-section">
          <h2 className="settings-heading"><Sparkles size={15} aria-hidden="true" /> {t('Default Model Routing')}</h2>
          <p className="settings-note">
            {t('Assign a default provider and model for each capability. Fetch models above to select directly from upstream lists.')}
          </p>

          <div className="slot-grid">
            {MODEL_SLOTS.map(({ id, label, hint, requiresOpenAi }) => {
              const selected = draft.defaults[id];
              const eligibleProviders = draft.providers.filter(
                (provider) => !requiresOpenAi || provider.protocol === 'openai',
              );
              const providerOptions: SelectOption[] = [
                { value: '', label: t('Not configured') },
                ...eligibleProviders.map((provider, idx) => ({
                  value: provider.id,
                  label: provider.name || t('Provider {n}', { n: idx + 1 }),
                  badge: provider.protocol === 'anthropic' ? 'Anthropic' : 'OpenAI',
                })),
              ];
              const activeProvider = selected
                ? draft.providers.find((provider) => provider.id === selected.providerId)
                : undefined;

              return (
                <div className="slot-card" key={id}>
                  <div className="slot-card-header">
                    <span className="slot-card-title">{t(label)}</span>
                    <span className="settings-note">{t(hint)}</span>
                  </div>

                  <div className="slot-card-fields">
                    <div className="settings-field">
                      <label htmlFor={`provider-${id}`}>{t('Provider')}</label>
                      <StyledSelect
                        id={`provider-${id}`}
                        disabled={saving}
                        value={selected?.providerId ?? ''}
                        options={providerOptions}
                        onChange={(nextProviderId) => {
                          const target = draft.providers.find((p) => p.id === nextProviderId);
                          const currentModel = selected?.model ?? '';
                          const autoModel = currentModel || target?.models?.[0] || '';
                          setDraft({
                            ...draft,
                            defaults: {
                              ...draft.defaults,
                              [id]: nextProviderId ? { providerId: nextProviderId, model: autoModel } : null,
                            },
                          });
                          setStatus('');
                        }}
                      />
                    </div>

                    <div className="settings-field">
                      <label htmlFor={`model-${id}`}>{t('Model')}</label>
                      <ModelPicker
                        id={`model-${id}`}
                        value={selected?.model ?? ''}
                        models={activeProvider?.models ?? []}
                        disabled={saving || !selected}
                        fetching={Boolean(activeProvider && fetchingByProvider[activeProvider.id])}
                        canFetch={Boolean(activeProvider?.baseUrl.trim())}
                        placeholder={selected ? 'e.g. gpt-4o-mini / tts-1 / dall-e-3' : t('Select a provider first')}
                        onChange={(model) => {
                          if (!selected) return;
                          setDraft({
                            ...draft,
                            defaults: { ...draft.defaults, [id]: { ...selected, model } },
                          });
                          setStatus('');
                        }}
                        onFetchModels={() => {
                          if (activeProvider) void handleFetchModels(activeProvider.id);
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="settings-section">
          <h2 className="settings-heading"><Volume2 size={15} aria-hidden="true" /> {t('Voice & Read-Aloud')}</h2>
          <div className="settings-row">
            <div className="settings-row-copy">
              <span className="settings-row-title">{t('Auto-speak chat replies')}</span>
              <span className="settings-note">{t('Read speech bubble replies aloud automatically once a TTS model is configured.')}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoSpeakReplies}
              aria-label={t('Auto-speak chat replies')}
              onClick={onToggleAutoSpeak}
              className="settings-switch"
            >
              <span />
            </button>
          </div>

          <div className="settings-grid-2">
            <div className="settings-field">
              <label htmlFor="terpsi-tts-voice-preset">{t('Preset Voice')}</label>
              <StyledSelect
                id="terpsi-tts-voice-preset"
                value={isPresetVoice ? speechVoice : '__custom__'}
                options={[...VOICE_OPTIONS.map((o) => ({ ...o, label: t(o.label) })), { value: '__custom__', label: t('Custom voice ID…') }]}
                onChange={(val) => {
                  if (val !== '__custom__') onSpeechVoiceChange(val);
                }}
              />
            </div>
            <div className="settings-field">
              <label htmlFor="terpsi-tts-voice-custom">{t('Voice ID (supports custom voices)')}</label>
              <input
                id="terpsi-tts-voice-custom"
                type="text"
                maxLength={64}
                spellCheck={false}
                value={voiceDraft}
                placeholder="e.g. alloy / nova / en-US-JennyNeural"
                onChange={(event) => {
                  const val = event.target.value.slice(0, 64);
                  setVoiceDraft(val);
                  if (val.trim()) onSpeechVoiceChange(val.trim());
                }}
                onBlur={() => {
                  if (!voiceDraft.trim()) {
                    setVoiceDraft('alloy');
                    onSpeechVoiceChange('alloy');
                  }
                }}
              />
            </div>
          </div>
        </section>

        {issues.length > 0 && (
          <ul className="settings-issues" role="alert">
            {issues.map((issue) => <li key={issue}>{issue}</li>)}
          </ul>
        )}

        <div className="settings-savebar">
          <p className="settings-note" role="status">{status || (dirty ? t('You have unsaved provider or routing changes.') : t('All AI settings are synced.'))}</p>
          <button type="submit" className="desktop-primary" disabled={saving || !dirty || issues.length > 0}>
            <Save size={14} aria-hidden="true" /> {saving ? t('Saving…') : t('Save AI Settings')}
          </button>
        </div>
      </form>

      <section className="settings-section">
        <details open={showTestTools} onToggle={(event) => setShowTestTools(event.currentTarget.open)}>
          <summary className="settings-summary">
            <TestTubeDiagonal size={15} aria-hidden="true" />
            {t('Model Test Bench (Image & TTS)')}
            <ChevronDown size={14} className="settings-summary-chevron" aria-hidden="true" />
          </summary>

          <div className="settings-stack settings-subsection">
            <form onSubmit={generateImage} className="settings-stack">
              <div className="settings-field">
                <label htmlFor="image-prompt">{t('Test Image Model')}</label>
                <textarea
                  id="image-prompt"
                  rows={2}
                  maxLength={4000}
                  placeholder={t('Describe an image to test your saved default Image model')}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                />
              </div>
              <div className="settings-actions">
                <button type="submit" className="desktop-secondary" disabled={generatingImage || !prompt.trim()}>
                  <ImagePlus size={14} aria-hidden="true" /> {generatingImage ? t('Generating…') : t('Test Image')}
                </button>
                <p className="settings-note" role="status">{imageStatus}</p>
              </div>
              {image && (
                <figure className="generated-image">
                  <img src={imageUrl} alt={t('AI generated image')} />
                  <a className="desktop-secondary" href={imageUrl} download={`terpsi-image.${image.mime.split('/')[1]}`}>
                    <Download size={14} aria-hidden="true" /> {t('Save image')}
                  </a>
                </figure>
              )}
            </form>

            <hr className="border-[var(--glass-divider)]" />

            <form onSubmit={generateSpeech} className="settings-stack">
              <div className="settings-field">
                <label htmlFor="speech-test-text">{t('Test Speech Model (TTS)')}</label>
                <textarea
                  id="speech-test-text"
                  rows={2}
                  maxLength={4000}
                  placeholder={t('Enter sample text to test your saved default TTS model')}
                  value={ttsText}
                  onChange={(event) => setTtsText(event.target.value)}
                />
              </div>
              <div className="settings-actions">
                <button type="submit" className="desktop-secondary" disabled={generatingSpeech || !ttsText.trim()}>
                  <Volume2 size={14} aria-hidden="true" /> {generatingSpeech ? t('Synthesizing…') : t('Test Speech')}
                </button>
                <p className="settings-note" role="status">{speechStatus}</p>
              </div>
              {speechAudio && (
                <audio controls src={speechUrl} className="w-full h-9" />
              )}
            </form>
          </div>
        </details>
      </section>
    </div>
  );
}
