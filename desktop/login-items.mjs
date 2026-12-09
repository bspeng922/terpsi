export function registerLoginItemSettings({ app, appId, handle, platform = process.platform }) {
  const supported = app.isPackaged && (platform === 'win32' || platform === 'darwin');

  function getStatus() {
    if (!supported) return 'unavailable';
    const settings = app.getLoginItemSettings();
    if (platform === 'win32') {
      // Windows can disable a startup entry in Task Manager while leaving it registered.
      const enabled = settings.launchItems.some((item) =>
        item.scope === 'user' && item.name.toLowerCase() === appId && item.enabled);
      return enabled ? 'enabled' : 'disabled';
    }
    if (settings.status === 'requires-approval') return 'requires-approval';
    return settings.openAtLogin ? 'enabled' : 'disabled';
  }

  handle('desktop:login-item-status', getStatus);
  handle('desktop:set-login-item', (enabled) => {
    if (typeof enabled !== 'boolean') throw new Error('开机自启设置无效。');
    if (!supported) throw new Error('当前运行环境无法设置开机自启。');

    const options = { openAtLogin: enabled };
    if (platform === 'win32') options.name = appId;
    app.setLoginItemSettings(options);
    const status = getStatus();
    if (enabled ? status === 'disabled' : status !== 'disabled') {
      throw new Error('系统未能保存开机自启设置。');
    }
    return status;
  });
}
