import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatterLibrary, DesktopBridge } from '../desktop';
import { readSkillCommands, type SkillCommand, type SkillCompanionState } from '../engine/skillHost';
import { translateText } from '../i18n';
import type { McpServerConfig, SkillEvent } from '../types/terpsi';
import { STREET_ACTION_IDS, STREET_SEQUENCE_ID, STREET_SHOWCASE } from '../scene/choreography';
import { ALL_ACTION_IDS } from '../scene/presetActions';
import type { MotionLibrary } from '../types/motions';

type SkillTrigger = SkillEvent | { type: 'manual' };

interface SkillHostOptions {
  bridge: DesktopBridge;
  servers: McpServerConfig[];
  state: SkillCompanionState;
  chatter: ChatterLibrary | null;
  dances: MotionLibrary | null;
  playDance: (id: string, stillAwake: () => boolean) => Promise<boolean>;
  applyCommands: (commands: SkillCommand[], trigger: SkillTrigger) => number;
}

function connectionKey(server: McpServerConfig | undefined) {
  if (!server?.enabled || !server.endpoint || !server.skillHost?.eventTool
    || !server.tools.some((tool) => tool.name === server.skillHost?.eventTool)) return null;
  return JSON.stringify([server.endpoint, server.skillVersion, server.skillHost]);
}

export function useSkillHost(options: SkillHostOptions) {
  const { bridge, servers } = options;
  const latest = useRef(options);
  latest.current = options;
  const pending = useRef(new Map<string, { requestId: string; key: string }>());
  const queued = useRef(new Map<string, Map<SkillEvent['type'], SkillEvent>>());
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    for (const [id, run] of pending.current) {
      if (connectionKey(servers.find((server) => server.id === id)) === run.key) continue;
      pending.current.delete(id);
      queued.current.delete(id);
      bridge.cancelCompanionSkill(run.requestId);
    }
  }, [bridge, servers]);

  useEffect(() => () => {
    for (const run of pending.current.values()) bridge.cancelCompanionSkill(run.requestId);
    pending.current.clear();
    queued.current.clear();
  }, [bridge]);

  const run = useCallback(async function run(id: string, event: SkillTrigger = { type: 'manual' }) {
    const skill = latest.current.servers.find((server) => server.id === id);
    const key = connectionKey(skill);
    const endpoint = skill?.endpoint;
    const host = skill?.skillHost;
    const toolName = host?.eventTool;
    const manual = event.type === 'manual';
    if (!host || !key || !endpoint || !toolName || pending.current.has(id)) {
      if (manual) throw new Error(translateText('Skill is busy, or needs to be awakened and synced first.'));
      return 0;
    }
    const request = { key, requestId: crypto.randomUUID() };
    pending.current.set(id, request);
    const stillAwake = () => pending.current.get(id) === request
      && connectionKey(latest.current.servers.find((server) => server.id === id)) === key;

    try {
      const chatter = latest.current.chatter;
      const dances = latest.current.dances;
      const response = await bridge.runCompanionSkill({
        requestId: request.requestId, endpoint, toolName,
        args: {
          apiVersion: 1,
          requestId: request.requestId,
          event,
          ...(host.capabilities.includes('companion.state') ? { companion: latest.current.state } : {}),
          ...(host.capabilities.includes('companion.chatter.read') && chatter
            ? { chatter: { version: chatter.version, entries: chatter.entries } } : {}),
          ...(host.capabilities.includes('companion.motion') ? { motion: {
            actions: ALL_ACTION_IDS,
            danceActions: STREET_ACTION_IDS,
            clips: dances?.clips.map(({ id, name }) => ({ id, name })) ?? [],
            sequences: [{ id: STREET_SEQUENCE_ID, name: STREET_SHOWCASE.name },
              ...dances?.sequences.map(({ id, name }) => ({ id, name })) ?? []],
          } } : {}),
        },
      });
      if (!stillAwake()) return 0;
      const commands = readSkillCommands(response.actions, host.capabilities);
      // Update events are observation only so replies cannot cause another round of events.
      let count = event.type === 'chatter.updated' ? 0 : latest.current.applyCommands(commands, event);
      for (const command of commands) {
        if (event.type === 'chatter.updated' || !stillAwake()) break;
        if (command.type === 'chatter-suggest') count += await bridge.suggestChatter(command.proposal);
        if (command.type === 'dance-play' && await latest.current.playDance(command.id, stillAwake)) count++;
      }
      setErrors((current) => current[id] ? { ...current, [id]: '' } : current);
      return count;
    } catch (cause) {
      if (!stillAwake()) return 0;
      const message = cause instanceof Error ? cause.message : translateText('Skill call failed.');
      setErrors((current) => current[id] === message ? current : { ...current, [id]: message });
      if (manual) throw cause;
      return 0;
    } finally {
      if (pending.current.get(id) === request) {
        const canContinue = stillAwake();
        pending.current.delete(id);
        const events = queued.current.get(id);
        const next = events?.values().next().value;
        if (next && canContinue) {
          events?.delete(next.type);
          void run(id, next);
        } else {
          queued.current.delete(id);
        }
      }
    }
  }, [bridge]);

  const dispatch = useCallback((event: SkillEvent) => {
    for (const server of latest.current.servers) {
      if (!server.enabled || !server.skillHost?.events.includes(event.type)) continue;
      if (!pending.current.has(server.id)) {
        void run(server.id, event);
        continue;
      }
      const events = queued.current.get(server.id) ?? new Map();
      const previous = events.get(event.type);
      events.set(event.type, event.type === 'reminder-due' && previous?.type === 'reminder-due'
        ? { ...event, count: previous.count + event.count }
        : event);
      queued.current.set(server.id, events);
    }
  }, [run]);

  return { dispatch, run, errors };
}
