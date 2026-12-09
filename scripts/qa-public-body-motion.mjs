// Exercise the shipped recognizer through the public UI with Chrome's synthetic video device.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { enterPreparedWorld } from './qa-game-entry.mjs';

const [, , output, url] = process.argv;
assert.ok(output && url, 'Pass an evidence directory and public or preview URL');
const origin = new URL(url).origin;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'],
});
const samples = [];
try {
  for (const mobile of [false, true]) {
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
    const context = await browser.newContext({
      viewport,
      isMobile: mobile,
      hasTouch: mobile,
      locale: 'ja-JP',
    });
    try {
      await context.grantPermissions(['camera'], { origin });
      // Observe real requests, tracks and worker messages without retaining pictures or landmarks.
      await context.addInitScript(() => {
        const probe = (window.cameraProbe = {
          audio: [],
          tracks: [],
          workers: 0,
          frames: 0,
          error: '',
        });
        const media = navigator.mediaDevices;
        const acquire = media.getUserMedia.bind(media);
        media.getUserMedia = async (constraints) => {
          probe.audio.push(constraints.audio);
          const stream = await acquire(constraints);
          probe.tracks.push(...stream.getTracks());
          return stream;
        };
        window.Worker = class extends Worker {
          constructor(url, options) {
            super(url, options);
            if (new URL(url, location.href).pathname !== '/src/motion-worker.js') return;
            probe.workers++;
            this.addEventListener('message', ({ data }) => {
              if (data.type === 'result') probe.frames++;
              if (data.type === 'error') probe.error = data.stage + ' ' + data.detail;
            });
          }
        };
      });
      const page = await context.newPage();
      const forbidden = [];
      const restricted = new Set();
      const hostingScripts = [];
      let cameraSelected = false;
      context.on('request', (request) => {
        const target = new URL(request.url());
        // Cloudflare can inject its page beacon on navigation, before the game or camera starts.
        if (
          !cameraSelected &&
          request.method() === 'GET' &&
          request.resourceType() === 'script' &&
          target.origin === 'https://static.cloudflareinsights.com' &&
          /^\/beacon\.min\.js(?:\/v[a-z0-9]+)?$/.test(target.pathname) &&
          !target.search &&
          request.frame() === page.mainFrame()
        ) {
          hostingScripts.push(target.href);
          return;
        }
        if (
          (/^https?:$/.test(target.protocol) && target.origin !== origin) ||
          /^\/api\/|^\/__dev\//.test(target.pathname) ||
          (request.method() !== 'GET' &&
            request.method() !== 'HEAD' &&
            target.pathname !== '/cdn-cgi/rum')
        )
          restricted.add(request);
      });
      page.on('websocket', (socket) => forbidden.push(['WebSocket', socket.url()]));
      const main = await page.goto(origin);
      assert.equal(main.headers()['permissions-policy'], 'camera=(self), microphone=()');
      const english = await context.request.head(origin + '/en/');
      assert.equal(english.status(), 200);
      assert.equal(english.headers()['permissions-policy'], main.headers()['permissions-policy']);
      const workerHeaders = await context.request.head(origin + '/src/motion-worker.js');
      assert.equal(workerHeaders.status(), 200);
      assert.equal(workerHeaders.headers()['content-security-policy'], "connect-src 'self'");
      const decline = page.getByRole('button', { name: /^(許可しない|Do not allow)$/ });
      if (await decline.isVisible()) await decline.click();
      await page.locator('#title-start').click();
      await page.locator('#setup-form input[name="name"]').fill('Motion QA');
      await page.locator('#setup-form input[value="cro-male"]').check();
      await page.locator('#setup-flow-yes').click();
      await page.locator('#mascot-start').click();
      await enterPreparedWorld(page, mobile);
      const entry = page.locator(mobile ? '[data-touch-action="body"]' : '#motion-open');
      await entry.waitFor({ state: 'visible' });
      assert.deepEqual(
        await page.evaluate(() => [cameraProbe.audio.length, cameraProbe.workers]),
        [0, 0],
      );
      cameraSelected = true;
      if (mobile) await entry.tap();
      else await entry.click();
      await page.waitForFunction(
        () =>
          cameraProbe.frames >= 2 ||
          cameraProbe.error ||
          document.querySelector('#motion-controls')?.dataset.state === 'ERROR',
        undefined,
        { timeout: 90000 },
      );
      const result = await page.evaluate(() => ({
        frames: cameraProbe.frames,
        workers: cameraProbe.workers,
        audio: cameraProbe.audio,
        tracks: cameraProbe.tracks.map((track) => [track.kind, track.readyState]),
        error: cameraProbe.error,
        status: document.querySelector('#motion-status')?.textContent,
      }));
      assert.ok(result.frames >= 2, JSON.stringify(result));
      assert.equal(result.workers, 1);
      assert.deepEqual(result.audio, [false]);
      assert.deepEqual(result.tracks, [['video', 'live']]);
      assert.equal(await page.locator('.motion-preview').getAttribute('data-masked'), 'true');
      assert.equal(await page.locator('#motion-review-open').count(), 0);
      const icons = page.locator('#motion-moves img');
      assert.equal(await icons.count(), 7);
      assert.ok(
        await icons.evaluateAll((all) =>
          all.every((icon) => icon.complete && icon.naturalWidth > 0),
        ),
      );
      const panel = page.locator('#motion-controls');
      const bounds = [await panel.boundingBox()];
      if (mobile) {
        assert.ok(
          bounds[0].width >= viewport.width - 32 &&
            bounds[0].y + bounds[0].height >= viewport.height - 24,
        );
        await page.setViewportSize({ width: 844, height: 390 });
        await page.waitForFunction(() => {
          const box = document.querySelector('#motion-controls').getBoundingClientRect();
          return box.left <= 16 && box.width < innerWidth / 2;
        });
        bounds.push(await panel.boundingBox());
      }
      await page.locator('#motion-quick-stop').click();
      await page.waitForFunction(() =>
        cameraProbe.tracks.every((track) => track.readyState === 'ended'),
      );
      await entry.waitFor({ state: 'visible' });
      for (const request of restricted) {
        if (request.failure()?.errorText === 'net::ERR_BLOCKED_BY_CSP') continue;
        forbidden.push([request.method(), request.url(), request.failure()?.errorText]);
      }
      assert.deepEqual(forbidden, []);
      samples.push({
        mobile,
        viewport,
        bounds,
        result,
        icons: 7,
        initialFaceMask: true,
        cameraEnded: true,
        hostingScriptsBeforeCamera: hostingScripts,
        forbidden,
      });
      console.log(
        'PASS',
        mobile ? 'portrait and landscape touch' : 'desktop',
        result.frames,
        'real inference frames',
      );
    } finally {
      await context.close();
    }
  }
  await writeFile(
    path.join(output, 'result.json'),
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        origin,
        browser: browser.version(),
        input: 'Chrome synthetic video device',
        samples,
      },
      null,
      2,
    ) + '\n',
  );
} finally {
  await browser.close();
}
