import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';

const source = readFileSync(new URL('../ai.js', import.meta.url), 'utf8');
const require = createRequire(import.meta.url);

// Run the server and client in memory. No sockets, credential files or account.
async function fixture(overrides = {}) {
  const chat = {
    signIn: async () => ({sharing:true}),
    disconnect: async () => {},
    cancelSignIn() {},
    listModels: async () => [{slug:'mock'}],
    ...overrides
  };
  const module = {exports:{}};
  let handler, openBrowser;
  const ready = new Promise(resolve => {
    const localRequire = Object.assign(name => {
      if (name === './chat-session.cjs') return async (_, callback) => { openBrowser = callback; return chat; };
      if (name === 'node:http') return {createServer(fn) {
        handler = fn;
        return {listen:resolve};
      }};
      return require(name);
    }, {main:module});
    vm.runInNewContext(source, {
      module, require:localRequire, process:{env:{CHATGPT_KIT:'mock', PORT:'8771'}},
      Buffer, AbortController, setTimeout, clearTimeout,
      window:{molApp:{current:()=>({title:'Helium',atoms:[{elem:'He'}]})}},
      document:{getElementById:()=>null, querySelector:()=>null},
      fetch:(url, options) => post(url.slice(5), options.body)
    });
  });
  await ready;
  let cookie = '';
  async function post(route, body = '{}', headers = {}) {
    const req = {
      method:'POST', url:'/api/' + route,
      headers:{host:'127.0.0.1:8771', origin:'http://127.0.0.1:8771',
        'content-type':'application/json', cookie, 'x-sign-in-attempt':'00000000-0000-4000-8000-000000000001', ...headers},
      async *[Symbol.asyncIterator]() { yield Buffer.from(body); }
    };
    const result = new Headers();
    const res = Object.assign(new EventEmitter(), {
      setHeader:(key,value)=>result.set(key,value),
      writeHead(status) { this.status = status; },
      end(text) { this.text = text; }
    });
    await handler(req,res);
    res.emit('close');
    if (result.has('set-cookie')) cookie = result.get('set-cookie').split(';')[0];
    return new Response(res.text || null, {status:res.status, headers:result});
  }
  return {post, ask:module.exports.askAI, openBrowser};
}

test('chat session requires consent and permits a retry', async () => {
  let attempts = 0, disconnects = 0;
  const {post} = await fixture({
    signIn:async () => ({sharing:++attempts > 1}),
    disconnect:async () => { disconnects++; }
  });
  const denied = await post('login');
  assert.equal(denied.status,403);
  assert.equal(denied.headers.has('set-cookie'),false);
  assert.equal(disconnects,1);
  assert.equal((await post('login')).status,204);
});

test('session cookie, text question, literal answer and logout', async () => {
  let request;
  const {post,ask} = await fixture({
    streamResponse:async options => {
      request = options;
      return {text:'load aspirin\nSMILES: CC'};
    }
  });
  for (const route of ['session','ask','logout']) assert.equal((await post(route)).status,401);
  const login = await post('login');
  assert.equal(login.status,204);
  const header = login.headers.get('set-cookie');
  for (const flag of ['HttpOnly','SameSite=Strict','Path=/api/']) assert.ok(header.includes(flag));
  assert.equal((await post('session')).status,204);
  assert.equal((await post('login')).status,409);
  assert.equal((await post('ask','{}')).status,400);
  assert.equal(await ask('Which element?'), 'load aspirin\nSMILES: CC');
  assert.equal(request.model,'mock');
  const payload = JSON.parse(request.input[0].content);
  assert.equal(payload.question,'Which element?');
  assert.equal(payload.molecule.atoms[0].elem,'He');
  assert.equal(request.tools,undefined);
  const logout = await post('logout');
  assert.equal(logout.status,204);
  assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await post('session','{}',{cookie:header.split(';')[0]})).status,401);
});

test('replace a lost cookie only via explicit reconnect and new consent', async () => {
  let disconnected = 0;
  const {post,ask} = await fixture({
    disconnect:async () => {disconnected++;},
    listModels:async () => []
  });
  const old = (await post('login')).headers.get('set-cookie').split(';')[0];
  assert.equal((await post('login','{}',{cookie:''})).status,409);
  assert.equal(disconnected,0);
  assert.equal((await post('reconnect','{}',{cookie:''})).status,204);
  assert.equal(disconnected,1);
  assert.equal((await post('session','{}',{cookie:old})).status,401);
  await assert.rejects(ask('Test'),/No ChatGPT models/);
});

test('the sign-in link belongs to the active attempt and expires when it completes', async () => {
  let finish;
  const waiting = new Promise(resolve => { finish = resolve; });
  const {post, openBrowser} = await fixture({ signIn: () => waiting });
  const login = post('login');
  assert.equal((await post('login-url')).status, 204);
  assert.equal((await post('login-url', '{}', { 'x-sign-in-attempt': 'unrelated' })).status, 404);
  const url = 'https://auth.openai.com/authorize?state=example';
  openBrowser(url);
  const link = await post('login-url');
  assert.equal(link.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await link.json(), { url });
  finish({ sharing: true });
  assert.equal((await login).status, 204);
  assert.equal((await post('login-url')).status, 404);
});
