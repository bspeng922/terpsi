import path from 'node:path';
import semver from 'semver';
import { readJson, saveJson } from './storage-io.mjs';
import { updatePackage, verifyPackage } from './update-package.mjs';

const HOUR = 60 * 60 * 1000;
const INTERVAL = 6 * HOUR;
const SNOOZE = 24 * HOUR;

export function createUpdater({ platform, version, userDir, createClient, publish, canPrompt, prompt, install, publicKey }) {
  const stateFile = path.join(userDir, 'updates.json');
  let record = readJson(stateFile, {});
  const failed = record.attempt && semver.valid(record.attempt) && semver.gt(record.attempt, version);
  let status = failed ? { phase: 'error', reason: 'install' } : { phase: 'idle' };
  let target, timer, cancellation;
  let nextCheck = Date.now() + 30_000;
  let retryDelay = 5 * 60_000;
  let started = false, stopped = false, checking = false, showing = false;

  function setStatus(phase, fields) {
    if (stopped) return;
    status = { phase, ...fields };
    publish(status);
  }

  function remember(value) {
    record = value;
    saveJson(stateFile, value);
  }

  function schedule() {
    clearTimeout(timer);
    if (!started || stopped || checking || showing || status.phase === 'installing') return;
    const due = target && record.deferred === target.version ? record.until : undefined;
    const wake = due > Date.now() ? Math.min(due, nextCheck) : nextCheck;
    timer = setTimeout(resume, Math.max(0, wake - Date.now())).unref();
  }

  function deferReminder(version) {
    remember({ deferred: version, until: Date.now() + SNOOZE });
  }

  function report(error, fallback) {
    if (stopped) return;
    console.warn('Terpsi updater', error.code ?? error.message);
    const reason = error.code === 'ERR_UPDATE_SAVE' ? 'save' : error.code === 'ENOSPC' ? 'disk'
      : ['ERR_INVALID_UPDATE', 'ERR_CHECKSUM_MISMATCH', 'ERR_UPDATER_INVALID_SIGNATURE'].includes(error.code) ? 'invalid'
      : ['EROFS', 'EACCES', 'EPERM'].includes(error.code) ? 'permissions' : fallback;
    setStatus('error', { reason });
    nextCheck = Date.now() + retryDelay;
    retryDelay = Math.min(INTERVAL, retryDelay * 2);
  }

  async function review(manual = false) {
    if (stopped || showing || checking || !target || status.phase !== 'ready') return;
    if (!manual && (!canPrompt() || (record.deferred === target.version && record.until > Date.now()))) return;
    showing = true;
    clearTimeout(timer);
    const selected = target;
    try {
      const accepted = await prompt(selected.version);
      if (stopped || selected !== target) return;
      if (!accepted) {
        deferReminder(selected.version);
        return;
      }
      setStatus('installing', { version: selected.version });
      // The file may have changed since the download, especially after “Later”.
      await verifyPackage(selected.file, selected);
      if (stopped) return;
      remember({ attempt: selected.version });
      await install(selected, () => !stopped);
    } catch (error) {
      target = undefined;
      try { deferReminder(selected.version); }
      catch (writeError) { console.warn('Cannot save reminder', writeError.code); }
      report(error, 'install');
    } finally {
      showing = false;
      schedule();
    }
  }

  async function check() {
    if (stopped || showing || checking || status.phase === 'installing') return;
    checking = true;
    clearTimeout(timer);
    setStatus('checking');
    try {
      const client = createClient();
      // Start downloading automatically only after validating the release metadata.
      client.autoDownload = false;
      client.autoInstallOnAppQuit = false;
      client.allowPrerelease = false;
      client.allowDowngrade = false;
      client.disableWebInstaller = true;
      const result = await client.checkForUpdates();
      if (stopped) return;
      const info = result?.updateInfo;
      if (!info) throw new Error('No release metadata');
      if (!result.isUpdateAvailable || !semver.gt(info.version, version) || semver.prerelease(info.version)) {
        target = undefined;
        setStatus('current');
      } else {
        const update = updatePackage(info, platform, publicKey);
        target = undefined;
        cancellation = result.cancellationToken;
        setStatus('downloading', { version: update.version, percent: 0 });
        const progress = ({ percent }) => {
          const value = Math.min(100, Math.max(0, Math.floor(percent)));
          if (Number.isFinite(value) && value !== status.percent) setStatus('downloading', { version: update.version, percent: value });
        };
        client.on('download-progress', progress);
        let file;
        try { [file] = await client.downloadUpdate(cancellation); }
        finally { client.off('download-progress', progress); }
        if (stopped) return;
        setStatus('verifying', { version: update.version });
        await verifyPackage(file, update);
        if (stopped) return;
        target = { ...update, file, client };
        setStatus('ready', { version: update.version });
      }
      nextCheck = Date.now() + INTERVAL;
      retryDelay = 5 * 60_000;
    } catch (error) {
      // An offline check must not discard an already verified installer.
      if (target) {
        setStatus('ready', { version: target.version });
        nextCheck = Date.now() + INTERVAL;
      } else report(error, 'check');
    } finally {
      checking = false;
      cancellation = undefined;
      schedule();
    }
    await review();
  }

  function resume() {
    if (stopped || !started) return;
    if (Date.now() >= nextCheck) void check();
    else { schedule(); void review(); }
  }

  return {
    start() {
      if (!started) {
        started = true;
        if (record.attempt) {
          const previous = record.attempt;
          try { if (failed) deferReminder(previous); else remember({}); }
          catch (error) { console.warn('Cannot clear update attempt', error.code); }
        }
      }
      resume();
    },
    check, review, resume,
    getStatus: () => status,
    dispose() {
      stopped = true;
      clearTimeout(timer);
      cancellation?.cancel();
    },
  };
}
