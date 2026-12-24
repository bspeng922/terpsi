/**
 * DesktopI18n — OS locale detection and localized Electron tray/menu strings
 * for Simplified Chinese (zh-CN), English (en), and Japanese (ja).
 *
 * CALLING SPEC:
 *   APP_LOCALES: readonly ['zh-CN', 'en', 'ja']
 *   detectSystemLocale(raw?: string) -> 'zh-CN' | 'en' | 'ja'
 *   normalizeLocale(value: unknown, fallback?: 'zh-CN' | 'en' | 'ja') -> 'zh-CN' | 'en' | 'ja'
 *   desktopMenuLabels(locale, { companionName, awake }) -> { tooltip, exitConcert, handbook, chat, sleep, alwaysOnTop, quit }
 *   Side effects: None (pure deterministic lookup).
 */

export const APP_LOCALES = ['zh-CN', 'en', 'ja'];

export function detectSystemLocale(raw) {
  const tag = String(raw || '').trim().toLowerCase();
  if (tag.startsWith('ja')) return 'ja';
  if (tag.startsWith('zh')) return 'zh-CN';
  return 'en';
}

export function normalizeLocale(value, fallback = 'en') {
  if (value === 'en' || value === 'ja' || value === 'zh-CN') return value;
  return fallback;
}

export function desktopMenuLabels(locale, { companionName = 'Terpsi', awake = true }) {
  const safeName = String(companionName || 'Terpsi').replaceAll('&', '&&');
  const loc = normalizeLocale(locale);
  if (loc === 'zh-CN') {
    return {
      tooltip: `${companionName} · 桌面搭子`,
      exitConcert: '退出全屏舞台',
      handbook: '伙伴手册',
      chat: `和 ${safeName} 对话`,
      sleep: awake ? '让我休息' : '叫醒我',
      alwaysOnTop: '始终置顶（在最前面）',
      checkUpdate: '检查更新', reviewUpdate: '查看更新', later: '稍后', installUpdate: '立即更新并重启',
      updateBadge: '发现新版本',
      updateReady: version => `Terpsi ${version} 已准备就绪`,
      updateDetail: version => `更新包已下载完成。立即更新将自动关闭并重启 Terpsi（当前 ${version}）。`,
      updateVerified: '已通过完整性校验，设置与本地数据均会保留',
      updateNotes: '更新内容',
      mcpConfirmBadge: '安全确认',
      mcpConfirmTitle: '允许启动本地 MCP 程序？',
      mcpConfirmDetail: 'Terpsi 请求启动以下本地外部程序作为 MCP 服务：',
      mcpConfirmCaution: '仅在你明确信任该命令来源时允许执行',
      mcpConfirmAllow: '允许并记住',
      mcpConfirmCancel: '取消',
      close: '关闭',
      quit: '退出 Terpsi',
    };
  }
  if (loc === 'ja') {
    return {
      tooltip: `${companionName} · デスクトップ相棒`,
      exitConcert: 'フルスクリーン演出を終了',
      handbook: 'パートナー手帳',
      chat: `${safeName} と話す`,
      sleep: awake ? 'おやすみ' : '起こす',
      alwaysOnTop: '常に最前面に表示',
      checkUpdate: 'アップデートを確認', reviewUpdate: 'アップデートを表示', later: '後で', installUpdate: '今すぐ更新して再起動',
      updateBadge: '新しいバージョン',
      updateReady: version => `Terpsi ${version} の準備ができました`,
      updateDetail: version => `更新パッケージのダウンロードが完了しました。再起動して適用します（現在 ${version}）。`,
      updateVerified: '検証済み・設定とローカルデータはそのまま保持されます',
      updateNotes: 'リリースノート',
      mcpConfirmBadge: 'セキュリティ確認',
      mcpConfirmTitle: 'ローカル MCP の起動を許可しますか？',
      mcpConfirmDetail: 'Terpsi は次のローカル外部プログラムを MCP サービスとして起動しようとしています：',
      mcpConfirmCaution: '信頼できるコマンド元の場合のみ許可してください',
      mcpConfirmAllow: '許可して記憶',
      mcpConfirmCancel: 'キャンセル',
      close: '閉じる',
      quit: 'Terpsi を終了',
    };
  }
  return {
    tooltip: `${companionName} · Desktop Companion`,
    exitConcert: 'Exit Fullscreen Stage',
    handbook: 'Partner Handbook',
    chat: `Chat with ${safeName}`,
    sleep: awake ? 'Rest' : 'Wake Up',
    alwaysOnTop: 'Always on Top',
    checkUpdate: 'Check for Updates', reviewUpdate: 'Review Update', later: 'Later', installUpdate: 'Update and Restart',
    updateBadge: 'NEW UPDATE',
    updateReady: version => `Terpsi ${version} is ready to install`,
    updateDetail: version => `Your download is complete. Terpsi will close and restart automatically (currently on ${version}).`,
    updateVerified: 'Verified package · settings and local data stay safe',
    updateNotes: 'Release notes',
    mcpConfirmBadge: 'SECURITY CHECK',
    mcpConfirmTitle: 'Allow local MCP command?',
    mcpConfirmDetail: 'Terpsi wants to launch the following local program as an MCP server:',
    mcpConfirmCaution: 'Only allow commands from sources you trust',
    mcpConfirmAllow: 'Allow & Remember',
    mcpConfirmCancel: 'Cancel',
    close: 'Close',
    quit: 'Quit Terpsi',
  };
}
