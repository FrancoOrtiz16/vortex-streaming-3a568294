import type { Plugin } from 'vite';

export function versionPlugin(): Plugin {
  const builtAt = new Date();
  const version = String(builtAt.getTime());

  return {
    name: 'version-plugin',
    apply: 'build',
    config: () => ({ define: { __APP_VERSION__: JSON.stringify(version) } }),
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { name: 'app-version', content: version }, injectTo: 'head' },
    ],
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ version, buildTime: builtAt.toISOString() }),
      });
    },
  };
}
