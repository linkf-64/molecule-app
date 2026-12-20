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
  const window = { molApp }, document = { getElementById: () => null, querySelector: () => null };
  vm.runInNewContext(source, {
    window, module, fetch, document,
    navigator: {onLine: true}, AbortController, AbortSignal, setTimeout, clearTimeout
  });
  const ask = (question = 'Which groups are present?', signal = new AbortController().signal) =>
    module.exports.askAI(question, signal);
  return { ask, actions, requests, change, document, window, answerParts: module.exports.answerParts };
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

test('only server configuration selects the model', async () => {
  const env = {OPENAI_API_KEY:'mock'};
  let handler, model;
  const entry = {exports:{}};
  const require = Object.assign(() => ({createServer(fn) { handler = fn; return {listen(){}}; }}), {main:entry});
  vm.runInNewContext(source, {module:entry, require, process:{env}, Buffer, AbortController, setTimeout, clearTimeout,
    fetch:async (_, options) => {
      model = JSON.parse(options.body).model;
      return {ok:true,json:async()=>({output:[]})};
    }});
  const host = '127.0.0.1:8771';
  for (const [setting, expected] of [[undefined,'gpt-4.1-mini'],['  ','gpt-4.1-mini'],[' custom ','custom']]) {
    env.OPENAI_MODEL = setting;
    model = null;
    await handler({method:'POST',url:'/api/ask',headers:{host,origin:'http://'+host,'content-type':'application/json'},
      async *[Symbol.asyncIterator]() {yield Buffer.from(JSON.stringify({model:'ignored',input:[{role:'user',content:'test'}]}));}},
      {setHeader(){}, on(){},writeHead(n){assert.equal(n,200)},end(){}});
    assert.equal(model,expected);
  }
});

test('include viewer facts and only the active measurement', async () => {
  const {document, ask, requests} = fixture(answer('OK'), answer('OK'));
  const readout = {children: [{textContent:'Distance'}, {textContent:'C1–O2 1.2 Å'}, {className:'hint', textContent:'Click'}]};
  document.querySelector = selector => selector === '.measure-readout' ? readout : null;
  document.querySelectorAll = () => [['IUPAC name','methanal'], ['Stereo (CIP)','None']]
    .map(([textContent, value]) => ({textContent, nextElementSibling:{textContent:value}}));
  await ask();
  readout.hidden = true;
  await ask();
  const [active, hidden] = requests.map(r => JSON.parse(r.body.input[0].content).molecule);
  assert.equal(active.iupacName, 'methanal');
  assert.equal(active.stereo, 'None');
  assert.equal(active.measurement, 'Distance\nC1–O2 1.2 Å');
  assert.equal(hidden.measurement, undefined);
});

test('SMILES buttons require confirmation and preserve literal untrusted text', () => {
  const {document, window, actions, answerParts} = fixture();
  document.createElement = tag => ({tag});
  const unsafe = '<img src=x>\nSMILES: javascript:alert(1)\nSMILES: C<script>\nSMILES: ' + 'C'.repeat(161);
  assert.equal(answerParts(unsafe)[0], unsafe);
  const parts = answerParts('SMILES: C[C@H](O)F\nSMILES: c1ccccc1');
  assert.equal(parts[3].tag, 'button');
  window.confirm = () => false;
  parts[1].onclick();
  assert.deepEqual(actions, []);
  window.confirm = () => true;
  parts[1].onclick();
  assert.deepEqual(actions, [['load','smiles:C[C@H](O)F']]);
});

test('local files need consent and exclude filenames and raw records', async () => {
  const {window, ask, requests} = fixture(answer('Done'));
  const state = {...window.molApp.current(), local:true, title:'private.sdf', sdf:'raw-record'};
  window.molApp.current = () => state;
  window.confirm = () => false;
  await assert.rejects(ask(), /No molecule data sent/);
  assert.equal(requests.length,0);
  window.confirm = () => true;
  await ask();
  const {molecule} = JSON.parse(requests[0].body.input[0].content);
  assert.deepEqual(Object.keys(molecule).sort(), ['atoms','bonds','formula']);
  assert.doesNotMatch(JSON.stringify(requests[0].body), /private.sdf|raw-record/);
});
