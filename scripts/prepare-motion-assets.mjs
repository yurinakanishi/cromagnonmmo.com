import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url);
const pkg = JSON.parse(
  await readFile(new URL('node_modules/@mediapipe/tasks-vision/package.json', root)),
);
if (pkg.version !== '1.0.1')
  throw new Error(
    'Motion controls require @mediapipe/tasks-vision 1.0.1. Run pnpm install --frozen-lockfile.',
  );
const files = [
  'vision_bundle.mjs',
  'wasm/vision_wasm_module_internal.js',
  'wasm/vision_wasm_module_internal.wasm',
];
const records = [];
await mkdir(new URL('public/vendor/mediapipe/', root), { recursive: true });
await copyFile(
  new URL('public/motion/MEDIAPIPE-LICENSE.txt', root),
  new URL('public/vendor/mediapipe/LICENSE.txt', root),
);
for (const file of files) {
  const source = new URL(`node_modules/@mediapipe/tasks-vision/${file}`, root);
  const target = new URL(`public/vendor/mediapipe/${file}`, root);
  await mkdir(new URL('./', target), { recursive: true });
  await copyFile(source, target);
  const data = await readFile(target);
  records.push({
    url: `/vendor/mediapipe/${file}`,
    bytes: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
  });
}
const model = await readFile(new URL('public/motion/hand_landmarker-float16-v1.task', root));
const sha256 = createHash('sha256').update(model).digest('hex');
if (sha256 !== 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1')
  throw new Error('Hand Landmarker model integrity mismatch');
records.push({ url: '/motion/hand_landmarker-float16-v1.task', bytes: model.length, sha256 });
const pose = await readFile(new URL('public/motion/pose_landmarker_lite-float16-v1.task', root));
const poseSha256 = createHash('sha256').update(pose).digest('hex');
if (poseSha256 !== '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a')
  throw new Error('Pose Landmarker model integrity mismatch');
records.push({
  url: '/motion/pose_landmarker_lite-float16-v1.task',
  bytes: pose.length,
  sha256: poseSha256,
});
await writeFile(
  new URL('public/motion/assets.json', root),
  JSON.stringify(
    {
      package: '@mediapipe/tasks-vision',
      version: pkg.version,
      modelSource:
        'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
      poseModelSource:
        'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
      license: 'Apache-2.0',
      files: records,
    },
    null,
    2,
  ) + '\n',
);
console.log('Local Hand/Pose Landmarker models and MediaPipe module WASM verified and prepared.');
