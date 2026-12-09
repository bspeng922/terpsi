import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { callMcpTool, probeMcp } from './mcp.mjs';

test('probeMcp and callMcpTool connect to third-party HTTP MCP JSON-RPC endpoints', async (t) => {
  const server = createServer(async (request, response) => {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const msg = raw ? JSON.parse(raw) : {};
    if (msg.method === 'initialize') {
      response.writeHead(200, {
        'Content-Type': 'application/json',
        'mcp-session-id': 'sess-123',
      }).end(JSON.stringify({
        jsonrpc: '2.0',
        id: msg.id,
        result: { protocolVersion: '2024-11-05', capabilities: { tools: {} } },
      }));
      return;
    }
    if (msg.method === 'notifications/initialized') {
      response.writeHead(202).end();
      return;
    }
    if (msg.method === 'tools/list') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      response.write(': heartbeat\r\n\r\n');
      response.write('data: {"jsonrpc":"2.0","method":"notifications/tools/list_changed"}\r\n\r\n');
      const payload = JSON.stringify({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          tools: [
            {
              name: 'get_weather',
              description: '查询城市天气',
              inputSchema: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
            },
          ],
        },
      }, null, 2);
      response.write(payload.split('\n').map((line) => `data: ${line}\r\n`).join('') + '\r\n');
      return;
    }
    if (msg.method === 'tools/call') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          content: [{ type: 'text', text: `晴转多云：${msg.params?.arguments?.city}` }],
        },
      }));
      return;
    }
    response.writeHead(404).end();
  }).listen(0, '127.0.0.1');

  t.after(() => server.close());
  await once(server, 'listening');
  const endpoint = `http://127.0.0.1:${server.address().port}/mcp`;

  const probed = await probeMcp({ transport: 'http', endpoint });
  assert.equal(probed.ok, true);
  assert.equal(probed.tools?.length, 1);
  assert.equal(probed.tools?.[0].name, 'get_weather');

  const toolOut = await callMcpTool({
    server: { transport: 'http', endpoint },
    toolName: 'get_weather',
    args: { city: '上海' },
  });
  assert.equal(toolOut, '晴转多云：上海');
});

test('Stdio MCP awaits initialization before sending tool requests', async () => {
  const script = String.raw`
    const rl = require('node:readline').createInterface({ input: process.stdin });
    const answer = (id, result) => console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
    let initialized = false;
    let ready = false;
    rl.on('line', (line) => {
      const message = JSON.parse(line);
      if (message.method === 'initialize') {
        setTimeout(() => {
          initialized = true;
          answer(message.id, { protocolVersion: '2024-11-05' });
        }, 30);
      } else if (!initialized) {
        process.exit(1);
      } else if (message.method === 'notifications/initialized') {
        ready = true;
      } else if (ready) {
        answer(message.id, { content: [{ type: 'text', text: '已连接' }] });
      }
    });
  `;
  const result = await callMcpTool({
    server: { transport: 'stdio', command: process.execPath, args: ['-e', script] },
    toolName: 'hello',
  });
  assert.equal(result, '已连接');
});
