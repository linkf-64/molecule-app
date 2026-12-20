// Run with node tests/ai.test.mjs. Only the mock fetch is visible to ai.js.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../ai.js', import.meta.url), 'utf8');
const answer = text => ({
  type: 'message', role: 'assistant', status: 'completed',
  content: [{ type: 'output_text', text, annotations: [] }]
});
const call = (name, query) => ({
  type: 'function_call', name, call_id: 'call_1', arguments: JSON.stringify({ query })
});

function fixture(...responses) {
  const actions = [], requests = [];
  const state = {
    title: 'Formaldehyde', loaded: true, cid: 712, smiles: 'C=O',
    atoms: ['C', 'O', 'H', 'H'].map((elem, index) => ({ elem, index })),
    bonds: [{a: 0, b: 1, order: 2}, {a: 0, b: 2, order: 1}, {a: 0, b: 3, order: 1}],
    iso: new Map(), query: 'private-search-text'
  };
  // Real viewer atoms can reference complex renderer objects.
  state.atoms[0].renderer = state.atoms;
  const change = () => Object.assign(state, {
    title: 'Oxygen', cid: 977, smiles: 'O=O',
    atoms: [{ elem: 'O', index: 0 }, { elem: 'O', index: 1 }],
    bonds: [{ a: 0, b: 1, order: 2 }]
  });
  const molApp = {
    current: () => ({ ...state }),
    highlight(query) { actions.push(['highlight', query]); state.hl = query; },
    load(query) { actions.push(['load', query]); }
  };
  const module = { exports: {} };
  const fetch = async (url, options) => {
    requests.push({url, ...options, body: JSON.parse(options.body)});
    const next = responses.shift();
    if (!next) throw new Error('Unexpected request');
    if (typeof next === 'function') return next();
    return Response.json({status: 'completed', output: [next]});
  };
  vm.runInNewContext(source, {
    window: { molApp }, module, fetch, document: { getElementById: () => null, querySelector: () => null },
    navigator: {onLine: true}, AbortController, AbortSignal, setTimeout, clearTimeout
  });
  const ask = (question = 'Which groups are present?', signal = new AbortController().signal) =>
    module.exports.askAI(question, signal);
  return { ask, actions, requests, change };
}

test('send only molecule data and question, and never execute text as a command', async () => {
  const text = 'load aspirin';
  const {ask, requests, actions} = fixture(answer(text));
  assert.equal(await ask('What is this?'), text);
  assert.deepEqual(actions, []);
  assert.equal(requests.length, 1);
  const {url, method, headers, body} = requests[0];
  assert.equal(url, '/api/ask');
  assert.equal(method, 'POST');
  assert.equal(new Headers(headers).get('authorization'), null);
  assert.equal(body.store, false);
  assert.doesNotMatch(JSON.stringify(body), /private-search-text/);
  assert.deepEqual(body.tools.map(t => t.name).sort(), ['highlight', 'load']);
  for (const tool of body.tools) {
    assert.equal(tool.type, 'function');
    assert.equal(tool.strict, true);
    assert.equal(tool.parameters.additionalProperties, false);
    assert.deepEqual(tool.parameters.required, ['query']);
  }
  const {question, molecule} = JSON.parse(body.input[0].content);
  assert.equal(question, 'What is this?');
  assert.equal(molecule.name, 'Formaldehyde');
  assert.equal(molecule.formula, 'CH2O');
  assert.equal(molecule.cid, 712);
  assert.equal(molecule.smiles, 'C=O');
  assert.equal(molecule.atoms.length, 4);
  assert.equal(molecule.bonds.length, 3);
});

test('highlight calls the viewer once and reports the result to the model', async () => {
  const {ask, actions, requests} = fixture(call('highlight', 'carbonyl'), answer('Done.'));
  assert.equal(await ask('Show carbonyl groups'), 'Done.');
  assert.deepEqual(actions, [['highlight', 'carbonyl']]);
  assert.equal(requests.length, 2);
  const continuation = requests[1].body.input;
  const output = continuation.find(item => item.type === 'function_call_output');
  assert.equal(output.call_id, 'call_1');
  assert.equal(requests[1].body.tool_choice, 'none');
});

test('load requests a molecule without an answer about the prior model', async () => {
  const {ask, actions, requests} = fixture(call('load', 'oxygen'));
  assert.match(await ask('Load oxygen'), /oxygen/i);
  assert.deepEqual(actions, [['load', 'oxygen']]);
  assert.equal(requests.length, 1);
});

test('reject unsupported or malformed calls before any viewer action', async () => {
  for (const item of [
    call('setRenderer', 'classic'),
    call('highlight', 42),
    { ...call('load', 'oxygen'), arguments: '{' }
  ]) {
    const { ask, actions } = fixture(item);
    await assert.rejects(ask());
    assert.deepEqual(actions, []);
  }
});

test('discard a delayed highlight after the viewer changes molecule', async () => {
  const { ask, actions, change } = fixture(() => {
    change();
    return Response.json({ status: 'completed', output: [call('highlight', 'carbonyl')] });
  });
  await assert.rejects(ask());
  assert.deepEqual(actions, []);
});

test('missing server key and network errors leave the viewer untouched', async () => {
  const { ask, actions } = fixture(
    () => new Response('sensitive details', {status: 503}),
    () => { throw new Error('sensitive details'); }
  );
  await assert.rejects(ask(), /API key/i);
  await assert.rejects(ask(), error => error.message.length > 0 && !error.message.includes('sensitive details'));
  assert.deepEqual(actions, []);
});

test('a second tool call cannot start another viewer action', async () => {
  const {ask, actions, requests} = fixture(call('highlight', 'carbonyl'), call('load', 'oxygen'));
  await assert.rejects(ask());
  assert.deepEqual(actions, [['highlight', 'carbonyl']]);
  assert.equal(requests.length, 2);
});

test('cancelled requests cannot change the viewer even if a response arrives', async () => {
  const controller = new AbortController();
  const {ask, actions} = fixture(() => {
    controller.abort();
    return Response.json({status: 'completed', output: [call('load', 'oxygen')]});
  });
  await assert.rejects(ask('Load oxygen', controller.signal));
  assert.deepEqual(actions, []);
});
