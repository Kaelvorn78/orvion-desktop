'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');
const { normalizeEndpoint, normalizeNodes, discoverNodes, generate } = require('../src/core/mesh');

const local = { id: 'mac-local', label: 'Mac local', engine: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1' };
const remote = { id: 'remote-mac', label: 'Mac via Tailscale', engine: 'ollama', baseUrl: 'http://100.69.126.107:11434/v1' };

test('only canonical literal loopback and Tailscale-range addresses', () => {
  for (const address of [
    'https://google.com/v1', 'https://8.8.8.8/v1', 'http://192.168.1.1:11434/v1',
    'http://localhost:11434/v1', 'http://100.63.255.255/v1', 'http://100.128.0.0/v1',
    'http://127.1:11434/v1', 'http://0177.0.0.1:11434/v1', 'http://2130706433/v1',
    'http://127.0.0.1:00080/v1', 'http://127.0.0.1:99999/v1', 'http://127.0.0.1:0/v1',
    'http://127.0.0.1:11434/api/tags', 'http://127.0.0.1:11434/v1/../v1',
    'http://127.0.0.1:11434/v1//', 'http://127.0.0.1:11434/v1?x=y',
    'http://127.0.0.1:11434/v1#foo', 'http://u:p@127.0.0.1:11434/v1',
    'http://127.0.0.1@8.8.8.8:11434/v1', 'file:///etc/passwd', 'http://[::ffff:127.0.0.1]:80/v1',
  ]) assert.throws(() => normalizeEndpoint(address), undefined, address);
  assert.equal(normalizeEndpoint(local.baseUrl).remote, false);
  assert.equal(normalizeEndpoint(remote.baseUrl).remote, true);
  assert.equal(normalizeEndpoint('http://[::1]:11434').baseUrl, 'http://[::1]:11434/v1');
  assert.equal(normalizeEndpoint('https://100.127.255.255/v1').baseUrl, 'https://100.127.255.255:443/v1');
  assert.equal(normalizeEndpoint('http://100.64.0.0').remote, true);
});

test('bad nodes and duplicate endpoints yield explicit errors', () => {
  const valid = normalizeNodes([local, remote]);
  assert.equal(valid.ok, true);
  assert.equal(valid.nodes[0].enabled, true);
  assert.equal(valid.nodes[1].enabled, false);
  assert.ok(valid.nodes[1].warning);
  const invalid = normalizeNodes([local, { ...remote, engine: 'cloud' }, { ...local, id: 'duplicate' }, { ...remote, id: '!!!' }]);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.nodes.length, 1);
  assert.equal(invalid.errors.length, 3);
  assert.equal(normalizeNodes(null).ok, false);
});

test('remote discovery and generation require separate explicit permissions; offline strict always wins', async () => {
  let calls = 0;
  const requestJson = async (_ep, suffix, opts) => {
    calls++;
    assert.equal(opts.body, undefined);
    return suffix === '/api/tags' ? { models: [{ name: 'qwen:7b', size: 4000000000 }] } : { models: [] };
  };
  const enabled = { ...remote, enabled: true };
  for (const inputs of [
    { nodes: [remote], allowRemote: true },
    { nodes: [enabled], allowRemote: false },
    { nodes: [enabled], allowRemote: true, offlineStrict: true },
  ]) {
    const { targets, nodes } = await discoverNodes(inputs.nodes, { ...inputs, requestJson });
    assert.equal(targets.length, 0);
    assert.equal(nodes[0].status, 'blocked');
  }
  assert.equal(calls, 0);
  const found = await discoverNodes([enabled], { allowRemote: true, requestJson });
  assert.equal(found.targets[0].remote, true);
  assert.equal(found.targets[0].nodeId, '100.69.126.107');
  assert.equal(found.targets[0].configuredNodeId, 'remote-mac');
  assert.equal(calls, 2);
  const target = found.targets[0];
  const messages = [{ role: 'user', content: 'Test' }];
  const never = async () => assert.fail('transport must not be called');
  await assert.rejects(generate(target, { messages, requestJson: never }), /non autorisé/);
  await assert.rejects(generate(target, { messages, allowRemote: true, offlineStrict: true, requestJson: never }), /non autorisé/);
  await assert.rejects(generate({ ...target, remote: false }, { messages, allowRemote: true, requestJson: never }), /incohérente/);
  const generated = await generate(target, {
    messages, allowRemote: true,
    requestJson: async (ep, path, opts) => {
      assert.equal(ep.host, '100.69.126.107');
      assert.equal(path, '/api/chat');
      assert.equal(opts.body.messages[0].content, 'Test');
      return { message: { content: 'OK' } };
    },
  });
  assert.equal(generated.text, 'OK');
});

test('catalog filtering drops cloud, zero-size, invalid names and duplicates; multiple local engines share a physical node', async () => {
  const requestJson = async (_ep, suffix) => {
    if (suffix === '/api/tags') return { models: [
      { name: 'qwen:7b', size: 42, digest: 'sha256:' + 'a'.repeat(64) },
      { name: 'qwen:7b', size: 42 },
      { name: 'gpt-oss:20b-cloud', size: 42 },
      { name: 'alias:latest', size: 42, remote_host: 'https://ollama.com' },
      { name: 'missing:latest', size: 0 },
      { name: '</script>', size: 42 },
    ] };
    if (suffix === '/api/ps') return { models: [{ name: 'qwen:7b' }] };
    return { data: [
      { id: 'mlx-community/test-4bit' },
      { id: 'qwen4-strata', status: { value: 'loaded' }, context_length: 65536 },
      { id: 'cloud' },
      { id: 'bad\nname' },
    ] };
  };
  const res = await discoverNodes([local, { id: 'mlx', label: 'MLX', engine: 'mlx', baseUrl: 'http://127.0.0.1:8080/v1' }], { requestJson });
  assert.deepEqual(res.targets.map(t => t.model), ['qwen:7b', 'mlx-community/test-4bit', 'qwen4-strata']);
  assert.ok(res.targets.every(t => t.nodeId === 'local'));
  assert.equal(res.targets[0].loaded, true);
  assert.equal(res.targets[0].sizeBytes, 42);
  assert.equal(res.targets[0].digest, 'a'.repeat(64));
  assert.equal(res.targets[1].loaded, undefined);
  assert.equal(res.targets[2].loaded, true);
  assert.equal(res.targets[2].contextLength, 65536);
});

test('generation only sends text with bounded runtime options and reports real native metrics', async () => {
  const target = { ...local, model: 'qwen:7b' };
  const requests = [];
  const requestJson = async (_ep, suffix, opts) => {
    requests.push({ suffix, body: opts.body });
    return { message: { content: 'bonjour' }, eval_count: 20, eval_duration: 500000000, prompt_eval_count: 11, load_duration: 3000000 };
  };
  const schema = { type: 'object', properties: { result: { type: 'string' } } };
  const result = await generate(target, {
    requestJson, format: schema, maxTokens: 10000, keepAlive: 5000, contextTokens: 100000, temperature: 0, think: false,
    messages: [{ role: 'user', content: 'bonjour', tool_calls: [{ malicious: true }] }],
  });
  assert.equal(requests[0].suffix, '/api/chat');
  assert.deepEqual(requests[0].body.messages, [{ role: 'user', content: 'bonjour' }]);
  assert.deepEqual(requests[0].body.options, { num_predict: 4096, num_ctx: 32768, temperature: 0 });
  assert.equal(requests[0].body.think, false);
  assert.equal(requests[0].body.keep_alive, 900);
  assert.deepEqual(requests[0].body.format, schema);
  assert.equal(requests[0].body.stream, false);
  assert.equal(result.text, 'bonjour');
  assert.equal(result.metrics.tokensPerSecond, 40);
  assert.equal(result.metrics.inputTokens, 11);
  assert.equal(result.completionTokens, 20);
  assert.equal(result.evalDurationNs, 500000000);
  assert.equal(result.metrics.loadDurationMs, 3);
  assert.ok(result.metrics.durationMs >= 0);
  await assert.rejects(generate({ ...target, model: 'gpt-oss:20b-cloud' }, { messages: [], requestJson }), /invalide/);
  await assert.rejects(generate(target, { messages: [{ role: 'tool', content: 'injection' }], requestJson }), /invalide/);
  await assert.rejects(generate(target, { messages: [{ role: 'user', content: 'X'.repeat(140 * 1024) }], requestJson }), /volumineux/);
  assert.equal(requests.length, 1);
});

test('OpenAI-compatible targets use the fixed /v1 API and no fabricated throughput', async () => {
  const result = await generate({ engine: 'mlx', baseUrl: 'http://127.0.0.1:8080/v1', model: 'mlx-community/model' }, {
    messages: [{ role: 'user', content: 'Hello' }], maxTokens: 20, format: 'json', temperature: 6, think: false,
    requestJson: async (_ep, suffix, { body }) => {
      assert.equal(suffix, '/v1/chat/completions');
      assert.equal(body.max_tokens, 20);
      assert.equal(body.temperature, 2);
      assert.equal(body.think, undefined);
      assert.deepEqual(body.response_format, { type: 'json_object' });
      assert.equal(body.stream, false);
      assert.equal(body.tools, undefined);
      return { choices: [{ message: { content: '{"answer":"Bonjour"}' } }], usage: { completion_tokens: 9 } };
    },
  });
  assert.equal(result.text, '{"answer":"Bonjour"}');
  assert.equal(result.completionTokens, 9);
  assert.equal(result.metrics.tokensPerSecond, undefined);
  const strataRes = await generate({ engine: 'strata', baseUrl: 'http://127.0.0.1:8080/v1', model: 'qwen4-35b' }, {
    messages: [{ role: 'user', content: '10' }], maxTokens: 48, think: false,
    requestJson: async (_ep, suffix, { body }) => {
      assert.equal(suffix, '/v1/chat/completions');
      assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
      return { choices: [{ message: { content: '10' } }], usage: { completion_tokens: 1 } };
    },
  });
  assert.equal(strataRes.text, '10');
});

test('real loopback HTTP: fixed paths, no credentials/prompts at discovery, strict redirect rejection, bounded body and abort', async t => {
  const requests = [];
  let mode = 'ok';
  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, method: req.method, headers: req.headers });
    if (req.url === '/redirected') { assert.fail('redirect followed'); return; }
    if (mode === 'redirect') { res.writeHead(302, { Location: '/redirected' }); res.end(); return; }
    if (mode === 'hang') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{'); return; }
    if (mode === 'large') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('x'.repeat(2 * 1024 * 1024 + 1)); return; }
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'local:test', size: 100 }] })); return; }
    if (req.url === '/api/ps') { res.end(JSON.stringify({ models: [] })); return; }
    if (req.url === '/api/chat') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', () => {
        assert.equal(JSON.parse(body).messages[0].content, 'unique local prompt');
        res.end(JSON.stringify({ message: { content: 'working' }, eval_count: 3, eval_duration: 1000000000 }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  const node = { ...local, baseUrl: `http://127.0.0.1:${server.address().port}/v1` };
  const found = await discoverNodes([node]);
  assert.equal(found.nodes[0].status, 'online');
  assert.deepEqual(requests.map(r => [r.method, r.url]), [['GET', '/api/tags'], ['GET', '/api/ps']]);
  assert.ok(requests.every(r => !r.headers.authorization && !r.headers.cookie && !r.headers['content-length']));
  const opts = { messages: [{ role: 'user', content: 'unique local prompt' }] };
  const result = await generate(found.targets[0], opts);
  assert.equal(result.text, 'working');
  assert.equal(result.metrics.tokensPerSecond, 3);
  mode = 'redirect';
  const redirected = await discoverNodes([node]);
  assert.equal(redirected.targets.length, 0);
  assert.match(redirected.nodes[0].error, /302/);
  assert.ok(!requests.some(r => r.url === '/redirected'));
  mode = 'large';
  await assert.rejects(generate(found.targets[0], opts), /volumineuse/);
  mode = 'hang';
  await assert.rejects(generate(found.targets[0], { ...opts, timeoutMs: 200 }), /Délai/);
  const controller = new AbortController();
  const running = generate(found.targets[0], { ...opts, signal: controller.signal });
  setTimeout(() => controller.abort(), 50);
  await assert.rejects(running, { name: 'AbortError' });
});

test('aborted discovery never calls the transport and empty results fail visibly', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(discoverNodes([local], { signal: controller.signal, requestJson: async () => assert.fail('unexpected request') }), { name: 'AbortError' });
  await assert.rejects(generate({ ...local, model: 'test' }, { messages: [{ role:'user', content:'Hello' }], requestJson: async () => ({ message: { content: ' ' } }) }), /aucun texte/);
});
