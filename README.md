# Clicky for Windows — community source

This repository now contains the Windows community port of Clicky, an AI desktop companion inspired by the open-source Clicky project. It is **not the official HeyClicky Windows application**, and is not affiliated with or endorsed by HeyClicky or Humansongs, Inc. The official HeyClicky Windows app is distributed separately at [heyclicky.com/for-windows](https://www.heyclicky.com/for-windows).

The official HeyClicky Windows app's complete source code is not published in the public source repository. A compiled installer cannot be turned back into its exact original source: reverse-engineering can expose bundled scripts and behavior, but cannot restore original project structure, comments, names or build inputs. The available implementation here is the clearly identified MIT-licensed community Windows port, not a recovered copy of the proprietary official app.

## Included

- `windows/src/main/` — Electron main process, app state, agent, capture, input, settings and Windows integration.
- `windows/src/renderer/` — UI, overlay, notch and model viewer.
- `windows/src/preload/` — renderer bridge.
- `windows/test/` — unit and headless end-to-end tests.
- `windows/package.json` and `windows/package-lock.json` — build and dependency manifests.

The port uses a user-supplied Groq API key. Review the upstream port's privacy and safety notes before using computer-control features.

## Run on Windows 10/11 (x64)

Install Node.js, then:

```powershell
cd windows
npm ci
npm start
```

To run tests:

```powershell
npm test
npm run test:e2e
```

To build the NSIS installer on Windows:

```powershell
npm run dist
```

See [`windows/README.md`](windows/README.md) for feature, key setup, privacy, permissions, build and platform-specific verification details.

## Provenance

The source under `windows/` is copied from [`moony-coder/clicky`](https://github.com/moony-coder/clicky/tree/0901b4a6d40e1cc8fb8a7a15ebfaaa0d32b534b6/windows), commit `0901b4a6d40e1cc8fb8a7a15ebfaaa0d32b534b6` (2026-11-01). It is distributed under the MIT license; see [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## Reverse-engineering status

REA was installed and used to statically analyze the available Windows community-port source. The reproducible command and its scope/limitations are recorded in [`REA_ANALYSIS.md`](REA_ANALYSIS.md). The official Windows release asset is hosted on GitHub's release-asset CDN, which this execution environment cannot reach, so the official installer itself was **not downloaded or analyzed**. No official application binaries or extracted proprietary assets are included here.
