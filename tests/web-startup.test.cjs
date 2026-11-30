const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const buildDir = path.resolve(__dirname, '..', process.env.WEB_BUILD_DIR || 'out/web');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg' };
let server, browser, baseUrl;

before(async () => {
    assert(existsSync(path.join(buildDir, 'index.wasm')), 'Build first with npm run build:web');
    server = createServer(async (req, res) => {
        const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        const file = path.resolve(buildDir, `.${pathname === '/' ? '/index.html' : pathname}`);
        if (!file.startsWith(buildDir + path.sep)) {
            res.writeHead(403).end();
            return;
        }
        try {
            const data = await readFile(file);
            res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
            res.end(data);
        } catch {
            res.writeHead(404).end();
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
        args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
});

after(async () => {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
});

async function openApp(t, failure) {
    const page = await browser.newPage();
    t.after(() => page.close());
    const errors = [], logs = [], exceptions = [], failedRequests = [];
    page.on('console', message => {
        if (message.type() === 'error') errors.push(message.text());
        if (message.type() === 'log') logs.push(message.text());
    });
    page.on('pageerror', error => exceptions.push(error.message));
    page.on('response', response => {
        if (response.status() >= 400) failedRequests.push(response.url());
    });
    await page.addInitScript(failure => {
        const originalError = console.error;
        window.startupErrors = [];
        console.error = (...args) => {
            window.startupErrors.push(args.join(' '));
            originalError.apply(console, args);
        };
        if (failure === 'unavailable') {
            Object.defineProperty(navigator, 'gpu', { value: undefined });
        } else if (failure === 'null-adapter') {
            navigator.gpu.requestAdapter = async () => null;
        } else if (failure === 'adapter-rejection') {
            navigator.gpu.requestAdapter = async () => { throw new Error('test adapter rejection'); };
        } else if (failure === 'device-rejection') {
            GPUAdapter.prototype.requestDevice = async () => { throw new Error('test device rejection'); };
        }
    }, failure);
    await page.goto(baseUrl);
    return { page, errors, logs, exceptions, failedRequests };
}

for (const [name, failure, diagnostic] of [
    ['WebGPU is unavailable', 'unavailable', 'WebGPU is not available.'],
    ['no adapter is available', 'null-adapter', 'failed to find adapter.'],
    ['adapter rejection', 'adapter-rejection', 'test adapter rejection'],
    ['device rejection', 'device-rejection', 'test device rejection'],
]) {
    test(`startup exits cleanly on ${name}`, async t => {
        const { page, errors, logs, exceptions } = await openApp(t, failure);
        await page.waitForFunction(() => window.startupErrors.some(error => error.includes('engine initialization failed.')), null, { timeout: 5000 });
        const diagnostics = [...errors, ...logs];
        assert(diagnostics.some(message => message.includes(diagnostic)), diagnostics.join('\n'));
        assert(!logs.includes('engine initialized.'), 'must not report successful initialization');
        assert(!logs.includes('world initialized.'), 'must not start a world without a device');
        assert.deepEqual(exceptions, [], 'must not crash after failed initialization');
    });
}

test('startup loads browser assets and decodes audio', async t => {
    const { page, errors, logs, exceptions, failedRequests } = await openApp(t);
    await page.waitForFunction(() => !!window.audioBuffers?.click, null, { timeout: 10000 });
    assert(logs.includes('engine initialized.'));
    assert(logs.includes('world initialized.'));
    assert.match(await page.locator('#canvas').evaluate(canvas => canvas.style.cursor), /assets\/cursor\.png/);
    for (const asset of ['fireball.mp3', 'cursor.png', 'cursor_red.png', 'favicon.ico']) {
        const response = await page.request.get(`${baseUrl}/assets/${asset}`);
        assert.equal(response.status(), 200, asset);
    }
    assert.match(await page.locator('link[rel="icon"]').getAttribute('href'), /^assets\/favicon\.ico$/);
    assert.deepEqual(failedRequests, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(exceptions, []);
    // Canvas rendering is checked separately; successful startup does not prove GPU presentation.
});

test('audio fetch errors report the HTTP status', async t => {
    const page = await browser.newPage();
    t.after(() => page.close());
    const errors = [];
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.route('**/*.mp3', route => route.fulfill({ status: 404, body: 'missing sound' }));
    const reported = page.waitForEvent('console', { predicate: message => message.text().includes('Audio load failed:') });
    await page.goto(baseUrl);
    await reported;
    assert(errors.some(error => error.includes('HTTP 404')), errors.join('\n'));
});
