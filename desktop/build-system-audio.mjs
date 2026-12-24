import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const nativeDir = fileURLToPath(new URL('../native/system-audio/', import.meta.url));
const packaging = process.argv.includes('--package');

if (process.platform === 'win32') {
  // Windows locks the executable while a development instance is capturing audio.
  const targetDir = packaging ? 'target/package' : 'target';
  const build = spawnSync('cargo', ['build', '--locked', '--release', '--target', 'x86_64-pc-windows-msvc', '--target-dir', targetDir], {
    cwd: nativeDir,
    stdio: 'inherit',
  });
  if (build.error) console.error('构建 Windows 系统音频采集需要 Rust 和 MSVC。', build.error.message);
  process.exitCode = build.status ?? 1;
} else if (process.platform === 'darwin') {
  const targetRoot = packaging ? 'target/package/macos' : 'target/macos';
  const architectures = packaging ? ['arm64', 'x64'] : [process.arch];
  for (const arch of architectures) {
    const directory = path.join(nativeDir, targetRoot, arch);
    mkdirSync(directory, { recursive: true });
    const macArch = arch === 'arm64' ? 'arm64' : 'x86_64';
    const build = spawnSync('xcrun', [
      'swiftc', '-O', '-target', `${macArch}-apple-macos14.2`,
      '-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist',
      '-Xlinker', 'macos/Info.plist',
      'macos/main.swift', '-o', path.join(directory, 'terpsi-system-audio'),
    ], { cwd: nativeDir, stdio: 'inherit' });
    if (build.status === 0) {
      if (!packaging) continue;
      const updater = spawnSync('xcrun', [
        'swiftc', '-O', '-target', `${macArch}-apple-macos14.2`,
        '../updater/macos.swift', '-o', path.join(directory, 'terpsi-update'),
      ], { cwd: nativeDir, stdio: 'inherit' });
      if (updater.status === 0) continue;
      process.exitCode = updater.status ?? 1;
      break;
    }
    console.error('构建 macOS 系统音频采集需要支持 macOS 14.2 的 Xcode Command Line Tools。', build.error?.message ?? '');
    process.exitCode = build.status ?? 1;
    break;
  }
}
