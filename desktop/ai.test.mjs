import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { createAiService, EMPTY_SETTINGS, normalizeSettings, publicSettings } from './ai.mjs';
import { buildChatSystemPrompt } from './ai-prompts.mjs';

test('model routes use the selected provider and preserve encrypted keys', () => {
  const provider = {
    id: 'provider',
    name: 'Local AI',
    protocol: 'openai',
    baseUrl: 'http://localhost:3001/v1/',
    apiKey: 'secret',
    models: ['chat', 'voice', 'stt-1'],
  };
  const input = {
    providers: [provider],
    defaults: {
      chat: { providerId: 'provider', model: 'chat' },
      speech: { providerId: 'provider', model: 'voice' },
      transcribe: { providerId: 'provider', model: 'stt-1' },
    },
  };
  const saved = normalizeSettings(input, EMPTY_SETTINGS, (key) => `encrypted:${key}`);
  assert.equal(saved.providers[0].baseUrl, 'http://localhost:3001/v1');
  assert.equal(saved.providers[0].encryptedKey, 'encrypted:secret');
  assert.deepEqual(saved.providers[0].models, ['chat', 'voice', 'stt-1']);

  const publicConfig = publicSettings(saved);
  assert.equal(publicConfig.providers[0].hasKey, true);
  assert.equal(JSON.stringify(publicConfig).includes('secret'), false);
  assert.deepEqual(normalizeSettings(publicConfig, saved, assert.fail), saved);

  assert.throws(() => normalizeSettings({
    ...input,
    providers: [{ ...provider, baseUrl: 'http://localhost:3002/v1', apiKey: undefined }],
  }, saved, assert.fail), /重新填写或清除密钥/);

  assert.equal(normalizeSettings({
    ...input,
    providers: [{ ...provider, apiKey: '' }],
  }, saved, assert.fail).providers[0].encryptedKey, undefined);

  assert.throws(() => normalizeSettings({
    ...input,
    providers: [{ ...provider, protocol: 'anthropic', apiKey: '' }],
  }, saved, assert.fail), /默认语音合成/);

  const migrated = normalizeSettings({
    providers: [{ id: 'p', name: 'P', protocol: 'openai', baseUrl: 'http://localhost:3001/v1' }],
    defaults: { realtime: { providerId: 'p', model: 'gpt-4o-realtime' } },
  }, EMPTY_SETTINGS, (k) => k);
  assert.equal(migrated.defaults.speech?.model, 'gpt-4o-realtime');
  assert.equal(migrated.defaults.realtime, null);
  const standaloneRealtime = normalizeSettings({
    ...input,
    defaults: { speech: null, realtime: { providerId: 'provider', model: 'realtime-1' } },
  }, saved, (key) => key);
  assert.equal(standaloneRealtime.defaults.speech, null);
  assert.equal(standaloneRealtime.defaults.realtime.model, 'realtime-1');
});

test('local HTTP contract for OpenAI, Anthropic, model discovery, image, speech, transcribe, and realtime', async (t) => {
  const requests = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const bytes of request) chunks.push(bytes);
    const rawBody = Buffer.concat(chunks);
    const contentType = request.headers['content-type'] || '';
    const parsedBody = contentType.includes('application/json') && rawBody.length
      ? JSON.parse(rawBody.toString('utf8'))
      : rawBody.toString('utf8');
    requests.push({ url: request.url, method: request.method, headers: request.headers, body: parsedBody });

    if (request.method === 'GET' && request.url === '/openai/v1/models') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        data: [{ id: 'gpt-4o-mini' }, { id: 'tts-1' }, { id: 'dall-e-3' }],
      }));
      return;
    }
    if (request.method === 'GET' && request.url === '/anthropic/v1/models') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        data: [{ id: 'claude-3-5-sonnet' }],
      }));
      return;
    }
    if (request.url === '/openai/v1/chat/completions') {
      const userMsg = parsedBody?.messages?.at(-1)?.content || '';
      if (userMsg === '以后叫你星灵，打开安静陪伴') {
        const calls = [
          { name: '星灵', quiet_companion: true },
          { name: '不可写入', apiKey: 'not-allowed' },
          {},
        ].map((args, index) => ({
          id: `settings-${index}`, function: { name: 'update_companion_settings', arguments: JSON.stringify(args) },
        }));
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          choices: [{ message: { content: '我来记下。', tool_calls: calls } }],
        }));
        return;
      }
      if (userMsg.includes('春节')) {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          choices: [{
            message: {
              content: '[emotion:happy][action:cheer] 新年快乐！愿你新的一年自在顺遂~',
            },
          }],
        }));
        return;
      }
      if (userMsg.includes('明天早上9点')) {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          choices: [{
            message: {
              content: '[emotion:happy][action:salute] 好的，明天早上9点准时喊你！',
              tool_calls: [
                { id: 'rem-at', function: { name: 'create_reminder', arguments: '{"title":"起床","trigger_at":"2026-12-07 09:00"}' } },
                { id: 'rem-bad', function: { name: 'create_reminder', arguments: '{"title":"无效"}' } },
                { id: 'ext-1', function: { name: 'ext_0_get_weather', arguments: '{"city":"Shanghai"}' } },
              ],
            },
          }],
        }));
        return;
      }
      if (userMsg.includes('行为统计')) {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          choices: [{
            message: {
              content: '{"summary":"主人偏爱深夜摸头互动，适合轻柔电子乐。","insights":[{"category":"habit","note":"常在深夜活跃并与桌宠互动"}]}',
            },
          }],
        }));
        return;
      }
      if (userMsg.includes('摸了摸你的头') || userMsg.includes('patted your head')) {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          choices: [{
            message: {
              content: '[emotion:happy][action:nod] 嘿嘿，记下你喜欢晚上放松啦！',
              tool_calls: [
                { id: 'mem-1', function: { name: 'record_user_habit', arguments: '{"category":"habit","note":"晚上喜欢被摸头"}' } },
              ],
            },
          }],
        }));
        return;
      }
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        choices: [{
          message: {
            content: '[emotion:happy][action:wave] 你好',
            tool_calls: [
              { id: 'one', function: { name: 'create_reminder', arguments: '{"title":"喝水","delay_seconds":60}' } },
              { id: 'two', function: { name: 'delete_reminder', arguments: '{"title_keyword":""}' } },
              { id: 'three', function: { name: 'switch_avatar', arguments: '{"avatar_id":"nova"}' } },
            ],
          },
        }],
      }));
      return;
    }
    if (request.url === '/anthropic/v1/messages') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        content: [
          { type: 'text', text: '收到' },
          { type: 'tool_use', id: 'anthropic-tool', name: 'list_reminders', input: {} },
        ],
      }));
      return;
    }
    if (request.url === '/images/v1/images/generations') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        data: [{ b64_json: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=' }],
      }));
      return;
    }
    if (request.url === '/openai/v1/audio/speech') {
      const mp3Stub = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00]);
      response.writeHead(200, { 'Content-Type': 'audio/mpeg' }).end(mp3Stub);
      return;
    }
    if (request.url === '/openai/v1/audio/transcriptions') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        text: '帮我放一首轻快的歌',
      }));
      return;
    }
    if (request.url === '/voice/v1/realtime/calls') {
      response.writeHead(201, { 'Content-Type': 'application/sdp' }).end('v=0\r\ns=Mock answer\r\n');
      return;
    }
    response.writeHead(404).end();
  }).listen(0, '127.0.0.1');

  t.after(() => server.close());
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const settings = {
    providers: ['openai', 'anthropic', 'images', 'voice'].map((id) => ({
      id, name: id, protocol: id === 'anthropic' ? 'anthropic' : 'openai', baseUrl: `${origin}/${id}/v1`, encryptedKey: id,
    })),
    defaults: {
      chat: { providerId: 'openai', model: 'chat-model' },
      image: { providerId: 'images', model: 'image-model' },
      speech: { providerId: 'openai', model: 'tts-1' },
      transcribe: { providerId: 'openai', model: 'whisper-1' },
      realtime: { providerId: 'voice', model: 'realtime-model' },
    },
  };
  const ai = createAiService(() => settings, (value) => `${value}-key`);

  const openaiModels = await ai.fetchModels({ id: 'openai', protocol: 'openai', baseUrl: `${origin}/openai/v1` });
  assert.deepEqual(openaiModels, ['dall-e-3', 'gpt-4o-mini', 'tts-1']);
  const anthropicModels = await ai.fetchModels({ protocol: 'anthropic', baseUrl: `${origin}/anthropic/v1`, apiKey: 'draft-key' });
  assert.deepEqual(anthropicModels, ['claude-3-5-sonnet']);
  await assert.rejects(() => ai.fetchModels({ id: 'openai', protocol: 'openai', baseUrl: 'http://127.0.0.1:9999/v1' }), /重新填写密钥/);

  const chatReq = {
    message: '帮我设置提醒',
    persona: 'muse',
    petName: '星野',
    personaDescription: '# SOUL\n温柔可靠',
    history: [{ role: 'assistant', text: '孤立回复' }],
    enabledServers: ['desktop-reminders'],
  };
  const openai = await ai.chat(chatReq);
  assert.equal(openai.reply, '[emotion:happy][action:wave] 你好');
  assert.deepEqual(openai.functionCalls.map(({ id }) => id), ['one']);
  const chatReqRecord = requests.find((r) => r.url === '/openai/v1/chat/completions');
  assert.equal(chatReqRecord.body.model, 'chat-model');
  assert.ok(chatReqRecord.body.messages[0].content.includes('星野'));
  assert.ok(chatReqRecord.body.messages[0].content.includes('<SOUL>'));
  assert.equal(chatReqRecord.body.messages[1].role, 'user');
  assert.equal(chatReqRecord.headers.authorization, 'Bearer openai-key');

  settings.defaults.chat = { providerId: 'anthropic', model: 'claude-model' };
  const anthropic = await ai.chat(chatReq);
  assert.equal(anthropic.reply, '收到');
  assert.equal(anthropic.functionCalls[0].name, 'list_reminders');

  const image = await ai.image('舞动的角色');
  assert.equal(image.mime, 'image/png');

  const speech = await ai.speech({ text: '早上好呀', voice: 'nova', format: 'mp3' });
  assert.equal(speech.mime, 'audio/mpeg');
  assert.equal(Buffer.from(speech.base64, 'base64').subarray(0, 3).toString('ascii'), 'ID3');
  const speechReq = requests.find((r) => r.url === '/openai/v1/audio/speech');
  assert.equal(speechReq.body.model, 'tts-1');
  assert.equal(speechReq.body.voice, 'nova');

  const recording = { base64: Buffer.from('fake-audio').toString('base64'), mime: 'audio/webm' };
  const transcription = await ai.transcribe(recording);
  const cancelled = new Error('Recording cancelled');
  await assert.rejects(ai.transcribe(recording, AbortSignal.abort(cancelled)), cancelled);
  assert.equal(transcription.text, '帮我放一首轻快的歌');
  const sttReq = requests.find((r) => r.url === '/openai/v1/audio/transcriptions');
  assert.ok(String(sttReq.body).includes('whisper-1'));

  const sdp = 'v=0\r\ns=Mock offer\r\n';
  await assert.rejects(() => ai.realtime({ sdp: 'bad offer' }), /连接参数无效/);
  assert.equal(await ai.realtime({ sdp, persona: 'muse', petName: '星野' }), 'v=0\r\ns=Mock answer\r\n');
  const voiceReq = requests.find((r) => r.url === '/voice/v1/realtime/calls');
  assert.equal(voiceReq.method, 'POST');
  assert.equal(voiceReq.headers.authorization, 'Bearer voice-key');
  const form = await new Response(voiceReq.body, { headers: { 'Content-Type': voiceReq.headers['content-type'] } }).formData();
  assert.equal(form.get('sdp'), sdp);
  const session = JSON.parse(form.get('session'));
  assert.equal(session.type, 'realtime');
  assert.equal(session.model, 'realtime-model');
  assert.ok(session.instructions.includes('星野'));
  assert.deepEqual(session.tools.map((tool) => tool.name), ['trigger_dance_move', 'perform_custom_motion']);

  settings.defaults.chat = { providerId: 'openai', model: 'chat-model' };
  const reaction = await ai.react({
    event: 'pat_head',
    persona: 'muse',
    petName: '星野',
    behaviorSummary: '互动统计: 摸头5次',
  });
  assert.ok(reaction.reply.includes('[action:nod]'));
  assert.equal(reaction.functionCalls[0].name, 'record_user_habit');

  const analysis = await ai.analyzeHabits({
    persona: 'muse',
    petName: '星野',
    behaviorSummary: '行为统计: 深夜活跃',
    recentMessages: [{ role: 'user', text: '我喜欢深夜听轻音乐' }],
  });
  assert.ok(analysis.summary.includes('深夜'));
  assert.equal(analysis.insights[0].category, 'habit');

  const greeting = await ai.specialGreeting({
    occasionName: '春节',
    dateLabel: '节日',
    isComfort: false,
    persona: 'muse',
    petName: '星野',
  });
  assert.ok(greeting.reply.includes('新年快乐'));

  const extChat = await ai.chat({
    message: '明天早上9点喊我，顺便查一下上海天气',
    persona: 'muse',
    petName: '星野',
    enabledServers: ['desktop-reminders'],
    externalTools: [{
      serverId: 'srv-weather',
      serverName: 'WeatherMCP',
      name: 'get_weather',
      description: 'Query city weather',
      inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
    }],
  });
  assert.equal(extChat.functionCalls.length, 2);
  assert.equal(extChat.functionCalls[0].name, 'create_reminder');
  assert.equal(extChat.functionCalls[0].args.trigger_at, '2026-12-07 09:00');
  assert.equal(extChat.functionCalls[1].serverId, 'srv-weather');
  assert.equal(extChat.functionCalls[1].externalToolName, 'get_weather');
  assert.deepEqual(extChat.functionCalls[1].args, { city: 'Shanghai' });

  const rename = { ...chatReq, message: '以后叫你星灵，打开安静陪伴', enabledServers: ['companion-settings'] };
  assert.deepEqual((await ai.chat(rename)).functionCalls, [
    { id: 'settings-0', name: 'update_companion_settings', args: { name: '星灵', quiet_companion: true } },
  ]);
  assert.deepEqual((await ai.chat({ ...rename, enabledServers: [] })).functionCalls, []);

  const enPrompt = buildChatSystemPrompt({ persona: 'muse', petName: 'Terpsi', locale: 'en' });
  assert.ok(enPrompt.includes('Reply in natural, warm, concise English'));
  assert.equal(enPrompt.includes('用简短自然的中文口语回复'), false);
  const jaPrompt = buildChatSystemPrompt({ persona: 'muse', petName: 'Terpsi', locale: 'ja' });
  assert.ok(jaPrompt.includes('Reply in natural, warm, concise Japanese'));
  const zhPrompt = buildChatSystemPrompt({ persona: 'muse', petName: 'Terpsi', locale: 'zh-CN' });
  assert.ok(zhPrompt.includes('Reply in natural, warm, concise Simplified Chinese'));
});
