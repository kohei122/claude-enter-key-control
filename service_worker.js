// No page access or permission requests. Only a genuine first installation opens the guide.
chrome.runtime.onInstalled.addListener(async ({reason}) => {
  if (reason !== 'install') return;
  try {
    const key = 'welcomeOpenedV150';
    const previous = await chrome.storage.local.get([key,'enabled','mode']);
    // Unpacked browser restarts can report "install" even for a same-ID upgrade.
    // Never interrupt an existing setup when the old extension's settings remain.
    if (previous[key] === true || 'enabled' in previous || 'mode' in previous) return;
    await chrome.storage.local.set({[key]:true});
    await chrome.tabs.create({url:chrome.runtime.getURL('welcome.html')});
  } catch (error) { console.warn('Could not open the welcome page', error?.message); }
});
