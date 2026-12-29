// Builds what npm gets: Node runs no TypeScript from node_modules, and the folders in extensions/ are not there.
import { copyFileSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });
await build({
  entryPoints: ['src/main.ts'],
  outdir: 'dist',
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  packages: 'external',
  tsconfigRaw: {},
  plugins: [
    {
      name: 'files-of-pi',
      setup({ onResolve }) {
        // npm may put Pi in any folder above Loom, so src/main.ts finds these files when Loom starts.
        onResolve({ filter: /node_modules\/@earendil-works\/pi-coding-agent\/dist\// }, ({ path }) => ({
          path: 'pi-file:' + path.split('/pi-coding-agent/dist/')[1],
          external: true,
        }));
      },
    },
  ],
});
copyFileSync('../extensions/loom-mermaid/LICENSE', 'dist/LICENSE-loom-mermaid');
copyFileSync('../LICENSE', 'LICENSE');
