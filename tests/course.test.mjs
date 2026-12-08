import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const cli = fileURLToPath(new URL('../scripts/course.mjs', import.meta.url));
const pages = [
  ['fixture.chaoxing.com', 'chapters.html', '章节回归页'],
  ['fixture.zhihuishu.com', 'wisdom.html', '智慧树回归页'],
  ['rdjypx.bjut.edu.cn', 'bjut.html', '北工大回归页'],
  ['fixture.chaoxing.com', 'questions.html', '习题回归页'],
];
const fixtures = new Map();
let server;
let browser;
let browserExit;
let profile;
let cdpPort;
let tabs;

async function command(action, title) {
  const args = [cli, cdpPort, action];
  if (title) args.push(tabs.find(tab => tab.title === title).id);
  const { stdout } = await run(process.execPath, args, { timeout: 12_000 });
  return JSON.parse(stdout);
}

async function until(read, message) {
  const deadline = Date.now() + 12_000;
  do {
    const result = await read();
    if (result) return result;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error(message);
}

before(async () => {
  const executable = process.env.COURSE_TEST_BROWSER;
  assert.ok(executable, '将 COURSE_TEST_BROWSER 指向 Chrome 或 Edge 的可执行文件');
  for (const [, filename] of pages) {
    fixtures.set('/' + filename, await readFile(new URL('fixtures/' + filename, import.meta.url)));
  }
  server = createServer((request, response) => {
    const body = fixtures.get(request.url);
    if (!body) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const urls = pages.map(([host, filename]) => `http://${host}:${port}/${filename}`);
  profile = await mkdtemp(join(tmpdir(), 'course-assistant-test-'));
  browser = spawn(executable, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--disable-background-networking',
    '--disable-component-update',
    '--no-proxy-server',
    '--host-resolver-rules=' + [
      ...new Set(pages.map(([host]) => 'MAP ' + host + ' 127.0.0.1')),
      'MAP * ~NOTFOUND',
      'EXCLUDE localhost',
    ].join(', '),
    urls[0],
  ], { windowsHide: true, stdio: 'ignore' });
  browserExit = new Promise(resolve => browser.once('exit', resolve));
  await once(browser, 'spawn');
  cdpPort = await until(async () => {
    assert.equal(browser.exitCode, null, '浏览器提前退出');
    const detail = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return '';
    });
    return detail.trim().split(/\r?\n/)[0];
  }, '浏览器调试端口未启动');
  for (const url of urls.slice(1)) {
    const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(url)}`, {
      method: 'PUT',
      signal: AbortSignal.timeout(5_000),
    });
    assert.ok(response.ok, '无法打开测试页面');
    await response.body.cancel();
  }
  tabs = await until(async () => {
    const listed = await command('list');
    return pages.every(([, , title]) => listed.some(tab => tab.title === title)) && listed;
  }, '浏览器未加载本地测试页面');
});

after(async () => {
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    browser.kill();
    await browserExit;
  }
  if (server) await new Promise(resolve => server.close(resolve));
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('学习通目录逐章判定，保留同名条目，忽略隐藏标记和子章节标记', async () => {
  const result = await command('scan', '章节回归页');
  assert.deepEqual(result.progress, ['2/6']);
  assert.equal(result.chapterTotal, 8);
  assert.deepEqual(result.chapterDetails.map(({ title, status }) => [title, status]), [
    ['第一节', 'completed'],
    ['第二节', 'incomplete'],
    ['第三节', 'unknown'],
    ['复习', 'completed'],
    ['复习', 'incomplete'],
    ['标记冲突', 'unknown'],
    ['父级章节', 'unknown'],
    ['子级章节', 'completed'],
  ]);
  assert.deepEqual(result.chapters, ['第一节', '第二节', '第三节', '复习', '标记冲突', '父级章节', '子级章节']);
});

test('智慧树目录识别明确标记，无标记的小节保持未知', async () => {
  const { chapterDetails } = await command('scan', '智慧树回归页');
  assert.deepEqual(chapterDetails.map(item => item.status), ['completed', 'incomplete', 'unknown']);
});

test('北工大通用目录保留页面总数和 40 条输出上限', async () => {
  const result = await command('scan', '北工大回归页');
  assert.equal(result.site, 'BJUT');
  assert.equal(result.total, 42);
  assert.equal(result.chapterTotal, 42);
  assert.equal(result.chapters.length, 40);
  assert.equal(result.chapterDetails.length, 40);
  assert.deepEqual(result.chapterDetails.slice(0, 3).map(item => item.status), [
    'completed', 'incomplete', 'unknown',
  ]);
});

test('嵌套题干保留可见选项，独立小题分别返回', async () => {
  const result = await command('questions', '习题回归页');
  assert.equal(result.total, 5);
  assert.deepEqual(result.questions.map(question => question.options), [
    ['甲', '乙'], ['丙', '丁'], ['一'], ['二'], [],
  ]);
  for (const [index, title] of ['嵌套题干', '共用题干', '第一小题', '第二小题', '独立题干'].entries()) {
    assert.ok(result.questions[index].text.includes(title), result.questions[index].text);
  }
  const status = await command('status', '习题回归页');
  assert.equal(status.stop, '存在题目或表单');
});
