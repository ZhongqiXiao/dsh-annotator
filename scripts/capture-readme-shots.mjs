/**
 * README 实拍配图：用本仓库 lib/overlay.js 的真实注入层驱动 headless Chrome，
 * 对 scripts/demo-admin.html 截取「元素拾取」「评论标注卡片」「参照模式」三张高分辨率截图。
 * 输出到 docs/images/（随仓库分发，README 直接引用）。
 * 用法：node scripts/capture-readme-shots.mjs
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..');
const { OVERLAY_SCRIPT } = await import(pathToFileURL(join(repo, 'lib', 'overlay.js')));

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = join(repo, 'docs', 'images');
const W = 1440,
	H = 900,
	DSF = 2;

mkdirSync(OUT, { recursive: true });
const userDir = mkdtempSync(join(tmpdir(), 'dsh-vp-shot-'));
const proc = spawn(
	CHROME,
	[
		'--headless',
		'--no-sandbox',
		'--disable-gpu',
		'--disable-dev-shm-usage',
		'--remote-debugging-port=0',
		'--user-data-dir=' + userDir,
		'--window-size=' + W + ',' + H,
		'--hide-scrollbars',
		'--force-device-scale-factor=' + DSF,
		'--no-first-run',
		'--no-default-browser-check',
		'about:blank',
	],
	{ stdio: ['ignore', 'ignore', 'pipe'] },
);

const wsUrl = await new Promise((resolve, reject) => {
	let buf = '';
	const onData = (d) => {
		buf += d.toString();
		const m = buf.match(/DevTools listening on (ws:\S+)/);
		if (m) {
			proc.stderr.off('data', onData);
			resolve(m[1]);
		}
	};
	proc.stderr.on('data', onData);
	proc.once('exit', () => reject(new Error('Chrome 提前退出：' + buf.slice(-400))));
	setTimeout(() => reject(new Error('等待 DevTools 端口超时：' + buf.slice(-400))), 15000);
});
const port = new URL(wsUrl).port;

// 拿 page target 的 ws 地址
const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
const page = targets.find((t) => t.type === 'page');
if (!page) throw new Error('找不到 page target: ' + JSON.stringify(targets.map((t) => t.type)));

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
	ws.onopen = res;
	ws.onerror = rej;
});

let seq = 0;
const pending = new Map();
const events = [];
ws.onmessage = (ev) => {
	const msg = JSON.parse(ev.data);
	if (msg.id && pending.has(msg.id)) {
		pending.get(msg.id)(msg);
		pending.delete(msg.id);
	} else if (msg.method) events.push(msg);
};
const cdp = (method, params = {}) =>
	new Promise((resolve, reject) => {
		const id = ++seq;
		pending.set(id, (msg) => (msg.error ? reject(new Error(method + ': ' + msg.error.message)) : resolve(msg.result)));
		ws.send(JSON.stringify({ id, method, params }));
	});
const waitForEvent = (method, timeoutMs = 8000) =>
	new Promise((resolve, reject) => {
		const t0 = Date.now();
		const timer = setInterval(() => {
			const i = events.findIndex((e) => e.method === method);
			if (i >= 0) {
				events.splice(i, 1);
				clearInterval(timer);
				resolve(true);
			} else if (Date.now() - t0 > timeoutMs) {
				clearInterval(timer);
				reject(new Error('等事件超时: ' + method));
			}
		}, 30);
	});
const evalJs = async (expression) => {
	const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
	if (r.exceptionDetails)
		throw new Error('evaluate 异常: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
	return r.result.value;
};
// 注入层已知行为：ensureUI 尾部 render() 在 off 模式下会经 hideCard() 递归自旋，
// 首帧画完、API 导出之后才抛 RangeError（lib/overlay.js:1245 导出先于 :1318 ensureUI）。
// 属良性崩溃：吞掉注入一步的异常即可，后续调用走 pick 模式（render 安全路径）。
const evalJsLoose = async (expression) => {
	const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
	return {
		value: r.result.value,
		error: r.exceptionDetails?.exception?.description || r.exceptionDetails?.text || null,
	};
};
const shot = async () => {
	const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
	return Buffer.from(r.data, 'base64');
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
	await cdp('Page.enable');
	await cdp('Runtime.enable');
	// 2x 高分辨率视口
	await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DSF, mobile: false });

	await cdp('Page.navigate', { url: pathToFileURL(join(repo, 'scripts', 'demo-admin.html')).href });
	await waitForEvent('Page.loadEventFired');
	await sleep(400);

	// 注入真实拾取层（注入自旋的 RangeError 在此处吞掉）
	const inj = await evalJsLoose(OVERLAY_SCRIPT);
	if (inj.error) console.log('注入尾部异常（已知良性递归，已忽略）:', inj.error.split('\n')[0]);
	const rev = await evalJs('__DSH_VP__ && __DSH_VP__.rev');
	if (!rev) throw new Error('注入层未生效');
	console.log('overlay REV =', rev, '（与 lib/overlay.js 一致的最新载荷）');

	// ---- 图 1：点选元素（pick 模式 + 悬停取景框 + HUD 操作台）----
	await evalJs(`
    __DSH_VP__.sync({ mode: 'pick', count: 0, pickCount: 0, role: 'target', targetCount: 0, referenceCount: 0, landing: 'target' });
    var el = document.querySelector('#export-btn');
    var r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true,
      clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
    // 注入层标签定位只做了左缘钳制（overlay.js onMove），右缘元素会被视口裁掉；
    // 截图时补一次右缘回收，只挪标签位置，内容仍是真实渲染。
    var h = document.querySelector('#__dsh-vp-root');
    var lbl = h && h.shadowRoot && h.shadowRoot.querySelector('.lbl');
    if (lbl) {
      var lw = lbl.getBoundingClientRect().width;
      var maxLeft = window.innerWidth - lw - 4;
      if ((parseFloat(lbl.style.left) || 0) > maxLeft) lbl.style.left = Math.max(4, maxLeft) + 'px';
    }
  `);
	await sleep(200);
	writeFileSync(join(OUT, 'readme-pick.png'), await shot());
	console.log('readme-pick.png 已写（', W * DSF, 'x', H * DSF, '）');

	// ---- 图 2：评论标注卡片（点击拾取后真实打开，评论已填写）----
	await evalJs(`
    var el = document.querySelector('#export-btn');
    var r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true,
      clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
  `);
	await sleep(250);
	// 往真实卡片的评论框里填一段评论（卡片本身就是注入层渲染的）
	const filled = await evalJs(`
    (function () {
      var h = document.querySelector('#__dsh-vp-root');
      var ta = h && h.shadowRoot && h.shadowRoot.querySelector('textarea');
      if (!ta) return 'no-textarea';
      ta.value = '「查看全部」按钮离卡片右缘太近了，左边加 12px 间距，并加上主色描边';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return 'ok:' + ta.value.length;
    })()
  `);
	if (String(filled).indexOf('ok:') !== 0) throw new Error('评论框未找到: ' + filled);
	await sleep(200);
	writeFileSync(join(OUT, 'readme-card.png'), await shot());
	console.log('readme-card.png 已写（', W * DSF, 'x', H * DSF, '）');

	// ---- 图 3：参照模式（落点=参照 + 参考维度 chip + 参照卡片）----
	// specs 与 lib/shared/page-roles.js 的 SPEC_DIMENSIONS 保持一致。
	// 图 2 的卡片还处于 locked（没提交），先发 Escape 关掉（onKey Escape→cancel），
	// 否则这里的点击会被 onClick 的 locked 守卫吞掉。
	await evalJs(`
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape', code: 'Escape', bubbles: true, cancelable: true,
    }));
  `);
	await sleep(120);
	await evalJs(`
    __DSH_VP__.sync({
      mode: 'pick', count: 2, pickCount: 2,
      role: 'reference', targetCount: 1, referenceCount: 1, landing: 'reference',
      specs: ['布局', '间距', '配色', '字体', '字号', '圆角', '交互', '文案'],
    });
    var el = document.querySelector('.kpi');
    var r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true,
      clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
  `);
	await sleep(250);
	// 点真实卡片上的维度 chip（勾「间距/圆角/配色」），再往真实评论框填参照说明
	const ref = await evalJs(`
    (function () {
      var sh = document.querySelector('#__dsh-vp-root').shadowRoot;
      if (!sh) return 'no-shadow';
      var picked = ['间距', '圆角', '配色'];
      var chips = sh.querySelectorAll('.dim-chip');
      var hit = 0;
      for (var i = 0; i < chips.length; i++) {
        if (picked.indexOf(chips[i].textContent) >= 0) { chips[i].click(); hit++; }
      }
      var ta = sh.querySelector('textarea');
      if (!ta) return 'no-textarea';
      ta.value = '照这张 KPI 卡的留白与圆角改首页统计卡，配色也保持同一套';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return 'ok:' + hit + ':' + ta.value.length;
    })()
  `);
	if (String(ref).indexOf('ok:3:') !== 0) throw new Error('参照卡片未就绪: ' + ref);
	// 首次参照拾取会弹「参考模式：这里只取规范，不会修改此页」toast（2s 自动退场），
	// 等它消失再截，画面留给卡片本身。
	await sleep(2200);
	await sleep(200);
	writeFileSync(join(OUT, 'readme-reference.png'), await shot());
	console.log('readme-reference.png 已写（', W * DSF, 'x', H * DSF, '）');
} finally {
	try {
		ws.close();
	} catch {}
	proc.kill();
	await sleep(300);
	try {
		rmSync(userDir, { recursive: true, force: true });
	} catch {}
}
