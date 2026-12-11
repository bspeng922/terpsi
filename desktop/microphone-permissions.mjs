export function registerMicrophonePermissions({ webContents, rendererUrl, macMediaAccess }) {
  const isTrustedMediaRequest = (contents, permission, details) => (
    contents === webContents && permission === 'media'
    && details.isMainFrame && details.requestingUrl === rendererUrl
  );

  webContents.session.setPermissionCheckHandler((contents, permission, _origin, details) => (
    isTrustedMediaRequest(contents, permission, details) && details.mediaType === 'audio'
    && (!macMediaAccess || macMediaAccess.getMediaAccessStatus('microphone') === 'granted')
  ));

  webContents.session.setPermissionRequestHandler(async (contents, permission, callback, details) => {
    if (!isTrustedMediaRequest(contents, permission, details)
      || details.mediaTypes?.length !== 1 || details.mediaTypes[0] !== 'audio') {
      callback(false);
      return;
    }
    if (!macMediaAccess) {
      callback(true);
      return;
    }

    let granted = false;
    try {
      granted = await macMediaAccess.askForMediaAccess('microphone');
    } catch (error) {
      console.error('Could not request macOS microphone access:', error);
    }
    callback(granted && !webContents.isDestroyed() && webContents.getURL() === rendererUrl);
  });
}
