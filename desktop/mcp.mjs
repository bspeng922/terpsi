/**
 * McpClient — Persistent, pool-managed MCP client supporting Streamable HTTP (JSON/SSE)
 * and Stdio transports, with pagination, session teardown, process-tree cleanup, and SSRF protection.
 *
 * CALLING SPEC:
 *   probeMcp(target, options?) -> Promise<{ ok, message?, error?, tools? }>
 *   callMcpTool({ server, toolName, args }, signal?, options?) -> Promise<string>
 *   callCompanionSkill({ endpoint, toolName, args, headers? }, signal?) -> Promise<{ actions }>
 *   closeAllMcpSessions() -> Promise<void>
 *   Side effects: Network requests to validated MCP endpoints or pooled stdio child processes.
 */
import { spawn, execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { readHttpBody } from './http-body.mjs';
import { validateOutboundUrl } from './net-guard.mjs';

const MAX_RPC_BYTES = 2_000_000;
const MAX_TOOL_PAGES = 8;
const SESSION_IDLE_MS = 60_000;

const SAFE_STDIO_ENV_KEYS = [
  'PATH', 'Path', 'PATHEXT', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'SystemRoot', 'SYSTEMROOT', 'COMSPEC',
  'LANG', 'LC_ALL', 'NODE_ENV', 'TERM', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME',
];

function buildSanitizedStdioEnv(extraEnv) {
  const env = {};
  for (const key of SAFE_STDIO_ENV_KEYS) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  if (extraEnv && typeof extraEnv === 'object') {
    for (const [key, value] of Object.entries(extraEnv)) {
      if (typeof key === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key) && typeof value === 'string') {
        env[key] = value.slice(0, 2048);
      }
    }
  }
  return env;
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try { child.stdin?.end(); } catch { /* ignore */ }
  const pid = child.pid;
  if (!pid) {
    try { child.kill(); } catch { /* ignore */ }
    return;
  }
  if (process.platform === 'win32') {
    execFile('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true }, () => {
      try { if (!child.killed) child.kill(); } catch { /* ignore */ }
    });
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try { child.kill('SIGTERM'); } catch { /* ignore */ }
  }
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) {
      try { process.kill(-pid, 'SIGKILL'); } catch {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      }
    }
  }, 1500).unref();
}

function parseRpcPayload(rawText, contentType) {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  if (contentType.includes('text/event-stream') || trimmed.startsWith('event:') || trimmed.startsWith('data:')) {
    const messages = [];
    for (const line of trimmed.split(/\r?\n/)) {
      if (!line.startsWith('data:')) continue;
      const chunk = line.slice(5).trim();
      if (!chunk || chunk === '[DONE]') continue;
      try {
        messages.push(JSON.parse(chunk));
      } catch {
        // ignore partial SSE comment/chunk
      }
    }
    return messages[messages.length - 1] ?? null;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

async function readRpcEvent(response, id) {
  const decoder = new TextDecoder();
  let bytes = 0;
  let buffer = '';
  let data = [];
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > MAX_RPC_BYTES) throw new Error('MCP 响应过大');
    const lines = (buffer + decoder.decode(chunk, { stream: true })).split('\n');
    buffer = lines.pop() ?? '';
    for (const raw of lines) {
      const line = raw.replace(/\r$/, '');
      if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
      if (line || !data.length) continue;
      const payload = parseRpcPayload(data.join('\n'), 'application/json');
      data = [];
      if (payload?.id === id) return payload;
    }
  }
  if (buffer.startsWith('data:')) data.push(buffer.slice(5).trimStart());
  const final = parseRpcPayload(data.join('\n'), 'application/json');
  return final?.id === id ? final : null;
}

async function postHttpRpc(url, headers, body, timeoutMs, cancel) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = cancel ? AbortSignal.any([timeout, cancel]) : timeout;
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status}`);
  }
  const sessionId = response.headers.get('mcp-session-id');
  const contentType = response.headers.get('content-type') || '';
  if (body.id === undefined) {
    await response.body?.cancel();
    return { payload: null, sessionId };
  }
  const payload = contentType.includes('text/event-stream') && response.body
    ? await readRpcEvent(response, body.id)
    : parseRpcPayload((await readHttpBody(response, MAX_RPC_BYTES, 'MCP 响应过大')).toString('utf8'), contentType);
  if (payload?.id !== body.id) throw new Error('MCP 服务未返回对应的请求结果');
  return { payload, sessionId };
}

async function deleteHttpSession(url, headers) {
  if (!headers['mcp-session-id']) return;
  try {
    const response = await fetch(url, {
      method: 'DELETE',
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
      headers,
    });
    await response.body?.cancel();
  } catch {
    // Best-effort session teardown per MCP Streamable HTTP spec
  }
}

async function runHttpMcp(server, action, signal, netOptions = { allowLoopback: true, allowPrivate: true }) {
  const check = await validateOutboundUrl(String(server.endpoint ?? '').trim(), {
    protocols: netOptions.protocols ?? ['http:', 'https:'],
    allowLoopback: netOptions.allowLoopback ?? true,
    allowPrivate: netOptions.allowPrivate ?? true,
  });
  if (!check.ok) return { ok: false, error: check.error };
  const baseHeaders = server.headers && typeof server.headers === 'object' ? server.headers : {};
  const initRes = await postHttpRpc(check.url, baseHeaders, {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: server.protocolVersion ?? '2025-03-26', capabilities: {}, clientInfo: { name: 'Terpsi', version: '0.1.0' } },
  }, 8000, signal);
  if (!initRes.payload?.result || initRes.payload.error) {
    throw new Error(initRes.payload?.error?.message || 'MCP 初始化失败');
  }

  const negotiatedVersion = initRes.payload?.result?.protocolVersion;
  const sessionHeaders = {
    ...baseHeaders,
    ...(initRes.sessionId ? { 'mcp-session-id': initRes.sessionId } : {}),
    ...(/^\d{4}-\d{2}-\d{2}$/.test(negotiatedVersion ?? '') ? { 'MCP-Protocol-Version': negotiatedVersion } : {}),
  };

  let nextId = 2;
  try {
    await postHttpRpc(check.url, sessionHeaders, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    }, 4000, signal).catch(() => {});

    return await action(async (method, params, timeoutMs = 15000) => {
      const res = await postHttpRpc(check.url, sessionHeaders, {
        jsonrpc: '2.0',
        id: nextId++,
        method,
        params,
      }, timeoutMs, signal);
      if (res.payload?.error) {
        throw new Error(res.payload.error.message || 'MCP 服务返回错误');
      }
      return res.payload?.result ?? {};
    });
  } finally {
    void deleteHttpSession(check.url, sessionHeaders);
  }
}

function resolveCommand(command, args) {
  const clean = String(command ?? '').trim();
  if (!clean) throw new Error('请填写 Stdio MCP 启动命令');
  const name = path.basename(clean).toLowerCase().replace(/\.cmd$/, '');
  if (process.platform === 'win32' && ['npx', 'npm', 'pnpm'].includes(name)) {
    const folders = clean === path.basename(clean) ? (process.env.Path ?? process.env.PATH ?? '').split(path.delimiter) : [path.dirname(clean)];
    const scripts = name === 'pnpm' ? ['node_modules/pnpm/bin/pnpm.cjs', 'node_modules/corepack/dist/pnpm.js'] : [`node_modules/npm/bin/${name}-cli.js`];
    for (const folder of folders.filter(Boolean)) {
      const directory = folder.replace(/^"|"$/g, '');
      for (const script of scripts) {
        const runner = path.resolve(directory, script);
        if (existsSync(runner)) return { command: 'node.exe', args: [runner, ...args] };
      }
    }
  }
  return { command: clean, args };
}

class StdioMcpSession {
  constructor(key, launch, env) {
    this.key = key;
    this.child = spawn(launch.command, launch.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: buildSanitizedStdioEnv(env),
    });
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.stderrText = '';
    this.closed = false;
    this.idleTimer = null;
    this.readyPromise = null;

    this.child.on('error', (error) => this.failAll(`启动命令失败：${error.message}`));
    this.child.stdin.on('error', () => this.failAll('Stdio MCP 进程已停止接收消息'));
    this.child.stderr.on('data', (chunk) => {
      if (this.stderrText.length < 1000) this.stderrText += chunk.toString('utf8');
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      if (this.buffer.length > MAX_RPC_BYTES) {
        this.failAll('Stdio MCP 响应过大');
        return;
      }
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const msg = parseRpcPayload(trimmed, 'application/json');
        if (msg?.id === undefined) continue;
        const waiter = this.pending.get(msg.id);
        if (!waiter) continue;
        this.pending.delete(msg.id);
        if (msg.error) waiter.reject(new Error(msg.error.message || 'MCP 服务返回错误'));
        else waiter.resolve(msg.result ?? {});
      }
    });
    this.child.on('close', (code) => {
      this.failAll(this.stderrText.trim() || `Stdio MCP 进程提前退出（code ${code}）`);
    });
  }

  setIdleRefs(idle) {
    const fn = idle ? 'unref' : 'ref';
    this.child[fn]?.();
    this.child.stdin?.[fn]?.();
    this.child.stdout?.[fn]?.();
    this.child.stderr?.[fn]?.();
  }

  touchIdle(onIdle) {
    clearTimeout(this.idleTimer);
    if (this.closed) return;
    if (this.pending.size === 0) this.setIdleRefs(true);
    this.idleTimer = setTimeout(() => {
      this.close();
      onIdle();
    }, SESSION_IDLE_MS);
    this.idleTimer.unref();
  }

  failAll(message) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.idleTimer);
    killProcessTree(this.child);
    for (const waiter of this.pending.values()) waiter.reject(new Error(message));
    this.pending.clear();
  }

  close() {
    this.failAll('Stdio MCP 会话已关闭');
  }

  sendRaw(payload) {
    if (this.closed) throw new Error('Stdio MCP 进程已关闭');
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  request(method, params, timeoutMs, signal) {
    if (this.closed) return Promise.reject(new Error('Stdio MCP 进程已关闭'));
    signal?.throwIfAborted();
    clearTimeout(this.idleTimer);
    this.setIdleRefs(false);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        this.pending.delete(id);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Stdio MCP 响应超时（${Math.round(timeoutMs / 1000)} 秒）`));
      }, timeoutMs);
      const onAbort = () => {
        cleanup();
        reject(new Error('技能调用已取消。'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.pending.set(id, {
        resolve: (value) => { cleanup(); resolve(value); },
        reject: (err) => { cleanup(); reject(err); },
      });
      try {
        this.sendRaw({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        cleanup();
        reject(err);
      }
    });
  }

  async ensureInitialized(timeoutMs, signal) {
    if (!this.readyPromise) {
      this.readyPromise = (async () => {
        const res = await this.request('initialize', {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'Terpsi', version: '0.1.0' },
        }, Math.min(timeoutMs, 15000), signal);
        if (!res) throw new Error('Stdio MCP 初始化失败');
        this.sendRaw({ jsonrpc: '2.0', method: 'notifications/initialized' });
      })();
      this.readyPromise.catch(() => { this.close(); });
    }
    await this.readyPromise;
  }
}

const stdioSessions = new Map();
process.once('beforeExit', () => { void closeAllMcpSessions(); });
process.once('exit', () => {
  for (const session of stdioSessions.values()) session.close();
  stdioSessions.clear();
});

function stdioSessionKey(launch) {
  return JSON.stringify([launch.command, launch.args]);
}

async function runStdioMcp(server, action, timeoutMs = 15000, signal) {
  signal?.throwIfAborted();
  const args = Array.isArray(server.args) ? server.args.map(String) : [];
  const launch = resolveCommand(server.command, args);
  const key = stdioSessionKey(launch);
  let session = stdioSessions.get(key);
  if (!session || session.closed) {
    session = new StdioMcpSession(key, launch, server.env);
    stdioSessions.set(key, session);
  }
  try {
    await session.ensureInitialized(timeoutMs, signal);
    const result = await action((method, params, reqTimeout = timeoutMs) => session.request(method, params, reqTimeout, signal));
    session.touchIdle(() => {
      if (stdioSessions.get(key) === session) stdioSessions.delete(key);
    });
    return result;
  } catch (error) {
    if (stdioSessions.get(key) === session) stdioSessions.delete(key);
    session.close();
    throw error;
  }
}

export async function closeAllMcpSessions() {
  for (const session of stdioSessions.values()) session.close();
  stdioSessions.clear();
}

async function listAllTools(call) {
  const all = [];
  let cursor;
  for (let page = 0; page < MAX_TOOL_PAGES; page++) {
    const result = await call('tools/list', cursor ? { cursor } : {});
    if (Array.isArray(result?.tools)) all.push(...result.tools);
    if (!result?.nextCursor || all.length >= 64) break;
    cursor = String(result.nextCursor);
  }
  return all;
}

function normalizeTools(rawTools) {
  if (!Array.isArray(rawTools)) return [];
  return rawTools.flatMap((tool) => {
    if (!tool || typeof tool.name !== 'string' || !tool.name.trim()) return [];
    return [{
      name: tool.name.trim().slice(0, 96),
      description: typeof tool.description === 'string' ? tool.description.trim().slice(0, 240) : '',
      requiresApproval: true,
      inputSchema: tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object', properties: {} },
    }];
  }).slice(0, 64);
}

export async function probeMcp(target, options = {}) {
  const server = typeof target === 'string'
    ? { transport: 'http', endpoint: target }
    : target && typeof target === 'object'
      ? target
      : null;
  if (!server) return { ok: false, error: '请提供有效的 MCP 配置' };

  try {
    let rawTools;
    if (server.transport === 'stdio') {
      if (options.authorizeStdio) {
        const allowed = await options.authorizeStdio(server);
        if (!allowed) return { ok: false, error: '用户已取消本地 Stdio MCP 启动授权' };
      }
      rawTools = await runStdioMcp(server, (call) => listAllTools(call), 15000, options.signal);
    } else {
      const result = await runHttpMcp(server, (call) => listAllTools(call), options.signal);
      if (result?.ok === false) return result;
      rawTools = result;
    }
    const tools = normalizeTools(rawTools);
    return {
      ok: true,
      tools,
      message: tools.length > 0 ? `已连接 · 发现 ${tools.length} 项工具` : 'MCP 端点已连接（未暴露工具）',
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '连接 MCP 服务失败' };
  }
}

export async function callMcpTool(input, signal, options = {}) {
  const server = input?.server;
  const toolName = String(input?.toolName ?? '').trim();
  const args = input?.args && typeof input.args === 'object' && !Array.isArray(input.args) ? input.args : {};
  if (!server || !toolName) throw new Error('无效的 MCP 工具调用参数');

  let result;
  if (server.transport === 'stdio') {
    if (options.authorizeStdio) {
      const allowed = await options.authorizeStdio(server);
      if (!allowed) throw new Error('未获得本地 Stdio MCP 启动授权');
    }
    result = await runStdioMcp(server, (call) => call('tools/call', { name: toolName, arguments: args }, 25000), 25000, signal);
  } else {
    result = await runHttpMcp(server, (call) => call('tools/call', { name: toolName, arguments: args }, 25000), signal);
    if (result?.ok === false) throw new Error(result.error || 'MCP 调用失败');
  }

  const content = Array.isArray(result?.content) ? result.content : [];
  if (result?.isError) {
    throw new Error(content.find((part) => typeof part?.text === 'string')?.text?.slice(0, 240) || 'MCP 服务未能完成操作。');
  }
  const text = content
    .map((part) => (typeof part?.text === 'string' ? part.text : part ? JSON.stringify(part) : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
  return text || 'MCP 工具执行完成。';
}

export async function callCompanionSkill(input, signal) {
  const { endpoint, toolName, args, headers } = input ?? {};
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('技能接口需要 HTTPS 地址。');
  if (typeof toolName !== 'string' || !/^[A-Za-z0-9_.-]{1,96}$/.test(toolName)) throw new Error('无效的技能事件工具。');

  const result = await runHttpMcp(
    { endpoint: url.href, protocolVersion: '2025-06-18', headers },
    (call) => call('tools/call', { name: toolName, arguments: args }, 10000),
    signal,
    { protocols: ['https:'], allowLoopback: false, allowPrivate: false },
  );
  if (result?.ok === false) throw new Error(result.error || '技能接口连接失败。');
  if (result?.isError) {
    const message = result.content?.find?.((part) => part?.type === 'text')?.text;
    throw new Error(typeof message === 'string' ? message.slice(0, 240) : '技能服务返回错误。');
  }
  return { actions: result?.structuredContent?.actions };
}
