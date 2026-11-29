# REA analysis record

## Scope and provenance

REA (Reverse Engineer Anything) was used with its static JavaScript/Electron application analyzer on the **open-source community Windows port**, not on the official HeyClicky Windows release. The analyzed source tree was from `moony-coder/clicky`, commit `0901b4a6d40e1cc8fb8a7a15ebfaaa0d32b534b6`, under `windows/`.

The official release metadata identifies the current installer as `HeyClicky-Setup.exe` in `heyclicky/clicky-releases-windows` release `v1.1.7`. Attempting to retrieve the official `.nupkg` redirected to `release-assets.githubusercontent.com`; this environment cannot connect to that host. Consequently the official installer was **not downloaded, extracted, executed, or inspected**. This report makes no claims about the official app's internal implementation.

## Command used

With the REA CLI `6.10.1` from the official `rea-agents` package (and a compatible Node.js runtime):

```sh
rea analyze-javascript-application /path/to/clicky/windows \
  --artifact-format directory \
  --detail summary \
  --evidence_output /path/to/rea-evidence.json \
  --json
```

REA parsed the available source as inert text; it did not execute the app or its bundle. The complete REA Evidence JSON was generated outside this repository and is intentionally not checked in because it is a large analysis artifact.

## Observations from the community-port source

- REA inventoried 44 relevant artifacts and parsed 36 JavaScript files without syntax failures.
- It reported six `BrowserWindow` candidates, 35 IPC operations (32 literal channel names), and a partial Electron boundary graph.
- Three exposed context-bridge API members were observed.
- The graph is explicitly partial: dynamic IPC names, runtime behavior, reachability and some semantic relationships remain unresolved. Static findings do not establish runtime execution or behavior of the official product.
- The upstream community port's own test suite passed locally: 47 unit tests, 0 failures. Tests do not validate the official app or a real Windows installation.

REA Evidence ID: `ev_e5ec6ee8530f1082cb1247cabd636475e53e14ef048ead1293ed9c247a950239`

## Reproduce

Install REA following its [official setup instructions](https://github.com/morluto/rea), make a local checkout of the upstream port, then run the command above with the actual source path. To analyze an official release, first obtain it from HeyClicky's official download channel on a machine/network that can access the GitHub release-assets CDN; do not treat the result as original source code or redistribute extracted proprietary material.
