# WebGPU engine

C++20 engine targeting WebGPU in the browser and Win32 on desktop.

## Browser development

Install and activate [Emscripten](https://emscripten.org/docs/getting_started/downloads.html).
The browser build is tested with Emscripten **4.0.23** and its pinned
Emdawnwebgpu port.

```sh
emsdk install 4.0.23
emsdk activate 4.0.23
source /path/to/emsdk/emsdk_env.sh
bash scripts/build-web.sh
python3 -m http.server 8765 --directory out/web
```

Serve `out/web` in a WebGPU-capable browser using localhost or HTTPS. The build
includes GLFW3, Asyncify, preloaded model/texture assets, and separate files for
browser audio, cursors, and the favicon. `WEB_BUILD_DIR` overrides `out/web`;
`EMCC_CORES` overrides the default four compiler workers. Build outputs are ignored
by Git; the root `index.*` files are an older prebuilt version.

## Browser regression checks

Node.js 20 or newer is required for the test tools. After building:

```sh
npm ci
npm run test:web
```

Tests automatically use `/usr/bin/chromium` when available. Set `CHROMIUM_PATH` to
select another Chromium executable; otherwise Playwright's installed browser is
used. If neither browser is installed, run `npx playwright install chromium`.
The tests start their own temporary local HTTP server and cover unavailable
WebGPU, missing/rejected adapters, device request failures, asset URLs, audio
decoding, and HTTP errors. Startup failure must terminate initialization without
starting the world or entering the frame loop.

These checks validate startup and resource loading. Rendered output needs a
working WebGPU graphics runtime and is not asserted by this suite.

## Native build

`pker.sln` is the existing Visual Studio project. Its native renderer uses Win32,
GLFW, and wgpu-native; the checked-in project references local Windows library
paths that must be configured for your machine.
