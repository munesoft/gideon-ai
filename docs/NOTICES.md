# Third-party notices and license inventory

Gideon AI source code and original project assets are licensed under GNU Affero General Public License version 3.0 only; see [`../LICENSE`](../LICENSE). Gideon bundles or builds with the open-source software below. Their independent licenses remain in effect. Full license texts ship inside each package under `node_modules/<name>/LICENSE` and are included in packaged releases.

## Runtime dependencies (shipped in the application)

| Package | Version | License |
|---|---|---|
| [@munesoft/agent](https://www.npmjs.com/package/@munesoft/agent) ([source](https://github.com/munesoft/agent)) | 4.0.0 | MIT |
| @modelcontextprotocol/client | 2.6.0 | Apache-2.0 |
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| react-markdown | 10.1.0 | MIT |
| react-syntax-highlighter | 16.1.2 | MIT |
| rehype-sanitize | 6.0.0 | MIT |
| remark-gfm | 4.0.1 | MIT |
| zod | 4.6.7 | MIT |
| zustand | 5.1.1 | MIT |
| Electron | 45.8.3 | MIT (bundles Chromium — BSD-style — and Node.js — MIT) |

## Development dependencies (not shipped)

ESLint 10 and plugins (MIT), TypeScript 6 (Apache-2.0), typescript-eslint (MIT), Vite 8 / electron-vite 6 / @vitejs/plugin-react (MIT), Vitest 5 (MIT), Playwright (Apache-2.0), electron-builder (MIT), @types/* (MIT), globals (MIT).

## Assets

Application icons, the startup video in `/intro`, and voice audio in `/voices` are original Gideon AI project assets distributed under AGPL-3.0-only with the project.

Regenerate this inventory after dependency changes:

```powershell
node -e "const p=require('./package.json');for(const d of Object.keys({...p.dependencies,...p.devDependencies}))console.log(d+' — '+require('./node_modules/'+d+'/package.json').license)"
```
