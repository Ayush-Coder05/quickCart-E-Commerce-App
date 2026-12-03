const fs = require('node:fs');
const { spawn } = require('node:child_process');
const path = require('node:path');

async function main() {
  const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-software-rasterizer',
    '--disable-extensions', '--no-first-run', '--remote-debugging-port=9228',
    `--user-data-dir=${path.join(__dirname, 'capture-browser')}`, 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });
  try {
    let targets;
    for (let i = 0; i < 30 && !targets; i++) {
      try { targets = await (await fetch('http://localhost:9228/json/list')).json(); } catch {}
      if (!targets) await new Promise(resolve => setTimeout(resolve, 500));
    }
    const ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    const pending = new Map();
    let id = 0;
    ws.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (pending.has(message.id)) {
        const handler = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) handler.reject(message.error);
        else handler.resolve(message.result);
      }
    };
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    function send(method, params = {}) {
      const request = ++id;
      return new Promise((resolve, reject) => {
        pending.set(request, { resolve, reject });
        ws.send(JSON.stringify({ id: request, method, params }));
      });
    }
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 490, height: 780, deviceScaleFactor: 1, mobile: false });
    for (const [route, pattern] of [['login', /sign in|log in|welcome back/i], ['signup', /create account|sign up/i]]) {
      await send('Page.navigate', { url: `http://localhost:8179/${route}` });
      let observed = '';
      for (let attempt = 0; attempt < 65; attempt++) {
        const { result } = await send('Runtime.evaluate', { expression: 'document.body?.innerText ?? ""', returnByValue: true });
        observed = result.value || '';
        if (pattern.test(observed) && /password/i.test(observed)) break;
        await new Promise(resolve => setTimeout(resolve, 700));
      }
      if (!pattern.test(observed) || !/password/i.test(observed)) throw new Error(`${route}: ${observed.slice(0, 250)}`);
      await new Promise(resolve => setTimeout(resolve, 700));
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(__dirname, `${route}.png`), Buffer.from(shot.data, 'base64'));
      console.log(`${route}: ${observed.replace(/\s+/g, ' ').slice(0, 180)}`);
    }
    ws.close();
  } finally {
    chrome.kill();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
