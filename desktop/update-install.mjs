import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

export function createUpdateClient(platform = process.platform, appAdapter) {
  const { AppUpdater, NsisUpdater } = require('electron-updater');
  if (platform === 'win32') return new NsisUpdater(null, appAdapter);

  // Ad-hoc builds cannot establish a common signing identity for Squirrel.Mac.
  // Use the updater's GitHub provider, download cache and checksums without
  // registering an install-on-exit handler or starting a Squirrel feed server.
  class MacZipUpdater extends AppUpdater {
    doDownloadUpdate(options) {
      const { provider, info } = options.updateInfoAndProvider;
      const fileInfo = provider.resolveFiles(info).find(file => file.info.url.endsWith('.zip'));
      return this.executeDownload({
        fileInfo, fileExtension: 'zip', downloadUpdateOptions: options,
        task: (file, download) => this.httpExecutor.download(fileInfo.url, file, download),
        done: async event => this.dispatchUpdateDownloaded(event),
      });
    }
  }
  return new MacZipUpdater(null, appAdapter);
}

// Keep stdin open until the renderer has saved its state. EOF without an explicit
// commit (including a crash or an ordinary quit) cancels the prepared swap.
export function prepareMacUpdate({ file, version }, launch = spawn) {
  return new Promise((resolve, reject) => {
    const child = launch(path.join(process.resourcesPath, 'terpsi-update'), [file, version], {
      stdio: ['pipe', 'pipe', 'ignore'], detached: true,
    });
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error('Timed out staging update'));
    }, 120_000);
    function fail(error) {
      clearTimeout(timeout);
      reject(error);
    }
    child.once('error', fail);
    child.stdin.on('error', fail);
    child.once('exit', code => fail(Object.assign(new Error('Update staging failed'), {
      code: code === 77 ? 'EACCES' : 'ERR_UPDATE_STAGE',
    })));
    child.stdout.once('data', data => {
      clearTimeout(timeout);
      if (data[0] !== 1) {
        child.stdin.end();
        return reject(new Error('Invalid staging response'));
      }
      resolve({
        cancel: () => child.stdin.end(),
        commit: () => new Promise((done, failed) => {
          if (child.exitCode !== null || !child.stdin.writable) return failed(new Error('Update helper exited'));
          child.stdin.once('error', failed);
          child.stdin.end('install\n', () => {
            child.stdout.destroy();
            child.unref();
            done();
          });
        }),
      });
    });
  });
}
