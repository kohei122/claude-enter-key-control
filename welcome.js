(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const demo = $('demo'), modes = $('mode-options'), language = $('language-select');
  let settings = null, isMac = false, messages = null, renderedMode = null, renderedPlatform = null;
  let pendingWrites = 0, refreshRevision = 0, langRevision = 0, pinRevision = 0, pinned = false;
  let newlineDone = false, sendDone = false, composing = false, compositionEnded = -Infinity, feedbackKey = '';
  const translate = key => getMessage(key, messages);
  const isEdge = /Edg\//.test(navigator.userAgent);
  document.documentElement.classList.toggle('is-edge', isEdge);
  $('app-version').textContent = 'v' + chrome.runtime.getManifest().version;
  const storeLinks = {
    nncddajefaaobipknchbjmnadldajbdn: 'https://chromewebstore.google.com/detail/claude-enter-key-control/nncddajefaaobipknchbjmnadldajbdn',
    llhioehckiphijgmmdjoaknndcfggnhe: 'https://microsoftedge.microsoft.com/addons/detail/llhioehckiphijgmmdjoaknndcfggnhe'
  };
  function setDone(id, done) {
    const element = $(id);
    element.classList.toggle('done', done);
    element.querySelector('.check').textContent = done ? '✓' : '';
    element.querySelector('.check').setAttribute('aria-hidden', 'false');
    element.querySelector('.check').setAttribute('aria-label', translate(done ? 'welcomeDone' : 'welcomePending'));
  }
  function updateCompletion() {
    setDone('install-step', true); setDone('pin-step', pinned); setDone('practice-step', newlineDone && sendDone);
    $('complete').hidden = !(pinned && newlineDone && sendDone);
    $('pin-complete').hidden = !pinned;
    $('pin-instructions').hidden = pinned;
  }
  function showFeedback(key) {
    feedbackKey = key;
    $('feedback').hidden = !key;
    $('feedback').classList.toggle('off-notice', key === 'welcomeOffPractice');
    $('feedback').textContent = key ? translate(key) : '';
  }
  function renderMode() {
    if (!settings) return;
    const mode = sanitizeModeForPlatform(settings.mode, isMac);
    // Only rebuild radio labels for locale/platform changes, never on each setting event.
    if (renderedPlatform !== isMac || renderedMode === null) {
      modes.replaceChildren();
      for (const option of getModeOptionConfigs(isMac)) {
        const label = document.createElement('label'), radio = document.createElement('input'), span = document.createElement('span');
        radio.type = 'radio'; radio.name = 'mode'; radio.value = option.value;
        span.dir = 'ltr'; span.textContent = translate(option.labelKey);
        label.append(radio, span); modes.append(label);
      }
      renderedPlatform = isMac;
    }
    for (const radio of modes.querySelectorAll('input')) radio.checked = radio.value === mode;
    renderedMode = mode;
    const keyParts = {shift:['Shift','Enter'],ctrl:['Ctrl','Enter'],cmd:['⌘','Enter'],combo:['Shift','Ctrl','Enter'],shiftCmd:['Shift','⌘','Enter']};
    const combos = mode === 'both' ? (isMac ? [keyParts.shift,keyParts.ctrl,keyParts.cmd] : [keyParts.shift,keyParts.ctrl]) : [keyParts[mode]];
    const keys = $('keys'); keys.replaceChildren();
    combos.forEach((parts, i) => {
      if (i) keys.append(' / ');
      parts.forEach((part, j) => {if(j) keys.append('+'); const k = document.createElement('kbd'); k.textContent = part; keys.append(k);});
    });
    demo.disabled = !settings.enabled;
    if (!settings.enabled) showFeedback('welcomeOffPractice');
    else if (feedbackKey === 'welcomeOffPractice') showFeedback('');
  }
  async function refreshSettings() {
    if (pendingWrites) return;
    const revision = ++refreshRevision;
    try {
      const [stored, mac] = await Promise.all([chrome.storage.local.get(DEFAULT_SETTINGS), resolveIsMacPlatform()]);
      if (revision !== refreshRevision) return;
      settings = {enabled:sanitizeEnabled(stored.enabled),mode:sanitizeModeForPlatform(stored.mode,mac)};
      isMac = mac; renderMode();
    } catch { $('settings-error').hidden = false; }
  }
  async function applyLanguage() {
    const revision = ++langRevision, forceLang = getForcedLang();
    const next = await loadForcedMessages(forceLang);
    if (revision !== langRevision) return;
    messages = next;
    const locale = (next ? forceLang : chrome.i18n.getUILanguage()).replaceAll('_','-');
    document.documentElement.lang = locale;
    document.documentElement.dir = /^ar(?:-|$)/i.test(locale) ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-i18n]').forEach(el=>{el.textContent=translate(el.dataset.i18n);});
    document.querySelectorAll('[data-i18n-label]').forEach(el=>el.setAttribute('aria-label',translate(el.dataset.i18nLabel)));
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el=>{el.placeholder=translate(el.dataset.i18nPlaceholder);});
    const base = 'https://www.ori-marusin.com' + (/^ja(?:-|$)/i.test(locale) ? '' : '/en') + '/extensions';
    const help = base + '/claude-enter-key-control';
    for (const el of document.querySelectorAll('[data-link]')) el.href = el.dataset.link === 'rating' ? (storeLinks[chrome.runtime.id] || help) : el.dataset.link === 'help' ? help : base;
    // Unknown/unpacked IDs go to the product information page, never an arbitrary store.
    language.replaceChildren();
    for (const value of ['auto', ...FORCE_LANGS]) {
      const option = document.createElement('option'); option.value = value;
      option.textContent = value === 'auto' ? translate('modeAuto') : value.replace('_','-').toUpperCase();
      language.append(option);
    }
    language.value = forceLang || 'auto'; language.disabled = false; language.setAttribute('aria-label',translate('languageSetting'));
    // Labels change independently from state; keep practice text and completion.
    renderedMode = null; renderMode(); updateCompletion(); showFeedback(feedbackKey);
  }
  async function save(change) {
    $('settings-error').hidden = true;
    // Update the practice target immediately; a stale read must not undo a newer choice.
    ++refreshRevision;
    ++pendingWrites;
    settings = {...settings,...change};
    renderMode();
    try { await chrome.storage.local.set(change); }
    catch { $('settings-error').hidden = false; }
    finally { --pendingWrites; }
    if (!pendingWrites) await refreshSettings();
  }
  modes.addEventListener('change',event=>{const el=event.target;if(el.name==='mode'&&el.checked)save({mode:sanitizeModeForPlatform(el.value,isMac)});});
  language.addEventListener('change',()=>{
    if(language.value==='auto') localStorage.removeItem(FORCE_LANG_STORAGE_KEY);
    else localStorage.setItem(FORCE_LANG_STORAGE_KEY,language.value);
    applyLanguage();
  });
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes.enabled||changes.mode||changes[DEV_FORCE_MAC_PLATFORM_KEY]))refreshSettings();});
  window.addEventListener('storage',event=>{if(event.key===FORCE_LANG_STORAGE_KEY||event.key===null)applyLanguage();});
  async function refreshPin() {
    const revision = ++pinRevision;
    let actual = false;
    try { if (typeof chrome.action?.getUserSettings==='function') actual = (await chrome.action.getUserSettings())?.isOnToolbar===true; } catch {}
    if (revision===pinRevision) {pinned=actual; updateCompletion();}
  }
  const changeEvent = chrome.action?.onUserSettingsChanged;
  if (changeEvent?.addListener) changeEvent.addListener(refreshPin);
  window.addEventListener('focus',refreshPin);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshPin();});
  demo.addEventListener('compositionstart',()=>{composing=true;});
  demo.addEventListener('compositionend',()=>{composing=false;compositionEnded=performance.now();});
  demo.addEventListener('blur',()=>{if(composing){composing=false;compositionEnded=performance.now();}});
  demo.addEventListener('keydown',event=>{
    if(!settings?.enabled || !event.isTrusted || !['Enter','NumpadEnter'].includes(event.code) || composing || event.isComposing || event.keyCode===229 || performance.now()-compositionEnded<80) return;
    if (!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey) {
      event.preventDefault();
      demo.setRangeText('\n',demo.selectionStart,demo.selectionEnd,'end');
      newlineDone=true;showFeedback(sendDone?'welcomePracticeDone':'welcomeNewLineOkay');updateCompletion();return;
    }
    event.preventDefault();
    if (shouldSendByMode(settings.mode,event.shiftKey,event.ctrlKey,event.altKey,event.metaKey,isMac)) {
      if(event.repeat)return;
      if(!demo.value.trim()){showFeedback('welcomeTypeFirst');return;}
      demo.value='';sendDone=true;
      showFeedback(newlineDone?'welcomePracticeDone':'welcomeMatched');updateCompletion();
    } else showFeedback('welcomeWrongKey');
  });
  applyLanguage();refreshSettings();refreshPin();
})();
