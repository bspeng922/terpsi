/**
 * useAiInteractions — Handles AI chat completion, third-party MCP tools, proactive reactions,
 * special holiday greetings, music commentary, habit analysis, and approval queues.
 *
 * CALLING SPEC:
 *   const aiOps = useAiInteractions({ ... });
 *   Side effects: Calls window.terpsi AI/MCP IPC methods and updates message/tool/behavior states.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { subscribeCompanionChanged } from '../utils/companionBus';
import type { AgentSkillRun, ChatContext, DesktopBridge, DesktopEdgeState, GeneratedImage } from '../desktop';
import { readCompanionSettings, type CompanionSettingsPatch } from '../engine/companionSettings';
import { parseEmotionActionTags } from '../engine/emotionParser';
import { requiresToolApproval } from '../engine/mcpManager';
import { formatRemainingTime } from '../engine/reminderScheduler';
import { getSkillChatTools } from '../engine/skills';
import {
  detectSpecialOccasion,
  getLocalGreetingFallback,
  markGreetingSentToday,
  wasGreetingSentToday,
} from '../engine/specialDays';
import { buildBehaviorSummary, type HabitCategory, type UserBehaviorProfile } from '../engine/userBehavior';
import { getAppLocale, translateText } from '../i18n';
import type { BubbleSource } from './usePetSpeech';
import type {
  ActionType,
  AudioAnalysisFrame,
  AvatarId,
  ChatMessage,
  DanceState,
  EmotionType,
  McpServerConfig,
  PendingToolCall,
  PersonaId,
  ReminderItem,
  SpecialDateItem,
  TrackInfo,
} from '../types/terpsi';

const AI_REACTION_COOLDOWN_MS = 22_000;

type PendingCallWithServer = PendingToolCall & {
  externalServer?: McpServerConfig;
  fileToken?: string;
  chatContext: ChatContext;
};

type PromptHistory = {
  revision?: number;
  lastMemoryId?: string;
  items: Pick<ChatMessage, 'role' | 'text'>[];
};

function findAwakeExternalSkill(servers: McpServerConfig[], expected: McpServerConfig, toolName: string) {
  return servers.find((server) => server.id === expected.id && server.enabled
    && server.transport !== 'builtin' && server.transport === expected.transport
    && server.endpoint === expected.endpoint && server.command === expected.command
    && JSON.stringify(server.headers) === JSON.stringify(expected.headers)
    && JSON.stringify(server.args) === JSON.stringify(expected.args)
    && getSkillChatTools(server).some((tool) => tool.name === toolName));
}

interface UseAiInteractionsOptions {
  bridge: DesktopBridge;
  petName: string;
  persona: PersonaId;
  personaDescription: string;
  hasChatModel: boolean;
  enableAiProactive: boolean;
  mcpServers: McpServerConfig[];
  reminders: ReminderItem[];
  customSpecialDates: SpecialDateItem[];
  safetyMode: boolean;
  audioFrame: AudioAnalysisFrame;
  currentTrack: TrackInfo;
  danceStage: DanceState['stage'];
  avatarId: AvatarId;
  behaviorProfile: UserBehaviorProfile;
  companionSettings: CompanionSettingsPatch;
  customMotions?: Array<{ id: string; name: string; format: string; description?: string }>;
  onWake: () => void;
  onTriggerStage: (action: ActionType, emotion: EmotionType, seconds: number) => void;
  onExecuteBuiltinTool: (toolName: string, args: Record<string, unknown>) => Promise<string> | string;
  onShowBubble: (text: string | null, source?: BubbleSource, image?: GeneratedImage | null) => void;
  onShowNotice: (text: string, isError?: boolean) => void;
  onClearBubble: () => void;
  onClearBubbleImage: () => void;
  onSpeakReply: (text: string) => Promise<void>;
  onStopSpeech: () => void;
  onRecordChat: () => void;
  onAddHabitNote: (category: HabitCategory, text: string) => void;
  onApplyAnalysis: (summary: string, insights: Array<{ category: HabitCategory; note: string }>) => void;
}

export function useAiInteractions(opts: UseAiInteractionsOptions) {
  const {
    bridge,
    petName,
    persona,
    personaDescription,
    hasChatModel,
    enableAiProactive,
    mcpServers,
    reminders,
    customSpecialDates,
    safetyMode,
    audioFrame,
    currentTrack,
    danceStage,
    avatarId,
    behaviorProfile,
    companionSettings,
    customMotions = [],
    onWake,
    onTriggerStage,
    onShowBubble,
    onShowNotice,
    onClearBubble,
    onClearBubbleImage,
    onSpeakReply,
    onStopSpeech,
    onRecordChat,
    onAddHabitNote,
    onApplyAnalysis,
  } = opts;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [toolQueue, setToolQueue] = useState<PendingCallWithServer[]>([]);
  const [analyzingHabits, setAnalyzingHabits] = useState(false);
  const [analyzeHabitsStatus, setAnalyzeHabitsStatus] = useState('');

  const requestInFlight = useRef(false);
  const revision = useRef(0);
  const habitRevision = useRef(0);
  const promptHistory = useRef<PromptHistory>({ items: [] });
  const analysisRequest = useRef<symbol | null>(null);
  const latest = useRef(opts);
  latest.current = opts;
  const lastProactiveAtRef = useRef(0);
  const pendingTool = toolQueue[0] ?? null;
  const isBusy = useCallback(() => requestInFlight.current || Boolean(pendingTool), [pendingTool]);

  const applyMemoryCalls = useCallback((
    calls: Array<{ name: string; args: Record<string, unknown> }>,
    expectedMemoryRevision: number,
  ) => {
    if (habitRevision.current !== expectedMemoryRevision) return;
    for (const call of calls) {
      if (call.name === 'record_user_habit' && typeof call.args.note === 'string') {
        const cat = (['habit', 'feedback', 'preference'].includes(String(call.args.category))
          ? call.args.category
          : 'habit') as HabitCategory;
        onAddHabitNote(cat, call.args.note);
      }
    }
  }, [onAddHabitNote]);

  const triggerProactiveAi = useCallback(async (
    event: 'pat_head' | 'poke' | 'edge' | 'idle',
    fallbackLine: string,
    fallbackAction: ActionType,
    fallbackEmotion: EmotionType,
    edgeSides?: DesktopEdgeState['edges'],
    canPresent?: () => boolean,
  ) => {
    const now = Date.now();
    if (!hasChatModel || !enableAiProactive || requestInFlight.current || pendingTool || now - lastProactiveAtRef.current < AI_REACTION_COOLDOWN_MS) {
      onTriggerStage(fallbackAction, fallbackEmotion, 2.5);
      onShowBubble(fallbackLine, 'chatter');
      return;
    }
    lastProactiveAtRef.current = now;
    const expectedRevision = revision.current;
    const expectedMemoryRevision = habitRevision.current;
    try {
      const response = await bridge.reactToInteraction({
        event,
        persona,
        petName,
        personaDescription,
        locale: getAppLocale(),
        behaviorSummary: buildBehaviorSummary(behaviorProfile),
        edgeSides,
      });
      if (revision.current !== expectedRevision || requestInFlight.current || canPresent?.() === false) return;
      applyMemoryCalls(response.functionCalls, expectedMemoryRevision);
      const parsed = parseEmotionActionTags(response.reply);
      const reply = parsed.cleanText || fallbackLine;
      onTriggerStage(
        parsed.action !== 'none' ? parsed.action : fallbackAction,
        parsed.emotion !== 'neutral' ? parsed.emotion : fallbackEmotion,
        2.8,
      );
      onShowBubble(reply, 'chatter');
    } catch {
      if (revision.current !== expectedRevision || requestInFlight.current || canPresent?.() === false) return;
      onTriggerStage(fallbackAction, fallbackEmotion, 2.5);
      onShowBubble(fallbackLine, 'chatter');
    }
  }, [
    applyMemoryCalls, behaviorProfile, bridge, enableAiProactive, hasChatModel,
    onShowBubble, onTriggerStage, pendingTool, persona, personaDescription, petName,
  ]);

  const sendSpecialGreeting = useCallback(async (manual = false) => {
    if (requestInFlight.current || pendingTool) return;
    const now = new Date();
    const detected = detectSpecialOccasion(now, customSpecialDates);
    if (!detected && !manual) return;
    const occasion = detected ?? {
      id: 'daily_care',
      name: translateText('Daily Check-in'),
      type: 'care' as const,
      dateLabel: new Intl.DateTimeFormat(getAppLocale(), { year: 'numeric', month: 'short', day: 'numeric' }).format(now),
      isComfort: true,
      fallbackGreeting: translateText('Remember to take good care of yourself today—no matter how busy things get, {name} is right here beside you!'),
    };
    if (!manual && wasGreetingSentToday(occasion.id, now)) return;
    markGreetingSentToday(occasion.id, now);

    const fallback = getLocalGreetingFallback(occasion, petName);
    if (!hasChatModel) {
      onTriggerStage('heart_hands', 'happy', 3.2);
      onShowBubble(fallback, 'chatter');
      return;
    }
    const expectedRevision = revision.current;
    try {
      const response = await bridge.specialGreeting({
        occasionName: occasion.name,
        occasionType: occasion.type,
        dateLabel: occasion.dateLabel,
        isComfort: occasion.isComfort,
        persona,
        petName,
        personaDescription,
        locale: getAppLocale(),
        behaviorSummary: buildBehaviorSummary(behaviorProfile),
      });
      if (revision.current !== expectedRevision || requestInFlight.current) return;
      const parsed = parseEmotionActionTags(response.reply);
      const text = parsed.cleanText || fallback;
      onTriggerStage(parsed.action !== 'none' ? parsed.action : 'heart_hands', parsed.emotion, 3.2);
      onShowBubble(text, 'chat');
      void onSpeakReply(text);
    } catch {
      if (revision.current !== expectedRevision || requestInFlight.current) return;
      onTriggerStage('heart_hands', 'happy', 3.2);
      onShowBubble(fallback, 'chatter');
    }
  }, [
    behaviorProfile, bridge, customSpecialDates, hasChatModel, onShowBubble,
    onSpeakReply, onTriggerStage, pendingTool, persona, personaDescription, petName,
  ]);

  const handleRequestCommentary = useCallback(async () => {
    if (requestInFlight.current || pendingTool) return;
    const expectedRevision = ++revision.current;
    requestInFlight.current = true;
    onWake();
    setIsSendingChat(true);
    try {
      const response = await bridge.commentary({
        trackTitle: currentTrack.title,
        genre: currentTrack.genre,
        bpm: currentTrack.bpm,
        persona,
        petName,
        personaDescription,
        locale: getAppLocale(),
      });
      if (revision.current !== expectedRevision) return;
      const parsed = parseEmotionActionTags(response.reply);
      const displayText = parsed.cleanText || response.reply.trim();
      onTriggerStage(parsed.action, parsed.emotion, 2.8);
      onShowBubble(displayText, 'chat');
      void onSpeakReply(displayText);
    } catch (error) {
      if (revision.current === expectedRevision) onShowNotice(error instanceof Error ? error.message : translateText('Unable to comment on this track right now.'), true);
    } finally {
      if (revision.current === expectedRevision) {
        requestInFlight.current = false;
        setIsSendingChat(false);
      }
    }
  }, [bridge, currentTrack, onShowBubble, onShowNotice, onSpeakReply, onTriggerStage, onWake, pendingTool, persona, petName, personaDescription]);

  const handleSendMessage = useCallback(async (text: string, preferredSkill?: AgentSkillRun) => {
    if (requestInFlight.current || toolQueue.length || !text.trim()) return;
    const expectedRevision = ++revision.current;
    const expectedMemoryRevision = habitRevision.current;
    const requestId = crypto.randomUUID();
    const approvals: PendingCallWithServer[] = [];
    let queued = false;
    requestInFlight.current = true;
    onStopSpeech();
    onRecordChat();
    setMessages((previous) => [...previous, { id: requestId, role: 'user', text, timestamp: Date.now() }]);
    onWake();
    setIsSendingChat(true);
    onClearBubbleImage();
    onTriggerStage('think', 'thinking', 4);

    try {
      const enabledBuiltins = mcpServers.filter((server) => server.enabled && server.transport === 'builtin');
      const enabledExternals = mcpServers.filter((server) => server.enabled && server.transport !== 'builtin');
      const externalTools = enabledExternals.flatMap((server) =>
        getSkillChatTools(server).map((tool) => ({
          serverId: server.id,
          serverName: server.name,
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
      );
      const activeReminders = reminders.filter((reminder) => !reminder.dismissed && !reminder.triggered);
      const data = await bridge.chat({
        message: text,
        requestId,
        preferredSkill,
        historyRevision: promptHistory.current.revision,
        lastMemoryId: promptHistory.current.lastMemoryId,
        persona,
        petName,
        personaDescription,
        locale: getAppLocale(),
        enabledServers: enabledBuiltins.map((server) => server.id),
        externalTools,
        history: promptHistory.current.items,
        context: {
          isPlaying: audioFrame.isPlaying,
          trackTitle: currentTrack.title,
          bpm: audioFrame.isPlaying ? audioFrame.bpm : currentTrack.bpm,
          danceStage,
          avatarId,
          companionSettings,
          behaviorSummary: buildBehaviorSummary(behaviorProfile),
          activeReminders: activeReminders.slice(0, 20).map((reminder) => ({
            title: reminder.title,
            remaining: formatRemainingTime(reminder.triggerAt, Date.now()),
          })),
          customMotions: customMotions.slice(0, 40),
        },
      });
      if (revision.current !== expectedRevision) return;
      const chatContext = { memoryRevision: data.memoryRevision, skillRun: data.skillRun, fileRevision: data.fileRevision };
      async function contextIsCurrent() {
        if (revision.current !== expectedRevision) return false;
        if (!await bridge.checkChatContext(chatContext)) throw new Error(translateText('The workspace folder, diary, or skills changed during this turn. Please try again.'));
        return revision.current === expectedRevision;
      }
      if (!await contextIsCurrent()) return;
      const parsed = parseEmotionActionTags(data.reply);
      const toolResults: string[] = [];
      let generatedImage: GeneratedImage | null = null;

      applyMemoryCalls(data.functionCalls, expectedMemoryRevision);
      for (const call of data.functionCalls) {
        if (call.name === 'record_user_habit') continue;
        if (!await contextIsCurrent()) return;
        if (call.name.startsWith('file_') && data.fileRevision) {
          try {
            const prepared = await bridge.prepareFileAction({ name: call.name, args: call.args, context: chatContext });
            if ('token' in prepared) {
              approvals.push({ id: call.id, toolName: call.name, serverName: translateText('File Assistant'), summary: prepared.summary,
                args: {}, fileToken: prepared.token, chatContext });
            } else {
              toolResults.push(prepared.result);
            }
          } catch (error) {
            toolResults.push(error instanceof Error ? error.message : translateText('Could not prepare the file action.'));
          }
          continue;
        }
        const current = latest.current;
        const confirm = safetyMode || current.safetyMode;
        if (call.serverId && call.externalToolName) {
          const expected = enabledExternals.find((entry) => entry.id === call.serverId);
          const server = expected && findAwakeExternalSkill(current.mcpServers, expected, call.externalToolName);
          if (!server) continue;
          if (confirm) {
            approvals.push({
              id: call.id,
              toolName: call.externalToolName,
              serverName: server.name,
              summary: translateText('Use external skill tool "{tool}"', { tool: call.externalToolName }),
              args: call.args,
              externalServer: server,
              chatContext,
            });
          } else {
            try {
              const out = await bridge.callMcpTool({
                server: {
                  transport: server.transport as 'http' | 'stdio',
                  endpoint: server.endpoint,
                  headers: server.headers,
                  command: server.command,
                  args: server.args,
                },
                toolName: call.externalToolName,
                args: call.args,
                chatContext,
              });
              toolResults.push(out);
            } catch (extErr) {
              toolResults.push(translateText('"{name}" could not help just now. {detail}', {
                name: server.name,
                detail: extErr instanceof Error ? extErr.message : translateText('MCP call failed.'),
              }));
            }
          }
          continue;
        }
        const owner = current.mcpServers.find((server) => server.enabled && server.transport === 'builtin'
          && server.tools.some((tool) => tool.name === call.name));
        if (!owner) continue;
        if (call.name === 'generate_image' && typeof call.args.prompt === 'string') {
          try {
            generatedImage = await bridge.generateImage(call.args.prompt, chatContext);
            toolResults.push(translateText('Your image is ready!'));
          } catch (imgErr) {
            toolResults.push(imgErr instanceof Error ? imgErr.message : translateText('Image generation failed.'));
          }
          continue;
        }
        if (requiresToolApproval(call.name, [owner], confirm)) {
          let summary: string;
          try {
            summary = call.name === 'create_reminder'
              ? translateText('Create reminder "{title}" ({when})', {
                title: String(call.args.title ?? ''),
                when: String(call.args.trigger_at ?? translateText('in {seconds}s', { seconds: Number(call.args.delay_seconds ?? 0) })),
              })
              : call.name === 'update_companion_settings'
                ? readCompanionSettings(call.args).summary
                : translateText('Cancel reminders matching "{keyword}"', { keyword: String(call.args.title_keyword ?? '') });
          } catch (summaryErr) {
            toolResults.push(summaryErr instanceof Error ? summaryErr.message : translateText('Action arguments failed validation.'));
            continue;
          }
          approvals.push({ id: call.id, toolName: call.name, serverName: owner.name, summary, args: call.args, chatContext });
        } else {
          toolResults.push(await current.onExecuteBuiltinTool(call.name, call.args));
        }
      }
      if (data.functionCalls.length && !await contextIsCurrent()) return;
      const ranPresetMotion = data.functionCalls.some((call) => call.name === 'trigger_dance_move');
      const ranCustomMotion = data.functionCalls.some((call) => call.name === 'perform_custom_motion');
      const reply = [parsed.cleanText, ...toolResults].filter(Boolean).join(data.fileRevision ? '\n' : ' ') ||
        (approvals.length ? translateText('This step needs your confirmation.') : translateText('Got it!'));
      const prior = promptHistory.current.revision === data.memoryRevision ? promptHistory.current.items : [];
      promptHistory.current = {
        revision: data.memoryRevision,
        lastMemoryId: data.memoryFactId,
        items: data.local || data.fileRevision ? prior : [...prior, { role: 'user' as const, text }, { role: 'assistant' as const, text: reply }].slice(-6),
      };
      if (!ranCustomMotion && (parsed.action !== 'none' || (!ranPresetMotion && parsed.emotion !== 'neutral'))) {
        onTriggerStage(parsed.action, parsed.emotion, 2.8);
      }
      setToolQueue(approvals);
      queued = true;
      onShowBubble(reply, 'chat', generatedImage);
      setMessages((previous) => [...previous, {
        id: crypto.randomUUID(),
        role: 'assistant',
        text: reply,
        emotion: parsed.emotion,
        action: parsed.action,
        timestamp: Date.now(),
      }]);
      if (!approvals.length && !data.fileRevision) void onSpeakReply(reply);
    } catch (error) {
      if (revision.current !== expectedRevision) return;
      onTriggerStage('none', 'surprised', 2);
      onShowNotice(error instanceof Error ? error.message : translateText('Failed to reach AI service.'), true);
    } finally {
      if (!queued) for (const action of approvals) if (action.fileToken) bridge.discardFileAction(action.fileToken);
      if (revision.current === expectedRevision) {
        requestInFlight.current = false;
        setIsSendingChat(false);
      }
    }
  }, [
    applyMemoryCalls, audioFrame.isPlaying, avatarId, behaviorProfile, bridge, companionSettings, currentTrack, customMotions, danceStage,
    mcpServers, onClearBubbleImage, onRecordChat, onShowBubble, onShowNotice,
    onSpeakReply, onStopSpeech, onTriggerStage, onWake, persona, personaDescription, petName, reminders,
    safetyMode, toolQueue.length,
  ]);

  const finishTool = useCallback(async (tool: PendingToolCall, approve: boolean) => {
    const active = toolQueue[0];
    if (requestInFlight.current || !active || tool !== active) return;
    requestInFlight.current = true;
    const expectedRevision = ++revision.current;
    try {
      let result = translateText('Canceled action: {summary}', { summary: tool.summary });
      if (approve && !await bridge.checkChatContext(active.chatContext)) throw new Error(translateText('The workspace folder, diary, or skills changed during this turn. Please try again.'));
      if (revision.current !== expectedRevision) return;
      if (approve && active.fileToken) {
        result = await bridge.confirmFileAction(active.fileToken);
      } else if (approve && active.externalServer) {
        const server = findAwakeExternalSkill(latest.current.mcpServers, active.externalServer, active.toolName);
        result = server ? await bridge.callMcpTool({
          server: {
            transport: server.transport as 'http' | 'stdio',
            endpoint: server.endpoint,
            headers: server.headers,
            command: server.command,
            args: server.args,
          },
          toolName: active.toolName,
          args: active.args,
          chatContext: active.chatContext,
        }) : translateText('"{name}" is paused or its configuration changed. Please try again from chat.', { name: active.serverName });
      } else if (approve) {
        const current = latest.current;
        const enabled = current.mcpServers.some((server) => server.enabled && server.transport === 'builtin' &&
          server.tools.some((spec) => spec.name === tool.toolName));
        if (enabled) result = await current.onExecuteBuiltinTool(tool.toolName, tool.args);
      }
      if (revision.current === expectedRevision) {
        if (!active.chatContext.fileRevision && promptHistory.current.revision === active.chatContext.memoryRevision) {
          promptHistory.current.items = [...promptHistory.current.items, { role: 'assistant' as const, text: result }].slice(-6);
        }
        onShowNotice(result);
        setMessages((previous) => [...previous, { id: crypto.randomUUID(), role: 'assistant', text: result, timestamp: Date.now() }]);
      }
    } catch (error) {
      if (revision.current === expectedRevision) {
        onShowNotice(error instanceof Error ? error.message : translateText('Skill execution failed.'), true);
      }
    } finally {
      if (active.fileToken) bridge.discardFileAction(active.fileToken);
      if (revision.current === expectedRevision) {
        requestInFlight.current = false;
        setToolQueue((previous) => previous[0] === active ? previous.slice(1) : previous);
      }
    }
  }, [bridge, onShowNotice, toolQueue]);

  const resetHabitAnalysis = useCallback((status = '') => {
    analysisRequest.current = null;
    setAnalyzingHabits(false);
    setAnalyzeHabitsStatus(status);
  }, []);

  useEffect(() => subscribeCompanionChanged((area) => {
    if (area === 'files') {
      setToolQueue((previous) => {
        for (const tool of previous) {
          if (tool.chatContext.fileRevision && tool.fileToken) bridge.discardFileAction(tool.fileToken);
        }
        return previous.some((tool) => tool.chatContext.fileRevision)
          ? previous.filter((tool) => !tool.chatContext.fileRevision) : previous;
      });
    } else if (area === 'memory-invalidated') {
      revision.current++;
      requestInFlight.current = false;
      setIsSendingChat(false);
      promptHistory.current = { items: [] };
      if (analysisRequest.current) resetHabitAnalysis();
      setToolQueue((previous) => {
        for (const tool of previous) if (tool.fileToken) bridge.discardFileAction(tool.fileToken);
        return [];
      });
    }
  }), [bridge, resetHabitAnalysis]);

  const handleAnalyzeHabits = useCallback(async () => {
    if (analysisRequest.current || !hasChatModel) return;
    const request = Symbol();
    analysisRequest.current = request;
    setAnalyzingHabits(true);
    setAnalyzeHabitsStatus(translateText('Analyzing interaction telemetry and recent feedback...'));
    try {
      const res = await bridge.analyzeHabits({
        persona,
        petName,
        personaDescription,
        locale: getAppLocale(),
        behaviorSummary: buildBehaviorSummary(behaviorProfile),
        recentMessages: promptHistory.current.items,
      });
      if (analysisRequest.current !== request) return;
      onApplyAnalysis(res.summary, res.insights);
      setAnalyzeHabitsStatus(res.insights.length
        ? translateText('Analysis complete: added/updated {count} memory notes.', { count: res.insights.length })
        : translateText('Behavior analysis complete.'));
    } catch (error) {
      if (analysisRequest.current !== request) return;
      setAnalyzeHabitsStatus(error instanceof Error ? error.message : translateText('Analysis failed. Please check your chat model configuration.'));
    } finally {
      if (analysisRequest.current === request) {
        analysisRequest.current = null;
        setAnalyzingHabits(false);
      }
    }
  }, [behaviorProfile, bridge, hasChatModel, onApplyAnalysis, persona, personaDescription, petName]);

  const onBehaviorMemoryCleared = useCallback(() => {
    habitRevision.current++;
    resetHabitAnalysis(translateText('Behavior memory cleared.'));
  }, [resetHabitAnalysis]);

  const clearChatHistory = useCallback(() => {
    const expectedRevision = ++revision.current;
    requestInFlight.current = false;
    promptHistory.current = { items: [] };
    if (analysisRequest.current) resetHabitAnalysis();
    setIsSendingChat(false);
    setMessages([]);
    setToolQueue((previous) => {
      for (const tool of previous) if (tool.fileToken) bridge.discardFileAction(tool.fileToken);
      return [];
    });
    onClearBubble();
    void bridge.clearCompanionConversation().then(() => {
      if (revision.current === expectedRevision) onShowNotice(translateText('Chat history cleared.'));
    }).catch((error) => {
      if (revision.current === expectedRevision) onShowNotice(error instanceof Error ? error.message : translateText('Failed to clear chat history.'), true);
    });
  }, [bridge, onClearBubble, onShowNotice, resetHabitAnalysis]);

  return {
    messages,
    isSendingChat,
    pendingTool,
    analyzingHabits,
    analyzeHabitsStatus,
    onBehaviorMemoryCleared,
    isBusy,
    triggerProactiveAi,
    sendSpecialGreeting,
    handleRequestCommentary,
    handleSendMessage,
    finishTool,
    handleAnalyzeHabits,
    clearChatHistory,
  } as const;
}
