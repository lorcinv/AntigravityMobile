(function () {
  'use strict';

  if (window.__AGM_INSTALLED__) {
    if (typeof window.__agmRefreshLayout === 'function') {
      window.__agmRefreshLayout();
    }
    return;
  }
  var QUOTA_BAR_H = 30;
  var TOP_BAR_H = 0;
  var HEADER_TOTAL_H = 0;
  var SIDEBAR_SELECTOR = '[role="navigation"][aria-label="Sidebar"]';
  var OVERLAY_SELECTOR = '[role="dialog"], [role="menu"], [role="listbox"], iframe[name="account"]';
  var PROTECTED_CONTENT = 'code, pre, [contenteditable], [data-lexical-editor], .monaco-editor, .cm-editor, .prose, .markdown-body, [data-testid="session-chat-messages"], [data-turn-content], [data-testid="artifact-editor-header"], .boqOnegoogleliteOgbOneGoogleBar';
  var ACCOUNT_BAR_SELECTOR = '.boqOnegoogleliteOgbOneGoogleBar';
  var MODEL_TRIGGER = '[data-testid="model-selector-trigger"]';
  var MODEL_PANEL = '[data-testid="model-selector-panel"]';
  var MODEL_EFFORT_LABEL = '[data-testid="model-selector-effort-group"], [data-testid="model-selector-orchestrator"], [data-testid="orchestrator-picker-row"]';
  var MODEL_MENU = '.agm-model-menu, .agm-model-submenu';
  var COMPOSER_EDITABLE = '[data-testid="agent-input-box"] :is([data-lexical-editor], [contenteditable="true"], textarea)';
  var STORAGE_QUOTA_KEY = 'agm_quota_snapshot_v2';
  var STORAGE_THEME_KEY = 'agm_theme_pref_v1';
  var THEME_MODE_INHERIT = 1;
  var THEME_MODE_LIGHT = 2;
  var THEME_MODE_DARK = 3;

  var state = {
    mode: 'none', // 'none' | 'desktop-sidebar' | 'mobile-fallback'
    drawerOpen: false,
    moreMenuOpen: false,
    auxPaneOpen: false,
    dragging: false,
    dragStartX: 0,
    dragStartY: 0,
    dragStartTime: 0,
    dragCurrentX: 0,
    dragDirectionLocked: false,
    settings: null,
    quotaData: null,
    quotaLoading: false,
    lastQuotaFetchMs: 0,
    lastQuotaRenderSig: '',
    quotaToastTimer: null,
    quotaDismissBlockUntil: 0,
    modelOutsideDismissUntil: 0,
    reduxUnsub: null,
    themeProviderUnsub: null,
    cachedCloudService: null,
    cachedStore: null,
    cachedThemeProvider: null,
    appliedSavedTheme: false,
    pendingThemeMode: null,
    lastNativeThemeKey: '',
    triedAutoExpandSidebar: false,
    sidebar: null
  };

  var els = {};
  var translatedNodes = new WeakMap();
  var guardedEditors = new Set();
  var modelFocusTimer = null;

  /* =========================================================================
   * 1. SVG Helper (Trusted-Types Safe — zero innerHTML)
   * ========================================================================= */
  var SVG_NS = 'http://www.w3.org/2000/svg';
  function makeSvg(size, paths) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (var i = 0; i < paths.length; i++) {
      var p = paths[i];
      var node = document.createElementNS(SVG_NS, p.tag || 'path');
      var keys = Object.keys(p);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        if (key !== 'tag') node.setAttribute(key, p[key]);
      }
      svg.appendChild(node);
    }
    return svg;
  }

  /* =========================================================================
   * 2. Stylesheet (Trusted-Types Safe via textContent)
   *
   * Keep the fixed header below the drawer and the drawer below app dialogs.
   * ========================================================================= */
  var CSS_TEXT = [
    ':root {',
    '  --agm-quota-h: ' + QUOTA_BAR_H + 'px;',
    '  --agm-topbar-h: ' + TOP_BAR_H + 'px;',
    '  --agm-header-h: ' + HEADER_TOTAL_H + 'px;',
    '  --agm-viewport-h: 100dvh;',
    '  --agm-drawer-x: -100%;',
    '  --agm-side-gap: clamp(8px, 2.8vw, 16px);',
    '  --agm-scrim-o: 0;',
    '  --agm-drawer-w: min(82vw, 316px);',
    '  --agm-drawer-control-size: 36px;',
    '  --agm-drawer-control-inset: 12px;',
    '  --agm-drawer-control-bottom: 6px;',
    '  --agm-bg: #0e0e0f;',
    '  --agm-surface: #17181b;',
    '  --agm-surface-2: #24262b;',
    '  --agm-fg: #e8eaed;',
    '  --agm-muted: #9aa0a6;',
    '  --agm-border: rgba(255,255,255,0.09);',
    '  --agm-track: rgba(255,255,255,0.14);',
    '  --agm-accent: #8ab4f8;',
    '  --agm-other-accent: #c084fc;',
    '  --agm-pill-bg: rgba(32, 34, 38, 0.88);',
    '  --agm-pill-border: rgba(255, 255, 255, 0.10);',
    '  --agm-pill-shadow: 0 2px 12px rgba(0, 0, 0, 0.34);',
    '  --agm-popover-shadow: 0 10px 28px rgba(0, 0, 0, 0.44);',
    '  --agm-fade-top: rgba(14, 14, 15, 0.72);',
    '}',
    'html[data-agm-theme="light"] {',
    '  --agm-bg: #ffffff;',
    '  --agm-surface: #f7f8fa;',
    '  --agm-surface-2: #eaedf2;',
    '  --agm-fg: #1f1f1f;',
    '  --agm-muted: #5f6368;',
    '  --agm-border: rgba(0,0,0,0.09);',
    '  --agm-track: rgba(0,0,0,0.12);',
    '  --agm-accent: #1a73e8;',
    '  --agm-other-accent: #9333ea;',
    '  --agm-pill-bg: rgba(244, 246, 250, 0.92);',
    '  --agm-pill-border: rgba(0, 0, 0, 0.09);',
    '  --agm-pill-shadow: 0 2px 10px rgba(0, 0, 0, 0.10);',
    '  --agm-popover-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);',
    '  --agm-fade-top: rgba(255, 255, 255, 0.78);',
    '}',
    'html.agm-active { color-scheme: dark; }',
    'html.agm-active[data-agm-theme="light"] { color-scheme: light; }',

    /* Android already places the WebView inside the safe area. Lock horizontal width strictly to 100vw. */
    'html.agm-active, html.agm-active body, html.agm-active ga-root {',
    '  width: 100% !important;',
    '  max-width: 100vw !important;',
    '  height: var(--agm-viewport-h) !important;',
    '  min-height: 0 !important;',
    '  margin: 0 !important;',
    '  padding: 0 !important;',
    '  overflow: hidden !important;',
    '  overflow-x: clip !important;',
    '  box-sizing: border-box !important;',
    '}',
    'html.agm-active { -webkit-text-size-adjust: 100%; }',
    'html.agm-active ga-root {',
    '  position: static !important;',
    '  display: flex !important;',
    '  flex-direction: column !important;',
    '}',
    'html.agm-active ga-root > .app-brand { display: none !important; }',
    'html.agm-active main#main-content {',
    '  position: relative !important;',
    '  flex: 1 1 0px !important;',
    '  min-height: 0 !important;',
    '  overflow: hidden !important;',
    '}',
    'html.agm-active ga-remote-agents {',
    '  position: absolute !important;',
    '  inset: 0 !important;',
    '  width: auto !important; height: auto !important;',
    '}',
    'html.agm-active ga-remote-agents > div,',
    'html.agm-active ga-remote-agents .theme-standalone,',
    'html.agm-active .agy-shell {',
    '  height: 100% !important;',
    '  max-height: 100% !important;',
    '  width: 100% !important;',
    '  max-width: 100vw !important;',
    '  min-height: 0 !important;',
    '  min-width: 0 !important;',
    '  padding: 0 !important;',
    '  box-sizing: border-box !important;',
    '}',
    'html.agm-mobile-fallback [data-testid="mobile-layout"] {',
    '  width: 100% !important;',
    '  height: 100% !important;',
    '  min-height: 0 !important;',
    '  max-width: none !important;',
    '}',

    /* Quota Bar: Rounded card directly above the composer card (below compact project picker when shown) */
    '#agm-quota-bar {',
    '  position: relative;',
    '  z-index: 25;',
    '  width: 100%;',
    '  height: var(--agm-quota-h);',
    '  margin: 0 0 6px 0;',
    '  box-sizing: border-box;',
    '  flex: 0 0 auto;',
    '  display: none;',
    '  align-items: center;',
    '  justify-content: space-between;',
    '  gap: 6px;',
    '  padding: 0 12px;',
    '  border-radius: 16px;',
    '  background: var(--card, var(--agm-surface));',
    '  border: 1px solid var(--card-border, var(--agm-border));',
    '  color: var(--foreground, var(--agm-fg));',
    '  font-family: -apple-system, BlinkMacSystemFont, "Google Sans Text", "Roboto", sans-serif;',
    '  font-size: 11px;',
    '  line-height: 1.2;',
    '  user-select: none;',
    '  -webkit-tap-highlight-color: transparent;',
    '  cursor: pointer;',
    '  touch-action: manipulation;',
    '  pointer-events: auto;',
    '  overflow: hidden;',
    '  white-space: nowrap;',
    '}',
    'html.agm-active #agm-quota-bar.agm-mounted { display: flex; }',
    '#agm-quota-bar:active { opacity: 0.85; }',
    '#agm-quota-bar.agm-loading .agm-q-fill { opacity: 0.55; }',
    /* Flatten outer composer wrapper so Project Picker sits cleanly ABOVE Quota Bar without creating a gap */
    'html.agm-active [data-testid="agent-input-box"] .surface-composer {',
    '  background: transparent !important;',
    '  padding: 0 !important;',
    '  border: 0 !important;',
    '  border-radius: 0 !important;',
    '  box-shadow: none !important;',
    '}',
    'html.agm-active [data-testid="agent-input-box"] .surface-composer-card {',
    '  border: 1px solid var(--card-border, var(--agm-border)) !important;',
    '  border-radius: 20px !important;',
    '}',
    'html.agm-active [data-testid="agent-input-box"] .surface-composer > div:has([data-testid="input-box-bottom-toolbar"] button) {',
    '  margin-bottom: 4px !important;',
    '}',
    'html.agm-active [data-testid="agent-input-box"] .surface-composer [data-testid="input-box-bottom-toolbar"] {',
    '  padding: 0 4px !important;',
    '  min-height: 22px !important;',
    '  gap: 4px !important;',
    '}',
    'html.agm-active [data-testid="agent-input-box"] .surface-composer [data-testid="input-box-bottom-toolbar"] button {',
    '  min-height: 22px !important;',
    '  height: 22px !important;',
    '  padding: 0 8px !important;',
    '  font-size: 11.5px !important;',
    '  line-height: 1.2 !important;',
    '  border-radius: 999px !important;',
    '}',
    'html.agm-active [data-testid="agent-input-box"] .surface-composer [data-testid="input-box-bottom-toolbar"] button svg {',
    '  width: 13px !important;',
    '  height: 13px !important;',
    '}',
    '.agm-q-group { display: flex; align-items: center; gap: 5px; min-width: 0; flex: 1 1 0; }',
    '.agm-q-group.agm-q-compact { flex: 0 1 auto; }',
    '.agm-q-gname { font-weight: 600; font-size: 11px; letter-spacing: -0.01em; flex-shrink: 0; }',
    '.agm-q-gname-gemini { color: var(--agm-accent); }',
    '.agm-q-gname-other { color: var(--agm-other-accent); }',
    '.agm-q-item { display: flex; align-items: center; gap: 3px; min-width: 0; flex: 1 1 0; }',
    '.agm-q-w { font-size: 11px; color: var(--agm-muted); flex-shrink: 0; }',
    '.agm-q-track {',
    '  flex: 1 1 14px;',
    '  min-width: 10px;',
    '  max-width: 42px;',
    '  height: 4px;',
    '  border-radius: 999px;',
    '  background: var(--agm-track);',
    '  overflow: hidden;',
    '}',
    '.agm-q-fill { display: block; height: 100%; border-radius: 999px; transition: width 260ms ease, background-color 260ms ease; }',
    '.agm-q-pct { font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums; flex-shrink: 0; }',
    '.agm-q-div { width: 1px; height: 12px; background: var(--agm-border); flex-shrink: 0; }',
    '.agm-q-empty { font-size: 11px; color: var(--agm-muted); }',
    '@media (max-width: 380px) {',
    '  #agm-quota-bar { padding-inline: 9px; gap: 4px; }',
    '  .agm-q-group { gap: 3px; }',
    '  .agm-q-item { gap: 2px; }',
    '  .agm-q-track { min-width: 7px; }',
    '}',
    '@media (max-width: 330px) {',
    '  #agm-quota-bar { padding-inline: 7px; }',
    '  .agm-q-gname, .agm-q-w, .agm-q-pct { font-size: 10px; }',
    '  .agm-q-track { min-width: 5px; }',
    '}',

    /* Quota detail popover card on tap (pops UPWARD right above the quota bar!) */
    '#agm-quota-toast {',
    '  position: fixed !important;',
    '  top: auto;',
    '  bottom: var(--agm-quota-toast-bottom, 138px);',
    '  left: 12px; right: 12px;',
    '  z-index: 55;',
    '  padding: 11px 13px;',
    '  border-radius: 16px;',
    '  background: var(--card, var(--agm-surface));',
    '  border: 1px solid var(--card-border, var(--agm-border));',
    '  box-shadow: var(--agm-popover-shadow);',
    '  color: var(--foreground, var(--agm-fg));',
    '  font-family: -apple-system, BlinkMacSystemFont, "Google Sans Text", "Roboto", sans-serif;',
    '  font-size: 12px;',
    '  line-height: 1.45;',
    '  opacity: 0;',
    '  transform: translateY(6px);',
    '  pointer-events: none;',
    '  touch-action: manipulation;',
    '  transition: opacity 180ms ease, transform 180ms ease;',
    '}',
    '#agm-quota-toast.agm-show { opacity: 1; transform: translateY(0); pointer-events: auto; }',
    '.agm-qt-hdr { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px solid var(--agm-border); }',
    '.agm-qt-title { font-size: 12px; font-weight: 600; color: var(--foreground, var(--agm-fg)); }',
    '.agm-qt-status { font-size: 10.5px; color: var(--agm-muted); }',
    '.agm-qt-sec { margin-top: 7px; }',
    '.agm-qt-sec:first-of-type { margin-top: 0; }',
    '.agm-qt-sec-name { font-size: 11.5px; font-weight: 600; margin-bottom: 4px; }',
    '.agm-qt-row { display: flex; align-items: center; gap: 7px; padding: 3px 0; }',
    '.agm-qt-win { width: 42px; flex-shrink: 0; font-size: 11px; color: var(--agm-muted); }',
    '.agm-qt-bar { flex: 1 1 50px; min-width: 36px; height: 5px; border-radius: 999px; background: var(--agm-track); overflow: hidden; }',
    '.agm-qt-pct { width: 34px; text-align: right; flex-shrink: 0; font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums; }',
    '.agm-qt-reset { flex-shrink: 0; min-width: 96px; text-align: right; font-size: 11px; color: var(--agm-muted); font-variant-numeric: tabular-nums; }',

    /* Minimal ChatGPT-style floating capsule top controls (no title text, full vertical space!) */
    '#agm-topbar {',
    '  position: fixed !important;',
    '  top: 0; left: 0; right: 0;',
    '  height: 58px;',
    '  z-index: 36;',
    '  display: none;',
    '  align-items: center;',
    '  justify-content: space-between;',
    '  box-sizing: border-box;',
    '  padding: 8px 12px 6px;',
    '  background: linear-gradient(to bottom, var(--agm-fade-top) 0%, transparent 100%);',
    '  color: var(--foreground, var(--agm-fg));',
    '  font-family: -apple-system, BlinkMacSystemFont, "Google Sans Text", "Roboto", sans-serif;',
    '  user-select: none;',
    '  pointer-events: none;',
    '}',
    'html.agm-desktop-sidebar:not(.agm-aux-open) #agm-topbar { display: flex; }',
    '.agm-pill-btn {',
    '  pointer-events: auto;',
    '  width: 40px; height: 40px;',
    '  border-radius: 999px;',
    '  border: 1px solid var(--agm-pill-border);',
    '  background: var(--agm-pill-bg);',
    '  backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);',
    '  box-shadow: var(--agm-pill-shadow);',
    '  color: inherit;',
    '  display: inline-flex; align-items: center; justify-content: center;',
    '  cursor: pointer; padding: 0; -webkit-tap-highlight-color: transparent;',
    '}',
    '.agm-pill-btn:active { opacity: 0.72; transform: scale(0.96); }',
    '.agm-pill-group {',
    '  pointer-events: auto;',
    '  display: inline-flex; align-items: center; gap: 2px;',
    '  height: 40px; padding: 0 4px;',
    '  border-radius: 999px;',
    '  border: 1px solid var(--agm-pill-border);',
    '  background: var(--agm-pill-bg);',
    '  backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);',
    '  box-shadow: var(--agm-pill-shadow);',
    '}',
    '.agm-pill-group > button {',
    '  width: 36px; height: 34px;',
    '  border: none; border-radius: 999px; background: transparent; color: inherit;',
    '  display: inline-flex; align-items: center; justify-content: center;',
    '  cursor: pointer; padding: 0; -webkit-tap-highlight-color: transparent;',
    '}',
    '.agm-pill-group > button:active { background: var(--agm-surface-2); }',
    '#agm-more-menu {',
    '  position: fixed !important;',
    '  top: 54px; right: 12px;',
    '  z-index: 48;',
    '  min-width: 176px; max-width: calc(100vw - 24px);',
    '  padding: 5px; box-sizing: border-box;',
    '  border-radius: 14px;',
    '  background: var(--card, var(--agm-surface));',
    '  border: 1px solid var(--card-border, var(--agm-border));',
    '  box-shadow: var(--agm-popover-shadow);',
    '  color: var(--foreground, var(--agm-fg));',
    '  font-family: -apple-system, BlinkMacSystemFont, "Google Sans Text", "Roboto", sans-serif;',
    '  display: none; flex-direction: column; gap: 2px;',
    '}',
    '#agm-more-menu.agm-open { display: flex; }',
    '.agm-more-item {',
    '  display: flex; align-items: center; gap: 10px;',
    '  width: 100%; height: 40px; padding: 0 11px; box-sizing: border-box;',
    '  border: none; border-radius: 10px; background: transparent; color: inherit;',
    '  font-size: 13.5px; font-weight: 500; text-align: left;',
    '  cursor: pointer; -webkit-tap-highlight-color: transparent;',
    '}',
    '.agm-more-item[hidden] { display: none !important; }',
    '.agm-more-item:active { background: var(--agm-surface-2); }',
    '.agm-more-item > svg { width: 17px; height: 17px; flex-shrink: 0; opacity: 0.85; }',
    '#agm-aux-header {',
    '  position: fixed !important;',
    '  top: 0; left: 0; right: 0; height: 52px; z-index: 43;',
    '  display: none; align-items: center; gap: 8px; padding: 0 10px; box-sizing: border-box;',
    '  background: var(--background, var(--agm-bg));',
    '  color: var(--foreground, var(--agm-fg));',
    '  border-bottom: 1px solid var(--agm-border);',
    '  font-family: -apple-system, BlinkMacSystemFont, "Google Sans Text", "Roboto", sans-serif;',
    '}',
    'html.agm-aux-open #agm-aux-header { display: flex; }',
    '#agm-aux-header .agm-aux-title { font-size: 15.5px; font-weight: 600; }',
    '.agm-icon-btn {',
    '  position: relative;',
    '  width: 42px; height: 42px;',
    '  border: none;',
    '  border-radius: 999px;',
    '  background: transparent;',
    '  color: inherit;',
    '  display: inline-flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  cursor: pointer;',
    '  padding: 0;',
    '  -webkit-tap-highlight-color: transparent;',
    '}',
    '.agm-icon-btn:active { background: var(--agm-surface-2); }',
    /* Top scroll clearance so first chat message starts neatly beneath floating pills (buttons end at y=48px) */
    'html.agm-desktop-sidebar [data-testid="conversation-view"] [data-testid="autoscroll-viewport"] > div:first-child {',
    '  padding-top: 52px !important;',
    '}',
    'html.agm-desktop-sidebar [data-testid="conversation-view"] [data-testid="autoscroll-viewport"] [data-testid="user-message"]:first-of-type [data-testid="user-input-step"] {',
    '  padding-top: 12px !important;',
    '}',
    'html.agm-desktop-sidebar [data-testid="conversation-view"] [data-testid="session-chat-messages"] {',
    '  padding-top: 62px !important;',
    '}',
    /* Aux Side Panel mobile layout: hide awkward native floating button, keep chat 100% uncompressed, open Aux Panel full-screen */
    'html.agm-desktop-sidebar .agy-shell div:has(> div > [data-testid="toggle-aux-sidebar"]),',
    'html.agm-desktop-sidebar .agy-inset-shell > div.absolute.right-0:has([data-testid="toggle-aux-sidebar"]) {',
    '  visibility: hidden !important; opacity: 0 !important; pointer-events: none !important;',
    '}',
    'html.agm-desktop-sidebar [data-testid="aux-pane-split"] > [data-testid="side-panel-sash"] {',
    '  display: none !important;',
    '}',
    'html.agm-desktop-sidebar [data-testid="aux-pane-split"] > :first-child {',
    '  width: 100% !important; min-width: 100% !important; max-width: 100% !important; flex: 1 1 100% !important;',
    '}',
    'html.agm-desktop-sidebar:not(.agm-aux-open) [data-testid="aux-pane-split"] > :last-child {',
    '  display: none !important;',
    '}',
    'html.agm-desktop-sidebar.agm-aux-open [data-testid="aux-pane-split"] > :last-child {',
    '  position: fixed !important; inset: 0 !important;',
    '  width: 100% !important; max-width: 100vw !important; min-width: 0 !important;',
    '  height: var(--agm-viewport-h) !important; z-index: 42 !important;',
    '  padding-top: 52px !important; box-sizing: border-box !important;',
    '  background: var(--background, var(--agm-bg)) !important;',
    '}',

    /* Backdrop scrim: z-index: 40 (ABOVE topbar 20, strictly BELOW Sidebar 45!) */
    '#agm-drawer-scrim {',
    '  position: fixed !important;',
    '  inset: 0;',
    '  z-index: 40;',
    '  background: rgba(0, 0, 0, 0.28);',
    '  opacity: var(--agm-scrim-o);',
    '  pointer-events: none;',
    '  transition: opacity 230ms cubic-bezier(0.2, 0, 0, 1);',
    '}',
    'html.agm-drawer-open { --agm-drawer-x: 0px; --agm-scrim-o: 1; }',
    'html.agm-drawer-open #agm-drawer-scrim { pointer-events: auto; }',

    'html.agm-dragging #agm-drawer-scrim,',
    'html.agm-dragging [role="navigation"][aria-label="Sidebar"] {',
    '  transition: none !important;',
    '}',

    /* =====================================================================
     * MODE A: DESKTOP WEB SIDEBAR (EXACT SCREENSHOT 2 LAYOUT ON PHONE!)
     * Break ALL intermediate SplitView & SidebarModal stacking contexts so
     * Sidebar (z:45) floats bright & full-height ABOVE topbar (20) & scrim (40)!
     * ===================================================================== */
    '.agm-sidebar-context {',
    '  z-index: auto !important; isolation: auto !important; transform: none !important;',
    '  contain: none !important; clip-path: none !important; filter: none !important;',
    '  backdrop-filter: none !important; perspective: none !important; will-change: auto !important;',
    '  mix-blend-mode: normal !important; opacity: 1 !important;',
    '}',
    '.agm-sidebar-fixed-parent { position: static !important; }',
    'html.agm-desktop-sidebar .agy-shell,',
    'html.agm-desktop-sidebar .agy-inset-shell,',
    'html.agm-desktop-sidebar [data-testid="sidebar-split"] {',
    '  isolation: auto !important;',
    '  z-index: auto !important;',
    '  transform: none !important;',
    '  width: 100% !important;',
    '  max-width: 100vw !important;',
    '  min-width: 0 !important;',
    '}',
    /* If Antigravity switches to SidebarModal mode on narrow widths, neutralize its backdrop & dialog wrapper */
    'html.agm-desktop-sidebar [data-testid="sidebar-popover-backdrop"] {',
    '  display: none !important;',
    '}',
    'html.agm-desktop-sidebar [role="dialog"]:has([role="navigation"][aria-label="Sidebar"]) {',
    '  position: static !important;',
    '  width: 0px !important;',
    '  height: 0px !important;',
    '  min-width: 0px !important;',
    '  max-width: none !important;',
    '  overflow: visible !important;',
    '  transform: none !important;',
    '  z-index: auto !important;',
    '  border: none !important;',
    '  background: transparent !important;',
    '  box-shadow: none !important;',
    '  pointer-events: auto !important;',
    '  visibility: visible !important;',
    '}',

    /* Strip flow width & stacking contexts from SplitView's sidebar slot */
    'html.agm-desktop-sidebar [data-testid="sidebar-split"] > :first-child:not(:last-child) {',
    '  width: 0px !important;',
    '  min-width: 0px !important;',
    '  max-width: 0px !important;',
    '  flex: 0 0 0px !important;',
    '  margin: 0 !important;',
    '  border: none !important;',
    '  overflow: visible !important;',
    '  position: static !important;',
    '  z-index: auto !important;',
    '  transform: none !important;',
    '  visibility: visible !important;',
    '}',
    /* CRITICAL FIX: B3.SplitView puts inline zIndex:10 & position:absolute on [data-split-sized]! Reset it! */
    'html.agm-desktop-sidebar [data-testid="sidebar-split"] > :first-child [data-split-sized],',
    'html.agm-desktop-sidebar [data-testid="sidebar-split"] > :first-child > div:not([role="navigation"]) {',
    '  position: static !important;',
    '  width: 0px !important;',
    '  height: 0px !important;',
    '  overflow: visible !important;',
    '  z-index: auto !important;',
    '  transform: none !important;',
    '  visibility: visible !important;',
    '  pointer-events: auto !important;',
    '}',
    'html.agm-desktop-sidebar [data-testid="sidebar-split"] > [data-split-sash="true"],',
    'html.agm-desktop-sidebar [data-testid="sidebar-peek-hot-zone"] {',
    '  display: none !important;',
    '}',

    /* =====================================================================
     * CHAT & DIALOG PROPORTION FIX FOR ALL NESTED SPLITVIEWS & COMPOSER
     * CRITICAL FIX: B3.SplitView nge() injects inline marginLeft: calc(260px+1px),
     * width: calc(100% - 261px), and minWidth: pb on the main content pane!
     * Reset margin-left/right, width, and min-width so chat & composer stay
     * 100% centered and proportioned inside the phone viewport!
     * ===================================================================== */
    'html.agm-desktop-sidebar [data-testid="sidebar-split"] > :last-child {',
    '  flex: 1 1 100% !important;',
    '  width: 100% !important;',
    '  max-width: 100vw !important;',
    '  min-width: 0 !important;',
    '  margin-left: 0 !important;',
    '  margin-right: 0 !important;',
    '  left: 0 !important;',
    '  min-height: 0 !important;',
    '  box-sizing: border-box !important;',
    '}',
    'html.agm-desktop-sidebar [data-testid="aux-pane-split"] > :first-child {',
    '  width: 100% !important;',
    '  max-width: 100vw !important;',
    '  min-width: 0 !important;',
    '  margin-left: 0 !important;',
    '  margin-right: 0 !important;',
    '}',
    /* Main chat view & HomeView mobile proportions + full-bleed canvas (no desktop 40px top gap!) */
    'html.agm-desktop-sidebar .agy-shell > div.shrink-0.bg-sidebar {',
    '  display: none !important;',
    '}',
    'html.agm-desktop-sidebar .agy-inset-shell {',
    '  --titlebar-row-height: 0px !important;',
    '  --split-card-top: 0px !important;',
    '  --card-gap: 0px !important;',
    '  --card-radius: 0px !important;',
    '}',
    'html.agm-desktop-sidebar .agy-sheet[data-sheet-inset] [data-main-content-body] {',
    '  margin: 0 !important;',
    '  border-radius: 0 !important;',
    '}',
    'html.agm-desktop-sidebar .agy-sheet[data-sheet-inset] [data-main-content-body]::after {',
    '  display: none !important;',
    '}',
    'html.agm-desktop-sidebar .agy-home,',
    'html.agm-desktop-sidebar [data-testid="conversation-view"],',
    'html.agm-desktop-sidebar [data-media-drop-scope] {',
    '  width: 100% !important;',
    '  max-width: 100vw !important;',
    '  min-width: 0 !important;',
    '}',
    'html.agm-active :is(.agy-home, [data-testid="conversation-view"], [data-testid="mobile-layout"] [data-media-drop-scope]) {',
    '  min-height: 0 !important;',
    '  max-height: var(--agm-pane-height, calc(var(--agm-viewport-h) - var(--agm-header-h))) !important;',
    '}',
    'html.agm-active .agm-home-flow {',
    '  display: grid !important;',
    '  grid-template-rows: minmax(0, 1fr) auto;',
    '  align-items: stretch;',
    '  height: 100%; min-height: 0; width: 100%;',
    '}',
    'html.agm-active .agm-home-flow > :first-child { min-height: 0; }',
    'html.agm-active [data-testid="conversation-view"] { --conversation-nav-reserve: 0px !important; }',
    'html.agm-active .agm-home-flow > :has([data-testid="agent-input-box"]),',
    'html.agm-active [data-testid="conversation-view"] > div:has([data-testid="agent-input-box"]) {',
    '  padding-inline: var(--agm-side-gap) !important;',
    '  padding-bottom: 8px !important;',
    '  box-sizing: border-box;',
    '}',
    /* Scale down huge desktop HomeView greeting so it never clips as "we" on phone */
    'html.agm-desktop-sidebar [data-testid="home-greeting"] {',
    '  max-width: calc(100vw - 24px) !important;',
    '  padding: 0 12px !important;',
    '  text-align: center !important;',
    '}',
    'html.agm-desktop-sidebar [data-testid="home-greeting"] h1,',
    'html.agm-desktop-sidebar [data-testid="home-greeting"] .home-greeting-title {',
    '  font-size: 20px !important;',
    '  line-height: 1.35 !important;',
    '  margin-top: 12px !important;',
    '  word-break: break-word !important;',
    '}',
    'html.agm-desktop-sidebar [data-testid="home-greeting"] svg,',
    'html.agm-desktop-sidebar [data-testid="home-greeting"] img {',
    '  max-width: 48px !important;',
    '  max-height: 48px !important;',
    '}',
    'html.agm-active [data-testid="agent-input-box"] { min-width: 0; max-width: 100%; }',
    'html.agm-active [data-testid="agent-input-box"] [data-lexical-editor="true"] {',
    '  min-height: 40px;',
    '  max-height: clamp(40px, calc(var(--agm-viewport-h) * 0.27), 180px) !important;',
    '  font-size: 16px;',
    '  overscroll-behavior: contain;',
    '}',
    'html.agm-active [data-testid="input-box-bottom-toolbar"] {',
    '  align-items: center;',
    '  gap: 4px !important;',
    '  min-width: 0;',
    '  padding-inline: 6px !important;',
    '}',
    'html.agm-active [data-testid="input-box-bottom-toolbar"] > :first-child {',
    '  flex: 1 1 auto;',
    '  min-width: 0;',
    '  flex-wrap: nowrap !important;',
    '}',
    'html.agm-active [data-testid="input-box-bottom-toolbar"] > :first-child > div {',
    '  min-width: 0;',
    '  flex: 0 1 auto;',
    '}',
    'html.agm-active [data-testid="input-box-bottom-toolbar"] > :only-child { gap: 4px; }',
    'html.agm-active [data-testid="input-box-bottom-toolbar"] button {',
    '  align-items: center;',
    '  min-height: 32px;',
    '  min-width: 0;',
    '  max-width: 100%;',
    '  line-height: 1.25;',
    '}',
    'html.agm-active [data-testid="input-box-bottom-toolbar"] button > :is(span, div) { min-width: 0; }',
    'html.agm-active [data-testid="input-box-bottom-toolbar"] button .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    'html.agm-active [data-testid="agent-input-box"] .agy-composer-footer { align-items: center; }',
    'html.agm-active [data-testid="model-selector-trigger"] {',
    '  flex: 0 1 auto; min-width: 0; max-width: 100%;',
    '}',
    ':is(.agm-model-menu, .agm-model-submenu):not([data-bottom-sheet-popup]) {',
    '  box-sizing: border-box; max-inline-size: calc(100vw - 16px) !important;',
    '  max-height: calc(var(--agm-viewport-h) - 82px) !important;',
    '  overflow: auto !important; overscroll-behavior: contain;',
    '}',
    '.agm-model-positioner {',
    '  position: fixed !important; inset: auto auto 58px 12px !important;',
    '  transform: none !important; width: auto !important; min-width: 0 !important;',
    '  max-width: calc(100vw - 24px) !important;',
    '  pointer-events: none !important;',
    '  z-index: 6000 !important;',
    '}',
    '.agm-model-positioner:has(> .agm-model-submenu) {',
    '  inset: auto 12px 64px auto !important;',
    '  width: min(268px, calc(100vw - 24px)) !important;',
    '  max-width: calc(100vw - 24px) !important;',
    '  pointer-events: none !important;',
    '  z-index: 6020 !important;',
    '}',
    '.agm-model-positioner > :is(.agm-model-menu, .agm-model-submenu) {',
    '  width: auto !important; min-width: 0 !important; max-width: calc(100vw - 24px) !important;',
    '  pointer-events: auto !important;',
    '  background: var(--card, var(--agm-surface)) !important;',
    '  box-shadow: var(--agm-popover-shadow) !important;',
    '}',
    '.agm-model-positioner > .agm-model-submenu {',
    '  width: 100% !important;',
    '}',
    '.agm-model-menu [data-testid="model-selector-panel"] { max-height: calc(var(--agm-viewport-h) - 96px); }',
    ':is(.agm-model-menu, .agm-model-submenu) :is([role="menuitemradio"], [role="menuitem"], [role="option"]) {',
    '  min-height: 42px; touch-action: manipulation;',
    '}',
    '.agm-model-menu .agm-model-split-item {',
    '  padding-right: 2px !important;',
    '  gap: 4px !important;',
    '}',
    '.agm-model-menu .agm-model-split-item > .agm-effort-arrow-hit {',
    '  display: inline-flex !important;',
    '  align-items: center !important;',
    '  justify-content: center !important;',
    '  align-self: stretch !important;',
    '  min-width: 42px !important;',
    '  min-height: 36px !important;',
    '  margin-left: 4px !important;',
    '  padding: 0 6px !important;',
    '  border-left: 1px solid var(--border, var(--agm-border)) !important;',
    '  border-radius: 0 6px 6px 0 !important;',
    '  opacity: 0.78 !important;',
    '  box-sizing: border-box !important;',
    '  cursor: pointer !important;',
    '}',
    '.agm-model-menu .agm-model-split-item > .agm-effort-arrow-hit:active {',
    '  background: var(--secondary, var(--agm-surface-2)) !important;',
    '  opacity: 1 !important;',
    '}',
    '.agm-model-menu .agm-model-split-item > .agm-effort-arrow-hit > svg {',
    '  width: 16px !important;',
    '  height: 16px !important;',
    '  pointer-events: none;',
    '}',
    'html.agm-active :is(.agm-model-tooltip, .agm-model-shortcut-tooltip) { display: none !important; }',
    'html.agm-active [data-testid="agent-input-box"] button:is([data-testid^="send-button"], [data-testid="stop-button"]) {',
    '  flex-shrink: 0;',
    '  min-height: 36px;',
    '  min-width: 36px;',
    '}',
    '@media (max-height: 460px) {',
    '  html.agm-desktop-sidebar [data-testid="home-greeting"] :is(svg, img) { display: none; }',
    '}',

    /* Keep the real sidebar mounted while the drawer tracks the finger. */
    'html:not(.agm-drawer-open):not(.agm-dragging) [role="navigation"][aria-label="Sidebar"] {',
    '  visibility: hidden !important;',
    '  pointer-events: none !important;',
    '}',
    'html.agm-desktop-sidebar [role="navigation"][aria-label="Sidebar"] {',
    '  position: fixed !important;',
    '  top: 0 !important; left: 0 !important;',
    '  width: var(--agm-drawer-w) !important;',
    '  min-width: 0 !important;',
    '  max-width: none !important;',
    '  height: var(--agm-viewport-h) !important;',
    '  z-index: 45 !important;',
    '  background: var(--sidebar, var(--agm-surface)) !important;',
    '  border-radius: 0 16px 16px 0;',
    '  box-shadow: 4px 0 20px rgba(0, 0, 0, 0.22);',
    '  border-right: 1px solid var(--agm-border);',
    '  transform: translate3d(var(--agm-drawer-x), 0, 0) !important;',
    '  transition: none !important;',
    '  padding-bottom: 0px !important;',
    '  box-sizing: border-box !important;',
    '  touch-action: pan-y;',
    '}',
    'html.agm-desktop-sidebar.agm-drawer-anim:not(.agm-dragging) [role="navigation"][aria-label="Sidebar"] {',
    '  transition: transform 230ms cubic-bezier(0.2, 0, 0, 1), visibility 230ms step-end !important;',
    '}',
    'html.agm-desktop-sidebar.agm-drawer-anim.agm-drawer-open:not(.agm-dragging) [role="navigation"][aria-label="Sidebar"] {',
    '  transition-timing-function: cubic-bezier(0.2, 0, 0, 1), step-start !important;',
    '}',
    'html.agm-desktop-sidebar:is(.agm-drawer-open, .agm-dragging) [role="navigation"][aria-label="Sidebar"] {',
    '  visibility: visible !important;',
    '}',
    'html.agm-desktop-sidebar [role="dialog"]:has([role="navigation"][aria-label="Sidebar"]) > * {',
    '  flex-shrink: 0;',
    '}',
    'html.agm-desktop-sidebar [data-sidebar-scroll-container="true"] { overscroll-behavior: contain; touch-action: pan-y; }',
    'html.agm-desktop-sidebar [role="navigation"][aria-label="Sidebar"] button { align-items: center; }',
    'html.agm-desktop-sidebar .agm-sidebar-centered-action {',
    '  position: relative !important;',
    '  display: flex !important;',
    '  align-items: center !important;',
    '  justify-content: center !important;',
    '  text-align: center !important;',
    '  width: 100%;',
    '  min-height: 44px;',
    '  padding-inline: 38px !important;',
    '  box-sizing: border-box !important;',
    '  line-height: 1.3;',
    '}',
    'html.agm-desktop-sidebar .agm-sidebar-centered-action > :is(.truncate, span:last-child) {',
    '  flex: 0 1 auto !important; min-width: 0; text-align: center !important; margin-inline: auto;',
    '}',
    'html.agm-desktop-sidebar .agm-sidebar-centered-action > :is(.shrink-0, svg, span:has(svg)):first-child:not(.truncate) {',
    '  position: absolute !important; inset-inline-start: 12px !important; top: 50% !important;',
    '  transform: translateY(-50%) !important; margin: 0 !important;',
    '}',
    'html.agm-desktop-sidebar .agm-sidebar-centered-action > kbd { display: none !important; }',

    /* Shrink the spacer above the sidebar actions. */
    'html.agm-desktop-sidebar [role="navigation"][aria-label="Sidebar"] > :first-child:not(:has(button, a)) {',
    '  height: 12px !important;',
    '  min-height: 12px !important;',
    '  padding-top: 0 !important;',
    '  margin-bottom: 0 !important;',
    '  overflow: hidden !important;',
    '}',
    /* Hide useless "Download Desktop App" button on Android phone (and any empty wrapper) */
    'html.agm-desktop-sidebar [data-testid="download-desktop-app-button"],',
    'html.agm-desktop-sidebar [role="navigation"][aria-label="Sidebar"] > :last-child > :has([data-testid="download-desktop-app-button"]):not(:has([data-testid="settings-button"])) {',
    '  display: none !important;',
    '}',
    /* Keep the workspace switcher above a compact, borderless row for the gear and avatar. */
    'html.agm-desktop-sidebar .agm-sidebar-footer {',
    '  display: flex !important;',
    '  flex-direction: column !important;',
    '  flex: 0 0 auto !important;',
    '  gap: 6px !important;',
    '  padding: 6px var(--agm-drawer-control-inset) var(--agm-drawer-control-bottom) !important;',
    '  border-top: 1px solid var(--agm-border) !important;',
    '}',
    'html.agm-desktop-sidebar .agm-sidebar-footer [data-testid="settings-button"],',
    'html.agm-desktop-sidebar .agm-sidebar-settings-slot:not(:has(> :not([data-testid="settings-button"]))) { display: none !important; }',
    '.agm-sidebar-footer-row {',
    '  display: flex; justify-content: space-between; align-items: center;',
    '  min-height: var(--agm-drawer-control-size); gap: 12px;',
    '}',
    'html.agm-desktop-sidebar .agm-sidebar-footer-row > button {',
    '  position: relative; display: grid; place-items: center; place-content: center; box-sizing: border-box; padding: 0; margin: 0;',
    '  flex: 0 0 var(--agm-drawer-control-size); width: var(--agm-drawer-control-size);',
    '  height: var(--agm-drawer-control-size); border: none !important; border-radius: 50%;',
    '  box-shadow: none !important; color: var(--foreground, var(--agm-fg)); background: transparent !important;',
    '  cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent;',
    '}',
    'html.agm-desktop-sidebar .agm-sidebar-footer-row > button:active { opacity: 0.7; }',
    'html.agm-desktop-sidebar .agm-sidebar-footer-row > button[hidden] { display: none; }',
    '.agm-sidebar-footer-row > button:focus-visible { outline: 2px solid var(--agm-accent); outline-offset: 2px; }',
    '.agm-sidebar-footer-row > button > svg.agm-footer-icon { display: block; width: 21px; height: 21px; }',
    '.agm-sidebar-footer-row > button > img.agm-avatar-photo {',
    '  display: block; width: 32px; height: 32px; object-fit: cover; border-radius: 50%;',
    '}',
    '.agm-sidebar-footer-row > button.agm-has-ring > img.agm-avatar-photo {',
    '  width: 28px; height: 28px;',
    '}',
    '.agm-sidebar-footer-row > button > img.agm-avatar-ring,',
    '.agm-sidebar-footer-row > button > span.agm-avatar-ring-svg {',
    '  position: absolute; inset: 0; width: 100%; height: 100%;',
    '  display: grid; place-items: center; pointer-events: none;',
    '}',
    '.agm-sidebar-footer-row > button > img.agm-avatar-ring { object-fit: contain; }',
    '.agm-sidebar-footer-row > button > span.agm-avatar-ring-svg > svg { display: block; width: 100%; height: 100%; }',
    '.agm-sidebar-footer-row > button > [hidden] { display: none !important; }',

    /* Hide redundant desktop floating titlebar controls (replaced by our compact topbar) */
    'html.agm-desktop-sidebar [data-testid="app-icon-new-conversation-button"],',
    'html.agm-desktop-sidebar [data-testid="sidebar-split"] ~ div [data-testid="sidebar-toggle"],',
    'html.agm-desktop-sidebar [data-testid="sidebar-split"] > :last-child [data-main-content-header],',
    'html.agm-desktop-sidebar .agy-sheet [data-main-content-header],',
    'html.agm-desktop-sidebar [data-testid="sidebar-split"] ~ div.absolute.left-0.top-0,',
    'html.agm-desktop-sidebar .agy-inset-shell > div.absolute.left-0.top-0,',
    'html.agm-active .header-feedback-btn {',
    '  display: none !important;',
    '}',

    /* Keep native Google OneGoogleBar host opaque & overflow-visible so its account chooser dialog/iframe
       inside .boqOnegoogleliteOgbOneGoogleBar is NEVER turned invisible by parent opacity:0!
       Hide ONLY the floating top-right avatar trigger wrapper (.gb_1d / .agm-account-trigger). */
    'html.agm-desktop-sidebar .agm-account-bridge {',
    '  position: fixed !important; top: 0 !important; left: 0 !important;',
    '  right: auto !important; bottom: auto !important;',
    '  width: 0 !important; height: 0 !important;',
    '  min-width: 0 !important; min-height: 0 !important; padding: 0 !important; margin: 0 !important;',
    '  transform: none !important; z-index: 10000 !important;',
    '  overflow: visible !important; visibility: visible !important; opacity: 1 !important;',
    '  pointer-events: none !important;',
    '}',
    'html.agm-desktop-sidebar .agm-account-bridge .agm-account-trigger-wrap,',
    'html.agm-desktop-sidebar .agm-account-bridge .gb_1d,',
    'html.agm-desktop-sidebar .agm-account-bridge .agm-account-trigger {',
    '  position: fixed !important; top: -9999px !important; left: -9999px !important;',
    '  width: 1px !important; height: 1px !important; overflow: hidden !important;',
    '  opacity: 0 !important; pointer-events: none !important;',
    '}',
    'html.agm-active :is(.additionalAccountInfo, .agm-account-tooltip),',
    'html.agm-active .gb_ed:has(.gb_fd, .gb_gd),',
    'html.agm-active .boqOnegoogleliteOgbOneGoogleBar :is(.gb_ed, [role="tooltip"]) { display: none !important; }',
    'html.agm-desktop-sidebar .agm-account-bridge div:has(> iframe[name="account"]),',
    'html.agm-desktop-sidebar .agm-account-bridge div:has(> iframe[src*="ogs.google.com/u/"]),',
    'html.agm-desktop-sidebar .agm-account-panel:not([aria-hidden="true"]),',
    'html.agm-desktop-sidebar .boqOnegoogleliteOgbOneGoogleBar [role="dialog"]:not([aria-hidden="true"]):not(.agm-account-panel [role="dialog"]) {',
    '  z-index: 10001 !important;',
    '}',
    'html.agm-desktop-sidebar .agm-account-bridge iframe:is([name="account"], [src*="ogs.google.com/u/"]) {',
    '  pointer-events: auto !important;',
    '}',
    'html.agm-desktop-sidebar .agm-account-bridge div:has(> iframe[name="account"]):not([style*="visibility: hidden"]):not([style*="height: 0px"]),',
    'html.agm-desktop-sidebar .agm-account-bridge div:has(> iframe[src*="ogs.google.com/u/"]):not([style*="visibility: hidden"]):not([style*="height: 0px"]),',
    'html.agm-desktop-sidebar .agm-account-panel:not([aria-hidden="true"]) {',
    '  pointer-events: auto !important;',
    '  opacity: 1 !important;',
    '}',
    'html.agm-active :is(.agm-account-panel, .boqOnegoogleliteOgbOneGoogleBar) .gb_0a {',
    '  background: var(--agm-surface) !important; color: var(--agm-fg);',
    '}',
    'html.agm-active :is(.agm-account-panel, .boqOnegoogleliteOgbOneGoogleBar, .gb_0a, [data-fb]) button.gb_Wa {',
    '  position: absolute !important; inset: 8px 8px auto auto !important; z-index: 1;',
    '  display: grid !important; place-items: center !important; place-content: center !important; box-sizing: border-box;',
    '  width: 44px !important; height: 44px !important; margin: 0 !important; padding: 0 !important;',
    '  border: 0; border-radius: 50%; color: var(--agm-fg);',
    '}',
    'html.agm-active button.gb_Wa > svg {',
    '  display: block !important; width: 18px !important; height: 18px !important;',
    '  margin: 0 !important; transform: none !important; pointer-events: none;',
    '}',
    'html.agm-active button.gb_Wa > svg > path { fill: var(--agm-fg); }',

    /* Clamp all Base-UI / Radix / Floating-UI dropdown & select portals inside 100vw so Android WebView never widens! */
    'html.agm-active :is([data-select-popup], [role="listbox"], .agy-overlay) {',
    '  max-width: calc(100vw - 24px) !important;',
    '  box-sizing: border-box !important;',
    '}',
    'html.agm-active [data-side]:has(> [data-select-popup]),',
    'html.agm-active [data-side]:has([role="listbox"]):not(:has([data-testid="model-selector-panel"])) {',
    '  position: fixed !important;',
    '  inset: auto 12px 16px !important;',
    '  width: auto !important;',
    '  max-width: calc(100vw - 24px) !important;',
    '  max-height: 60dvh !important;',
    '  transform: none !important;',
    '  z-index: 120 !important;',
    '}',
    'html.agm-active [data-side]:has(> [data-select-popup]) > [data-select-popup] {',
    '  width: 100% !important; max-width: none !important; max-height: 58dvh !important; overflow-y: auto !important;',
    '  border-radius: 14px !important;',
    '}',
    'html.agm-active [data-side]:not(.agm-model-positioner) {',
    '  max-width: calc(100vw - 16px) !important;',
    '}',

    /* Full-width friendly modals & dialogs on phone */
    'html.agm-desktop-sidebar [role="dialog"] {',
    '  max-width: 100vw !important;',
    '}',

    /* Frame-0 lock on Settings modal & sidebar: disable all entry scale/slide/transition-all jumps so category chevrons never shift. */
    'html.agm-active .settings-modal-backdrop {',
    '  padding: 0 !important; bottom: auto !important; height: var(--agm-viewport-h) !important;',
    '  transition: none !important; animation: none !important;',
    '}',
    'html.agm-active .settings-modal-container,',
    'html.agm-active .agm-settings-page {',
    '  box-sizing: border-box !important;',
    '  width: 100% !important;',
    '  height: var(--agm-viewport-h) !important;',
    '  max-height: var(--agm-viewport-h) !important;',
    '  max-width: 100% !important;',
    '  border: 0 !important;',
    '  border-radius: 0 !important;',
    '  box-shadow: none !important;',
    '  padding: 56px 0 0 !important;',
    '  background: var(--background, var(--agm-bg)) !important;',
    '  transition: none !important;',
    '  animation: none !important;',
    '  transform: none !important;',
    '}',
    '.agm-settings-header {',
    '  position: absolute; inset: 0 0 auto; z-index: 55;',
    '  display: flex; align-items: center; gap: 8px;',
    '  height: 56px; box-sizing: border-box; padding-inline: 8px 16px;',
    '  background: var(--background, var(--agm-bg));',
    '  color: var(--foreground, var(--agm-fg));',
    '  border-bottom: 1px solid var(--agm-border);',
    '}',
    '.agm-settings-header button { flex: 0 0 44px; }',
    '.agm-settings-title {',
    '  min-width: 0; margin: 0; font-size: 18px; font-weight: 600;',
    '  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;',
    '}',
    '.agm-settings-page :is(.agm-settings-old-chrome, [data-testid="bottom-sheet-grabber"]) { display: none !important; }',
    '.agm-settings-page .sticky:has(> .agm-settings-native-back) { display: none !important; }',
    '.agm-settings-page .agm-settings-split, .agm-settings-page .agm-settings-split > div { min-height: 0; min-width: 0; }',
    '.agm-settings-page .agm-settings-split > [data-split-sash] { display: none !important; }',
    '.agm-settings-page .agm-settings-split > :last-child,',
    '.agm-settings-page .agm-settings-wide > :first-child,',
    '.agm-settings-page .agm-settings-wide > :first-child > div {',
    '  width: 100% !important; height: 100% !important; max-width: none !important;',
    '  position: relative !important; inset: auto !important; flex: 1 1 100% !important;',
    '  transition: none !important; animation: none !important;',
    '}',
    '.agm-settings-page[data-agm-settings-level="categories"] .agm-settings-split > :last-child,',
    '.agm-settings-page[data-agm-settings-level="detail"] :is(.agm-settings-wide > :first-child, .agm-settings-menu-panel) {',
    '  display: none !important;',
    '}',
    '.agm-settings-compact > :has(> div > [data-testid="settings-sidebar"]):not(.agm-settings-menu-panel) {',
    '  visibility: hidden;',
    '}',
    'html.agm-active .settings-modal-container .surface-opaque:has(> div > [data-testid="settings-sidebar"]),',
    '.agm-settings-page .agm-settings-menu-panel {',
    '  z-index: 25; inset: 0 !important; width: 100% !important; max-width: none !important;',
    '  border: 0 !important; border-radius: 0 !important; box-shadow: none !important;',
    '  animation: none !important; transition: none !important; transform: none !important;',
    '}',
    'html.agm-active .settings-modal-container :is(.agm-settings-menu-panel, [data-testid="settings-sidebar"]) {',
    '  background: var(--background, var(--agm-bg));',
    '  animation: none !important; transition: none !important;',
    '}',
    'html.agm-active .settings-modal-container [data-testid="settings-sidebar"],',
    '.agm-settings-page .agm-settings-category-scroll {',
    '  display: block; overflow-y: auto; overflow-x: hidden; box-sizing: border-box;',
    '  padding: 8px 16px 24px !important; overscroll-behavior: contain; mask-image: none !important;',
    '  scrollbar-width: none !important;',
    '}',
    'html.agm-active .settings-modal-container [data-testid="settings-sidebar"]::-webkit-scrollbar { display: none; }',
    'html.agm-active .settings-modal-container [data-testid="settings-sidebar"] > div,',
    '.agm-settings-page .agm-settings-category-scroll > div {',
    '  height: auto; overflow: visible; padding: 0; border: 0;',
    '}',
    'html.agm-active .settings-modal-container [data-testid="settings-sidebar"] .group\\/nav-item,',
    '.agm-settings-page .agm-settings-category-scroll .group\\/nav-item { margin-inline: 0 !important; }',
    'html.agm-active .settings-modal-container [data-testid="settings-sidebar"] *,',
    '.agm-settings-page [data-testid^="settings-nav-item-"],',
    '.agm-settings-page [data-testid^="settings-nav-item-"]::after {',
    '  animation: none !important; transition: none !important;',
    '}',
    'html.agm-active .settings-modal-container button[data-testid="settings-nav-item-Account"]:has(img),',
    '.agm-settings-page .agm-settings-profile {',
    '  width: 100% !important; min-height: 62px !important; margin: 0 !important; padding-inline: 4px !important;',
    '  box-sizing: border-box !important;',
    '}',
    'html.agm-active .settings-modal-container button[data-testid^="settings-nav-item-"]:not([data-testid="settings-nav-item-Account"]:has(img)),',
    '.agm-settings-page .agm-settings-category {',
    '  position: relative !important;',
    '  display: grid !important; grid-template-columns: minmax(0, 1fr) !important; justify-items: stretch !important;',
    '  align-content: center !important;',
    '  gap: 4px !important; width: 100% !important; min-height: 68px !important; margin: 0 !important;',
    '  padding: 13px 28px 13px 35px !important; box-sizing: border-box !important;',
    '  border: 0 !important; border-bottom: 1px solid var(--agm-border) !important; border-radius: 0 !important;',
    '  background: transparent; color: var(--foreground, var(--agm-fg));',
    '  text-align: start; font-size: 15px; line-height: 1.35;',
    '}',
    '.agm-settings-category > .truncate { color: inherit; white-space: normal; overflow-wrap: anywhere; }',
    '.agm-settings-category > :is(svg, span.material-symbols-outlined, span.material-symbols-rounded):not(.agm-settings-category-icon) { display: none !important; }',
    '.agm-settings-category-icon { position: absolute; inset-inline-start: 3px; top: 50%; transform: translateY(-50%); pointer-events: none; }',
    '.agm-settings-category-note { font-size: 12px; line-height: 1.35; color: var(--agm-muted); overflow-wrap: anywhere; }',
    'html.agm-active .settings-modal-container button[data-testid^="settings-nav-item-"]:not([data-testid="settings-nav-item-Account"]:has(img))::after,',
    '.agm-settings-category::after {',
    '  content: ""; position: absolute; inset-inline-end: 6px; top: 50%;',
    '  width: 7px; height: 7px; border: solid var(--agm-muted); border-width: 1.5px 1.5px 0 0;',
    '  transform: translateY(-50%) rotate(45deg); pointer-events: none;',
    '}',
    '.agm-settings-page .agm-settings-category:active { background: var(--agm-surface); }',
    '.agm-settings-page .agy-field:has(> [data-testid="settings-search-input"]) { height: 42px; }',
    '.agm-settings-page [data-testid="settings-search-input"] { min-height: 40px; font-size: 16px; }',
    '.agm-settings-page .agm-settings-split > :last-child > div > .overflow-auto { overscroll-behavior: contain; mask-image: none !important; }',
    '.agm-settings-page .max-w-2xl.mx-auto { padding: 16px 16px 28px !important; box-sizing: border-box; }',
    '.agm-settings-page .max-w-2xl h2 { white-space: normal; overflow-wrap: anywhere; line-height: 1.3; }',
    '.agm-settings-page .max-w-2xl .pr-8 { padding-right: 0 !important; }',
    '.agm-settings-page .agy-card:has(> .w-full.flex.justify-between),',
    '.agm-settings-page .agy-card:has(> div > .w-full.flex.justify-between) {',
    '  border: 0 !important; border-radius: 0 !important; overflow: visible !important;',
    '}',
    '.agm-settings-page .agy-card > .w-full.flex.justify-between,',
    '.agm-settings-page .agy-card > div > .w-full.flex.justify-between {',
    '  flex-wrap: wrap; align-items: center; gap: 8px 12px; min-height: 58px;',
    '  padding: 12px 0 !important; border-bottom: 1px solid var(--agm-border); box-sizing: border-box;',
    '}',
    '.agm-settings-page .agy-card > .w-full.flex.justify-between > .flex-1,',
    '.agm-settings-page .agy-card > div > .w-full.flex.justify-between > .flex-1 {',
    '  min-width: min(100%, 160px); overflow-wrap: anywhere;',
    '}',
    /* Inner settings controls: sleek segmented capsules, proportional switches, crisp dropdowns & swatches (never bloated 40px). */
    '.agm-settings-page [data-slot="toggle-group"] {',
    '  display: inline-flex !important; align-items: center !important; width: fit-content !important; max-width: 100% !important;',
    '  height: auto !important; min-height: 34px !important; padding: 3px !important; gap: 2px !important;',
    '  border-radius: 999px !important; background: var(--secondary, var(--agm-surface-2)) !important;',
    '  border: 1px solid var(--agm-border) !important; box-sizing: border-box !important;',
    '  overflow-x: auto !important; overflow-y: hidden !important; scrollbar-width: none !important;',
    '}',
    '.agm-settings-page [data-slot="toggle-group"]::-webkit-scrollbar { display: none; }',
    '.agm-settings-page [data-slot="toggle-group"] > button {',
    '  display: inline-flex !important; align-items: center !important; justify-content: center !important; flex: 0 0 auto !important;',
    '  height: 28px !important; min-height: 28px !important; max-height: 28px !important;',
    '  padding: 0 12px !important; margin: 0 !important; border: 0 !important; border-radius: 999px !important;',
    '  font-size: 13px !important; font-weight: 500 !important; line-height: 1 !important; white-space: nowrap !important;',
    '  gap: 5px !important; box-sizing: border-box !important;',
    '  background: transparent !important; color: var(--muted-foreground, var(--agm-muted)) !important; box-shadow: none !important;',
    '}',
    '.agm-settings-page [data-slot="toggle-group"] > button:is([data-pressed], [aria-pressed="true"]) {',
    '  background: var(--card, var(--agm-bg)) !important; color: var(--foreground, var(--agm-fg)) !important;',
    '  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28) !important;',
    '}',
    '.agm-settings-page [data-slot="toggle-group"] > button :is(svg, span.material-symbols-outlined, span.material-symbols-rounded) {',
    '  width: 15px !important; height: 15px !important; font-size: 15px !important; line-height: 1 !important; flex-shrink: 0;',
    '}',
    '.agm-settings-page button[role="switch"]:not(.h-4) {',
    '  height: 24px !important; min-height: 24px !important; max-height: 24px !important;',
    '  width: 44px !important; min-width: 44px !important; padding: 0 !important; border: none !important; border-radius: 999px !important; flex-shrink: 0 !important;',
    '}',
    '.agm-settings-page button[role="switch"].h-4 {',
    '  height: 18px !important; min-height: 18px !important; max-height: 18px !important;',
    '  width: 32px !important; min-width: 32px !important; padding: 0 !important; border: none !important; border-radius: 999px !important; flex-shrink: 0 !important;',
    '}',
    '.agm-settings-page :is(.agy-select-trigger, button[role="combobox"]) {',
    '  display: inline-flex !important; align-items: center !important; gap: 6px !important;',
    '  min-height: 34px !important; height: 34px !important; padding: 0 10px !important;',
    '  border-radius: 8px !important; font-size: 13.5px !important; line-height: 1.2 !important;',
    '  max-width: 100% !important; box-sizing: border-box !important;',
    '}',
    '.agm-settings-page .agy-card button[aria-label*="color picker"] {',
    '  height: 16px !important; min-height: 16px !important; width: 16px !important; min-width: 16px !important;',
    '  padding: 0 !important; border-radius: 4px !important;',
    '}',
    '.agm-settings-page .agy-card button:is([aria-label="Reset to preset"], [aria-label="恢复预设"], [aria-label*="Copy"]) {',
    '  min-height: 28px !important; min-width: 28px !important; padding: 4px !important; border-radius: 6px !important;',
    '}',
    '.agm-settings-page .agy-card button:not([data-slot="toggle-group"] button):not([role="switch"]):not([role="combobox"]):not(.agy-select-trigger):not([role="radio"]):not([aria-label*="color picker"]):not([aria-label="Reset to preset"]):not([aria-label="恢复预设"]):not([aria-label*="Copy"]) {',
    '  max-width: 100%; min-height: 34px; padding-block: 6px; border-radius: 8px; font-size: 13.5px; line-height: 1.25; box-sizing: border-box;',
    '}',
    '.agm-settings-page .agy-card :is(button, [role="switch"], [role="combobox"]) { align-items: center; }',
    '.agm-settings-page .agm-settings-redundant-title {',
    '  position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%);',
    '}',
    '@media (prefers-reduced-motion: reduce) {',
    '  #agm-drawer-scrim, html.agm-desktop-sidebar [role="navigation"][aria-label="Sidebar"] {',
    '    transition-duration: 0s !important;',
    '  }',
    '}'
  ].join('\n');

  function injectStyle() {
    if (!document.documentElement || document.getElementById('agm-mobile-style')) return;
    var style = document.createElement('style');
    style.id = 'agm-mobile-style';
    style.textContent = CSS_TEXT;
    (document.head || document.documentElement).appendChild(style);
  }

  /* =========================================================================
   * 3. Built-in Chinese Localization (UI Chrome Only — Safe for Chat & Code)
   * ========================================================================= */
  var EXACT_ZH = {
    'Welcome to Antigravity': '欢迎使用 Antigravity',
    'Sign in': '登录',
    'Sign out': '退出登录',
    'New Conversation': '新建对话',
    'New conversation': '新建对话',
    'Automations': '自动化',
    'Customizations': '自定义配置',
    'Remote Control': '远程控制',
    'Remote Control Instances': '远程控制设备',
    'Remote Agents': '云端智能体',
    'Remote Conversations': '云端对话',
    'Local Conversations': '本地对话',
    'Projects': '项目',
    'Project': '项目',
    'Workspaces': '工作区',
    'Workspace': '工作区',
    'All Workspaces': '全部工作区',
    'Conversations': '对话',
    'No conversations yet': '暂无对话',
    'Feeds': '动态',
    'Plugins': '插件',
    'Bundles': '扩展包',
    'Settings': '设置',
    'Search': '搜索',
    'Search Conversations': '搜索对话',
    'No Project': '无项目',
    'Not in Project': '未归类项目',
    'Create Project': '新建项目',
    'New Workspace': '新建工作区',
    'Last Workspace': '上次工作区',
    'Ask anything, @ to mention, / for actions': '输入任何内容，@ 引用，/ 调用指令',
    'Ask anything, @ to mention': '输入任何内容，@ 引用',
    'Ask anything': '输入任何内容',
    'Listening. Ask anything.': '正在聆听，请说…',
    'Models & Usage': '模型与额度',
    'Model Quota': '模型额度',
    'Gemini Models': 'Gemini 模型',
    'Other Models': '其他模型',
    'Claude Models': '其他模型 (Claude)',
    'Weekly limit': '周额度',
    'Daily limit': '日额度',
    '5h limit': '5h 额度',
    'No quota information available.': '暂无额度信息。',
    'Back': '返回',
    'Back to home': '返回首页',
    'Close Sidebar': '关闭侧边栏',
    'Message input': '消息输入框',
    'Message subagent, @ to mention': '给子智能体发消息，@ 引用',
    'Message subagent, @ to mention, / for actions': '给子智能体发消息，@ 引用，/ 调用指令',
    'Send': '发送',
    'Send message': '发送消息',
    'Stop': '停止',
    'Stop generating': '停止生成',
    'Add files': '添加文件',
    'Reload app': '重新加载',
    'Open settings menu': '打开设置分类',
    'Search settings': '搜索设置',
    'Clear search': '清空搜索',
    'No results found': '没有找到匹配项',
    'Advanced Settings': '高级设置',
    'Settings Unavailable': '设置暂不可用',
    'Application': '应用',
    'Show Less': '收起',
    'Show All': '显示全部',
    'Learn more': '了解详情',
    'Refresh quota and credits data': '刷新额度数据',
    'General': '通用',
    'Account': '账号',
    'Appearance': '外观',
    'Permissions': '权限',
    'Notifications': '通知',
    'Shortcuts': '快捷键',
    'Models': '模型',
    'Environments': '环境',
    'Agents': '智能体',
    'Browser': '浏览器',
    'App': '应用',
    'Developer': '开发者',
    'Running': '运行中',
    'Credentials': '凭据',
    'Provide Feedback': '意见反馈',
    'Send feedback': '意见反馈',
    'Enable Remote Control': '开启远程控制',
    'Archive': '归档',
    'Restore': '恢复',
    'Delete': '删除',
    'Rename': '重命名',
    'Pin': '置顶',
    'Unpin': '取消置顶',
    'Cancel': '取消',
    'Save': '保存',
    'Confirm': '确认',
    'Close': '关闭',
    'Retry': '重试',
    'Refresh': '刷新',
    'Connected': '已连接',
    'Disconnected': '已断开',
    'Workspace Settings': '工作区设置',
    'Remote Workspace': '远程工作区',
    'Idle': '空闲',
    'Updated just now': '刚刚更新',
    'Load older messages': '加载更早消息',
    'No more older messages': '没有更早的消息了',
    'Loading older messages…': '正在加载更早消息…',
    'Download Desktop App': '下载桌面版',
    'Install as App': '安装为应用',
    'Upgrade': '升级',
    'Upgrade for access': '升级以解锁'
  };

  // Settings-only phrases also cover descriptions and portaled choice menus.
  var SETTINGS_ZH = {
    'No settings found': '没有找到匹配的设置',
    'Manage your plan, credentials, and general preferences.': '管理订阅、凭据和常用偏好。',
    'Enable telemetry': '发送使用情况数据',
    'Marketing emails': '接收产品资讯邮件',
    'Google One referral': 'Google One 邀请',
    'Share your referral link with friends': '与朋友分享邀请链接',
    'Email': '电子邮箱',
    'Not signed in': '尚未登录',
    'Managed by Enterprise Gateway': '由企业网关管理',
    'Managed by your organization': '由你的组织管理',
    'Delete all user data': '删除全部用户数据',
    'Privacy Policy': '隐私政策',
    'Terms of Service': '服务条款',
    'Enter to send': '按 Enter 发送',
    "Send messages with the keyboard's Enter key instead of starting a new line.": '按键盘上的 Enter 发送消息。',
    'Choose which key sends a message in the chat composer.': '选择对话输入框中的发送快捷键。',
    'Command setup script': '命令初始化脚本',
    'A shell setup script run before every command the agent executes.': '智能体执行每条命令前都会运行此脚本。',
    'Enable terminal sandbox': '启用终端沙箱',
    'Run terminal commands with sandbox restrictions.': '在沙箱限制下运行终端命令。',
    'Note: A change to this setting will only apply to new messages sent to the agent. In-progress responses will use the previous setting value.': '修改只对新发给智能体的消息生效。正在生成的回复仍使用原设置。',
    'Enable sounds for agent': '启用智能体提示音',
    'Play a sound when your action is needed or the agent finishes.': '需要你操作或智能体完成任务时播放提示音。',
    'Enable notifications for agent': '启用智能体通知',
    'Show system notifications when your action is needed or the agent finishes.': '需要你操作或智能体完成任务时显示系统通知。',
    'Agent sound volume': '智能体提示音音量',
    'Volume': '音量',
    'Conversation steps': '对话步骤',
    'Choose how much detail is shown during a conversation.': '选择对话中显示多少执行细节。',
    'Custom context menus': '自定义右键菜单',
    'Replace the default browser right-click menu with quick actions.': '用快捷操作菜单替换浏览器的默认右键菜单。',
    'Screen reader mode': '屏幕阅读器模式',
    'Optimize the interface and terminal output for screen readers.': '优化界面与终端输出以配合屏幕阅读器。',
    'Conversation width': '对话宽度',
    'Configure the maximum width of the conversation panel.': '设置对话区域的最大宽度。',
    'Terminal placement': '终端位置',
    'Choose where terminal sessions appear.': '选择终端会话显示的位置。',
    'Markdown artifact width': 'Markdown 成果宽度',
    'Configure the default width of markdown artifacts.': '设置 Markdown 成果的默认宽度。',
    'Context and quota indicator': '上下文与额度指示器',
    'Show how full the context window is next to the send button. Click it for a breakdown and to see your model quota.': '在发送按钮旁显示上下文占用量。点击可查看用量明细和模型额度。',
    'Open links in': '链接打开方式',
    'Choose where links open by default when clicked.': '选择点击链接时的默认打开位置。',
    'Download location': '下载位置',
    'Folder where files downloaded in the built-in browser are saved.': '设置内置浏览器保存下载文件的文件夹。',
    'Enable browser agent': '启用浏览器智能体',
    'Let the agent open URLs, read web pages, and interact with browser content. This gives the agent access to important (and often critical) knowledge and methods of validation, but any browser integration does increase exposure to external malicious parties for security exploits.': '允许智能体打开网址、阅读网页并操作网页内容，以便查找信息和验证结果。接入浏览器也会增加接触恶意网页的风险。',
    'Browser JavaScript execution policy': '浏览器 JavaScript 执行策略',
    'Controls whether the agent can run custom JavaScript to automate complex browser actions.': '设置是否允许智能体运行自定义 JavaScript 来完成浏览器操作。',
    'Include default customizations, such as default skills.': '包含默认的自定义配置，例如内置技能。',
    'Include Jetski default customizations': '启用内置自定义配置',
    'Prevent sleep': '防止休眠',
    'Prevent the computer from sleeping while the app is running.': '应用运行时防止电脑休眠。',
    'Keep in menu bar': '保留在系统菜单栏',
    'Keep the app accessible from the menu bar and running in the background when all windows are closed.': '关闭所有窗口后继续在后台运行，可从系统菜单栏打开。',
    'Automatic check for updates': '自动检查更新',
    'Automatically prompt you to restart the app when a new update is available. When disabled, you can check for updates manually from the app menu.': '有新版本时提醒重启应用。关闭后可从应用菜单手动检查。',
    'Manage your conversations from the companion website.': '通过配套网站管理你的对话。',
    'Nickname': '昵称',
    'A nickname for identifying this application in the companion website. Changing this will restart the connection.': '此昵称用于在配套网站识别当前应用。修改后会重新连接。',
    'Default workspace VCS': '默认工作区版本控制系统',
    'VCS used when creating a new workspace, including workspaces generated based off your initial prompt.': '新建工作区时使用的版本控制系统，也适用于从初始指令生成的工作区。',
    'Default Cog repository': '默认 Cog 仓库',
    'Git-on-Borg repository used when creating a new Cog workspace from your initial prompt (e.g., chromium/chromium/src or android/platform/superproject).': '根据初始指令创建 Cog 工作区时使用的 Git-on-Borg 仓库，例如 chromium/chromium/src 或 android/platform/superproject。',
    'Default Cog branch / ref': '默认 Cog 分支或引用',
    'Optional branch or ref used when creating a new Cog workspace (defaults to main if unset).': '创建 Cog 工作区时使用的分支或引用。留空时使用 main。',
    'Sync JJ worktrees to head': '将 JJ 工作树同步到 HEAD',
    'Sync newly created JJ worktrees to head when starting a conversation.': '开始对话时，将新建的 JJ 工作树同步到 HEAD。',
    'Built-in browser': '内置浏览器',
    'System browser': '系统浏览器',
    'Open in browser': '在浏览器中打开',
    'Appearance settings': '外观设置',
    'Color theme': '配色主题',
    'Follow system': '跟随系统',
    'Light theme': '浅色主题',
    'Dark theme': '深色主题',
    'Font size': '字体大小',
    'Font family': '字体',
    'Reduce motion': '减少动态效果',
    'Full width': '全宽',
    'Narrow': '窄',
    'Wide': '宽',
    'Compact': '紧凑',
    'Left': '左侧',
    'Right': '右侧',
    'Bottom': '底部',
    'Open in new tab': '在新标签页打开',
    'Learn More': '了解详情',
    'Show advanced settings': '显示高级设置',
    'Hide advanced settings': '隐藏高级设置',
    'Execute URLs': '操作指定网址',
    'Download files': '下载文件',
    'Organization Allowed Domains (Read-Only)': '组织允许的域名（只读）',
    'File reads': '读取文件',
    'File writes': '写入文件',
    'Read URLs': '读取网址',
    'MCP tools': 'MCP 工具',
    'Commands outside sandbox': '沙箱外命令',
    'Terminal & Tooling Permissions': '终端与工具权限',
    'Allow/deny agent read access to specific files or directories.': '允许或拒绝智能体读取指定文件或目录。',
    'Allow/deny agent write access to specific files or directories.': '允许或拒绝智能体写入指定文件或目录。',
    'Allow/deny agent read access to specific URLs or domains.': '允许或拒绝智能体读取指定网址或域名。',
    'Allow/deny specific terminal commands.': '允许或拒绝指定终端命令。',
    'Allow/deny agent command execution outside the sandbox.': '允许或拒绝智能体在沙箱外执行命令。',
    'External tools the agent can call via Model Context Protocol.': '智能体可通过模型上下文协议调用的外部工具。',
    'Changes plugins can make without asking.': '插件无需确认即可进行的更改。',
    'Configure GitHub access policies.': '配置 GitHub 访问策略。',
    'Default uses server-managed routing and Orchestrator quota. Custom pins specific models for orchestration and execution.': '默认使用服务器自动选模及编排模型额度。自定义可分别指定编排和执行模型。',
    'Plans the work, makes design decisions, and reviews the result. Pick a top-tier model. You can also pick one per conversation from the Orchestrator row in the model menu.': '负责制定计划、做出设计决策和检查结果。可选用能力较强的模型，也可在每次对话的模型菜单里单独选择。',
    'Carries out the plan: searches, edits, builds, and tests. Pick a faster, cheaper model.': '按计划执行搜索、编辑、构建和测试。可选用速度更快、消耗更低的模型。',
    'Agent': '智能体',
    'Theme': '主题',
    'Light': '浅色',
    'Dark': '深色',
    'System': '跟随系统',
    'System default': '系统默认',
    'Inherit': '继承',
    'Inherit Global': '沿用全局设置',
    'Default': '默认',
    'Custom': '自定义',
    'Enabled': '已启用',
    'Disabled': '已停用',
    'On': '开启',
    'Off': '关闭',
    'Allow': '允许',
    'Deny': '拒绝',
    'Ask': '每次询问',
    'Always Proceed': '始终执行',
    'Proceed in Sandbox': '在沙箱中执行',
    'Require Review': '需要确认',
    'Sound': '声音',
    'Plan': '订阅方案',
    'Model Credits': '模型积分',
    'Enable AI credit overages': '额度用完后使用 AI 积分',
    'Manage your model quota and credits.': '查看和管理模型额度与积分。',
    'Manage your notification preferences.': '管理通知偏好。',
    "Configure the agent's visual theme and display preferences.": '设置界面主题和显示偏好。',
    'Configure agent execution, queued message delivery, and permissions.': '设置智能体的执行行为、排队消息和权限。',
    'Configure built-in browser, link opening, and browser subagent preferences.': '设置内置浏览器、链接打开方式和浏览器子智能体。',
    'Configure workspace-specific permissions, resources, and customizations.': '设置此工作区的权限、资源和自定义配置。',
    'Interface Layout': '界面布局',
    'Knowledge Work': '知识工作',
    'Software Engineering': '软件工程',
    'Simplified interface for research, writing, and everyday tasks.': '简化界面，适合研究、写作和日常任务。',
    'Full interface for coding, developer tools, and managing agents.': '完整界面，适合编程、使用开发工具和管理智能体。',
    'Input Box': '输入框',
    'Keyboard shortcuts': '键盘快捷键',
    'Send message shortcut': '发送消息快捷键',
    'Shortcut to send a message': '发送消息的快捷键',
    'Queued messages': '排队消息',
    'Configure when follow-up messages are sent.': '设置何时发送后续消息。',
    'When Idle': '空闲时发送',
    'Next Invocation': '下次调用时发送',
    'Send Immediately': '立即发送',
    'Queue': '排队发送',
    'Queue until after the current turn.': '排队等待当前回合结束后发送。',
    'Interrupt the agent and send immediately.': '中断当前任务并立即发送。',
    'Verbose': '详细',
    'Fill': '铺满',
    'Side Panel': '侧边栏',
    'Bottom Panel': '底部面板',
    'New conversation button': '新建对话按钮',
    'Which workspace the New Conversation button and keyboard shortcut start you in.': '选择用按钮或快捷键新建对话时使用的工作区。',
    'Permission Settings': '权限设置',
    'Permission preset': '权限预设',
    'Global Permissions': '全局权限',
    'Configure global allowed and denied resource permissions.': '设置全局允许或拒绝访问的资源。',
    'Configure what the agent can do in local and remote conversations.': '设置智能体在本地和远程对话中可以执行的操作。',
    'Controls the actions the agent can take.': '设置智能体可以执行的操作。',
    'Request Review': '逐次确认',
    'Every command requires approval.': '执行每条命令前都需要确认。',
    'Ask before sensitive operations.': '执行敏感操作前需要确认。',
    'Auto': '自动判断',
    'Automatically decide if commands run.': '自动判断是否执行命令。',
    'Turbo': '无限制',
    'Run all commands without restrictions.': '所有命令均可直接执行。',
    'Checking availability…': '正在检查可用性…',
    'Permission Details': '权限详情',
    'Local Permissions': '本地权限',
    'Remote': '远程',
    'This Computer': '此设备',
    'Controls permissions for remote conversations.': '管理远程对话的权限。',
    'Outside of folders file access policy': '工作文件夹外的文件访问权限',
    'Configures how the agent tries to access files outside of its working folders.': '设置智能体如何访问工作文件夹以外的文件。',
    'Terminal command auto execution': '自动执行终端命令',
    'Controls whether terminal commands require your approval before running.': '设置运行终端命令前是否需要你的确认。',
    'Controls whether terminal commands require your approval before running. Note: A change to this setting will only apply to new messages sent to the agent. In-progress responses will use the previous setting value.': '设置运行终端命令前是否需要你的确认。更改只对新发给智能体的消息生效，正在生成的回复会沿用原设置。',
    'Enable sandbox mode': '启用沙箱模式',
    'Restricts agent tools to a secure, isolated local sandbox.': '将智能体工具限制在独立的本地沙箱中运行。',
    'Tool permissions': '工具权限',
    'Tool Permissions': '工具权限',
    'File Permissions': '文件权限',
    'Network Permissions': '网络权限',
    'Terminal Commands': '终端命令',
    'Commands Outside Sandbox': '沙箱外命令',
    'MCP Tools': 'MCP 工具',
    'File access rules': '文件访问规则',
    'Network access rules': '网络访问规则',
    'Plugin permissions': '插件权限',
    'Browser Actuation Permissions': '浏览器操作权限',
    'Browser actuation rules': '浏览器操作规则',
    'Configure allowed and denied paths for file reads and writes.': '设置允许或拒绝读写的文件路径。',
    'Configure allowed and denied URLs for reading.': '设置允许或拒绝读取的网址。',
    'Configure allowed terminal commands.': '设置允许运行的终端命令。',
    'Configure allowed commands outside the sandbox.': '设置允许在沙箱外运行的命令。',
    'Configure external tools via Model Context Protocol.': '设置可通过模型上下文协议调用的外部工具。',
    'Security preset': '安全预设',
    'Always Ask': '每次询问',
    'Enter tool name or server...': '输入工具名或服务器…',
    'Browsing history': '浏览记录',
    'Skills': '技能',
    'Rules': '规则',
    'Custom Agents': '自定义智能体',
    'Project General': '项目通用设置',
    'Project Folders': '项目文件夹',
    'Project Agent': '项目智能体',
    'Orchestrator Settings': '编排设置',
    'Model selection': '选择模型',
    'Orchestrator Model': '编排模型',
    'Executor Model': '执行模型',
    'Open File Search': '打开文件搜索',
    'Open Conversation in New Tab': '在新标签页打开对话',
    'Pin / Unpin Conversation': '置顶或取消置顶对话',
    'Enter always submits. This adds a second shortcut.': 'Enter 键始终发送。此设置可添加一个快捷键。',
    'Chat': '聊天',
    'Chat Layout': '聊天布局',
    'Accessibility': '无障碍',
    'Contrast': '对比度',
    'Strong': '高对比度',
    'Font': '字体',
    'Appears larger on mobile': '在手机上显示得更大',
    'Preset': '预设',
    'Default Light': '默认浅色',
    'Default Dark': '默认深色',
    'Reset to preset': '恢复预设',
    'From a plugin': '来自插件',
    'Background': '背景色',
    'Foreground': '前景色',
    'Accent': '强调色',
    'Code Preview': '代码预览',
    'Small': '小',
    'Normal': '标准',
    'Large': '大',
    'Extra Large': '特大',
    'Browser Subagent': '浏览器子智能体',
    "These allowed domain rules are set by your organization's administrator and cannot be removed.": '这些允许访问的域名由组织管理员设置。',
    'Allow/deny agent browser actuation access to specific URLs.': '允许或拒绝智能体通过浏览器操作指定网址。',
    'Allow/deny agent browser file downloads from specific sites.': '允许或拒绝智能体从指定网站下载文件。',
    'Best of N': '多方案择优',
    'Use full VCS clones for Best of N': '多方案择优使用完整版本库副本',
    "Give each Best of N fork a full clone of your workspace, including its local commit history. Choosing a winner then gives your workspace that fork's state, so the commits it made are kept. Forks take longer to create than the default CitC clone.": '为每个备选方案完整克隆工作区及本地提交历史。选定方案后，工作区会采用该方案的状态并保留其提交。创建方案比使用默认 CitC 克隆耗时更长。',
    'Use full Git clones for Best of N': '多方案择优使用完整 Git 仓库副本',
    'Give each Best of N fork its own clone of your Git repository instead of a copy-on-write overlay. Each fork is then a real repository, so commits it makes are kept when you choose it as the winner. Forks take longer to create, and the wait grows with the size of your repository.': '为每个备选方案完整克隆 Git 仓库。选定方案后会保留它的提交。创建方案耗时更长，等待时间随仓库大小增加。',
    'Labs': '实验功能',
    'Default Customizations': '默认自定义配置',
    'Customize Global Skills': '自定义全局技能',
    'Installed MCP Servers': '已安装的 MCP 服务器',
    'MCP Servers': 'MCP 服务器',
    'Build With Google plugins': 'Build With Google 插件',
    'Browse and enable plugins from the Build With Google catalog.': '浏览并启用 Build With Google 目录中的插件。',
    'Customize': '自定义',
    'Hooks': '钩子',
    'Manage hooks': '管理钩子',
    'Configure hooks that run on agent lifecycle events.': '设置在智能体生命周期事件发生时运行的钩子。',
    'Enable Remote Control': '启用远程控制',
    'Work with local agents from another device.': '从另一台设备操作本地智能体。',
    'Device name': '设备名称',
    'Enter device name...': '输入设备名称…',
    'Loading Remote Control QR code…': '正在加载远程控制二维码…',
    'Show Remote Control QR code': '显示远程控制二维码',
    'Remote Control link': '远程控制链接',
    'These settings can only be changed on the computer running the app, not from a remote session.': '请在运行应用的电脑上修改这些设置。',
    'Notification settings': '通知设置',
    'Keybinding Scheme': '快捷键方案',
    'Customize Shortcuts': '自定义快捷键',
    'Keyboard shortcuts for quick navigation and control.': '使用快捷键快速导航和操作。',
    'Manage your keybinding scheme and customize shortcuts in VS Code.': '管理快捷键方案，并在 VS Code 中自定义快捷键。',
    'Choose between non-colliding VS Code defaults or standalone Antigravity chords.': '选择与 VS Code 兼容的默认快捷键，或使用 Antigravity 的独立组合键。',
    'All active Antigravity shortcuts and user keybinding overrides are managed directly by VS Code.': 'Antigravity 当前快捷键和自定义绑定均由 VS Code 管理。',
    'VS Code keyboard shortcuts': 'VS Code 键盘快捷键',
    'Open Keyboard Shortcuts': '打开键盘快捷键',
    'This shortcut is reserved by browser tabs and may not trigger in Web mode. It works in the Desktop Hub or installed PWA.': '这是浏览器保留的快捷键。可在桌面版或安装后的网页应用中使用。',
    'Press Cmd+Enter to send, Enter for a new line.': '按 Cmd+Enter 发送，按 Enter 换行。',
    'Press Ctrl+Enter to send, Enter for a new line.': '按 Ctrl+Enter 发送，按 Enter 换行。',
    'Press Enter to send, Shift+Enter for a new line.': '按 Enter 发送，按 Shift+Enter 换行。',
    'Recommended': '推荐',
    'Invite a Friend': '邀请朋友',
    'Project required': '需要选择项目',
    'License required': '需要许可证',
    'Select Project': '选择项目',
    'Manage License': '管理许可证',
    'Enterprise Gateway': '企业网关',
    'Authenticated via Enterprise Gateway': '已通过企业网关验证',
    'You cannot sign out from Remote Control. Please sign out on your local application.': '请在本地应用中退出登录。',
    'You are logged in using environment credentials and cannot sign out from the application.': '当前使用环境凭据登录。请在配置凭据的环境中退出登录。',
    'You are logged in using Application Default Credentials (ADC). To log out, undo any changes to ~/.gemini/config/config.json (or unset AGY_ADC_AUTH if launched from terminal) and restart the application.': '当前使用应用默认凭据（ADC）登录。退出前请还原 ~/.gemini/config/config.json 的改动。若从终端启动，请取消设置 AGY_ADC_AUTH。然后重启应用。',
    'By using this app, you agree to its': '使用此应用即表示你同意其',
    'Your plan': '当前订阅方案',
    'Remote Agents Data': '远程智能体数据',
    'Delete all Remote Agents data': '删除远程智能体数据',
    'Permanently delete your remote conversations, projects, scheduled tasks, connected plugins and settings. Data in the desktop app and your Google account are not affected.': '永久删除远程对话、项目、计划任务、已连接的插件和设置。桌面应用和 Google 账号中的数据仍会保留。',
    'Delete All Data': '删除全部数据',
    'Delete All Remote Agents Data?': '要删除全部远程智能体数据吗？',
    "This permanently deletes all of your Remote Agents conversations, projects, scheduled tasks, connected plugins and settings, and stops any running remote agents. It can't be undone. Data in the desktop app and your Google account are not affected, and you can keep using Remote Agents afterwards.": '此操作会永久删除远程对话、项目、计划任务、已连接的插件和设置，并停止正在运行的远程智能体。删除后无法恢复。桌面应用和 Google 账号的数据仍会保留，你也可以继续使用远程智能体。',
    "Couldn't delete your data. Try again.": '删除数据失败，请重试。',
    'App version': '应用版本',
    'Models & Usage': '模型和用量',
    'Refresh quota and credits data': '刷新额度和积分',
    'No quota information available.': '暂无额度信息。',
    'See Activity': '查看使用记录',
    'Get More AI Credits': '获取更多 AI 积分',
    'For Antigravity Business consumption options, see': 'Antigravity Business 的额度使用方式见',
    'Documentation': '文档',
    'Token Usage': 'Token 用量',
    'Danger Zone': '高风险操作',
    'Setup script': '初始化脚本',
    'No resources added yet.': '尚未添加资源。',
    'No folders added yet.': '尚未添加文件夹。',
    'Credentials stay on this machine and are only sent to the domains listed.': '凭据保存在此设备上，仅会发送到列出的域名。',
    'Other credentials stay on this machine.': '其他凭据保存在此设备上。',
    'Credentials are only sent to the domains listed.': '凭据仅会发送到列出的域名。'
  };

  var settingsTranslations = new Map(Object.entries(SETTINGS_ZH).map(function ([source, translated]) {
    return [source.toLowerCase(), translated];
  }));

  function ownTranslation(dictionary, key) {
    return Object.prototype.hasOwnProperty.call(dictionary, key) ? dictionary[key] : null;
  }

  function formatDurationZh(raw) {
    return raw
      .replace(/<1m/gi, '<1分钟')
      .replace(/(\d+)d\b/g, '$1天')
      .replace(/(\d+)h\b/g, '$1小时')
      .replace(/(\d+)m\b/g, '$1分钟')
      .replace(/\s+/g, '');
  }

  var MODEL_MENU_ZH = {
    'Model': '模型',
    'View Usage': '查看用量',
    'View usage details': '查看用量明细',
    'View usage breakdown': '查看用量明细',
    'Model quota': '模型额度',
    'No Model Selected': '未选择模型',
    'Thinking effort': '思考强度',
    'Reasoning effort': '思考强度',
    'Controls how much time and quota the model spends reasoning before responding. Higher effort improves accuracy on hard problems, at the cost of slower responses and higher quota use.': '设置模型回答前用于推理的时间和额度。提高强度有助于处理复杂问题，也会增加耗时和额度消耗。'
  };

  function translateText(text, inSettings, inModelMenu) {
    if (!text) return null;
    var trimmed = text.trim();
    if (!trimmed || trimmed.length > 500) return null;
    var key = trimmed.replace(/\s+/g, ' ');
    var translated = ownTranslation(EXACT_ZH, trimmed) ||
      (inSettings ? settingsTranslations.get(key.toLowerCase()) : null) ||
      (inModelMenu ? ownTranslation(MODEL_MENU_ZH, key) : null);
    if (translated) return text.replace(trimmed, translated);
    var m;
    if (inSettings) {
      var settingsText = translateSettingsDescription(key);
      if (settingsText) return text.replace(trimmed, settingsText);
    }
    if (inModelMenu && (m = key.match(/^Select model, current:\s*(.+)$/i))) {
      return text.replace(trimmed, '切换模型，当前为 ' + m[1]);
    }
    if ((m = trimmed.match(/^(\d+[hd])\s+limit$/i))) return text.replace(trimmed, m[1] + ' 额度');
    if ((m = trimmed.match(/^(\d+)%\s+left$/i))) return text.replace(trimmed, '剩余 ' + m[1] + '%');
    if ((m = trimmed.match(/^Resets in\s+(.+)$/i))) return text.replace(trimmed, formatDurationZh(m[1]) + '后重置');
    if ((m = trimmed.match(/^Settings\s*-\s*(.+)$/))) {
      var sub = EXACT_ZH[m[1].trim()] || m[1].trim();
      return text.replace(trimmed, '设置 - ' + sub);
    }
    if ((m = trimmed.match(/^Updated\s+(\d+[mh])\s+ago$/i))) return text.replace(trimmed, formatDurationZh(m[1]) + '前更新');
    if ((m = trimmed.match(/^Projects\s*\(Archived\)$/i))) return text.replace(trimmed, '项目（已归档）');
    if ((m = trimmed.match(/^Projects(\s*[›>])$/))) return text.replace(trimmed, '项目' + m[1]);
    if ((m = trimmed.match(/^Workspaces(\s*[›>])$/))) return text.replace(trimmed, '工作区' + m[1]);
    return null;
  }

  function translateSettingsDescription(text) {
    var match;
    if ((match = /^Your plan:\s*(.*)$/i.exec(text))) return '当前订阅方案：' + match[1];
    if ((match = /^Project ID:\s*(.*)$/i.exec(text))) return '项目 ID：' + match[1];
    if ((match = /^Available AI credits:\s*(.+)$/i.exec(text))) return '可用 AI 积分：' + match[1];
    if ((match = /^Manage (.+) app settings\.$/i.exec(text))) return '管理 ' + match[1] + ' 应用设置。';
    if ((match = /^When toggled on, (.+?) collects usage data to help Google enhance performance and features\.$/i.exec(text))) {
      return '开启后，' + match[1] + ' 会收集使用情况数据，帮助 Google 改进性能和功能。';
    }
    if ((match = /^Receive product updates, tips, and promotions from (.+?) via email\.$/i.exec(text))) {
      return '通过电子邮件接收 ' + match[1] + ' 的产品更新、使用技巧和优惠。';
    }
    if ((match = /^You can upgrade to (?:an? )?(.+?) plan to receive higher rate limits\.$/i.exec(text))) {
      return '升级到 ' + match[1] + ' 方案可获得更高的使用额度。';
    }
    if (/^When toggled on, .* will use your AI credits to fulfill model requests once you're out of model quota\./i.test(text)) {
      return '开启后会优先使用模型额度。额度用完时，使用 AI 积分继续处理请求。';
    }
    if ((match = /^Low contrast ratio \(([\d.]+:1)\)\. Text may be hard to read\.$/i.exec(text))) {
      return '对比度较低（' + match[1] + '），文字可能难以辨认。';
    }
    if ((match = /^Sign-ins to (.+) are kept in the cloud with your account\.$/i.exec(text))) {
      return match[1] + ' 的登录状态随账号保存在云端。';
    }
    return null;
  }

  function isProtectedFromTranslation(el) {
    return !el || !!el.closest('[id^="agm-"], script, style, svg, textarea, input, ' + PROTECTED_CONTENT);
  }

  function translateHomeGreeting(text) {
    var value = text.trim();
    var match = value.match(/^Welcome back(?:, (.+))?\. Where should we pick up\?$/);
    if (match) return match[1] ? '欢迎回来，' + match[1] + '。今天想从哪里继续？' : '欢迎回来。今天想从哪里继续？';
    if (value === 'Hey there, what should we build today?') return '你好，今天想做点什么？';
    match = value.match(/^Hey (.+), what should we build today\?$/);
    if (match) return '你好，' + match[1] + '。今天想做点什么？';
    match = value.match(/^Good to see you(?:, (.+))?\. What's next\?$/);
    if (match) return match[1] ? '很高兴见到你，' + match[1] + '。接下来做什么？' : '很高兴见到你。接下来做什么？';
    return null;
  }

  function isSettingsText(el) {
    return !!el.closest('.settings-modal-container, [data-agm-settings-sheet]') ||
      !!(state.settings && el.closest('[role="listbox"], [role="menu"], [role="dialog"], [role="alertdialog"], [role="tooltip"]'));
  }

  function localizeSubtree(root) {
    if (!root) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      var val = node.nodeValue;
      if (translatedNodes.get(node) === val || !/[A-Za-z]/.test(val)) continue;
      var parent = node.parentElement;
      if (isProtectedFromTranslation(parent) ||
          parent.closest('[data-testid="conversation-list-sidebar"] :is(a, [data-conversation-id])')) continue;
      var greeting = parent.closest('[data-testid="home-greeting"]');
      var inModelMenu = !!parent.closest(MODEL_MENU + ', [data-testid^="model-selector-effort"]');
      var next = (greeting && translateHomeGreeting(val)) || translateText(val, isSettingsText(parent), inModelMenu);
      if (next) {
        translatedNodes.set(node, next);
        node.nodeValue = next;
      }
    }

    var controls = root.querySelectorAll('[placeholder], [data-placeholder], [aria-label], [title]');
    for (var i = 0; i < controls.length; i++) {
      var control = controls[i];
      // The sidebar label is also the selector used to find it.
      if (control.matches(SIDEBAR_SELECTOR) ||
          control.closest('[id^="agm-"], [data-testid="session-chat-messages"], [data-turn-content], .boqOnegoogleliteOgbOneGoogleBar')) continue;
      var attrs = ['placeholder', 'data-placeholder', 'aria-label', 'title'];
      for (var j = 0; j < attrs.length; j++) {
        var inModelMenu = !!control.closest(MODEL_TRIGGER + ', ' + MODEL_MENU + ', [data-testid^="model-selector-effort"]');
        var translated = translateText(control.getAttribute(attrs[j]), isSettingsText(control), inModelMenu);
        if (translated) control.setAttribute(attrs[j], translated);
      }
    }
  }

  /* =========================================================================
   * 4. Live Quota Reader (Gemini / 其他, 周 / 5h Horizontal Progress Bars)
   * ========================================================================= */
  function readField(obj, prop, getter) {
    if (!obj) return undefined;
    if (obj[prop] !== undefined) return obj[prop];
    if (getter && typeof obj[getter] === 'function') {
      try { return obj[getter](); } catch (e) {}
    }
    return undefined;
  }

  function parseResetMs(resetTime) {
    if (resetTime === null || resetTime === undefined || resetTime === '') return null;
    if (resetTime instanceof Date) {
      var t = resetTime.getTime();
      return isNaN(t) ? null : t;
    }
    if (typeof resetTime === 'bigint') {
      var bn = Number(resetTime);
      return bn > 0 ? (bn > 1e12 ? bn : bn * 1000) : null;
    }
    if (typeof resetTime === 'number') {
      if (isNaN(resetTime) || resetTime <= 0) return null;
      return resetTime > 1e12 ? resetTime : resetTime * 1000;
    }
    if (typeof resetTime === 'string') {
      if (/^\d+$/.test(resetTime.trim())) {
        var ns = Number(resetTime.trim());
        return ns > 0 ? (ns > 1e12 ? ns : ns * 1000) : null;
      }
      var parsed = Date.parse(resetTime);
      return isNaN(parsed) ? null : parsed;
    }
    if (Array.isArray(resetTime) && resetTime.length >= 1) {
      var secArr = Number(resetTime[0]);
      if (!isNaN(secArr) && secArr > 0) return secArr > 1e12 ? secArr : secArr * 1000;
    }
    if (typeof resetTime === 'object') {
      if (resetTime.resetTimeMs !== undefined) return parseResetMs(resetTime.resetTimeMs);
      var sec = resetTime.seconds !== undefined ? Number(resetTime.seconds) : (typeof resetTime.getSeconds === 'function' ? Number(resetTime.getSeconds()) : NaN);
      if (!isNaN(sec) && sec > 0) return sec > 1e12 ? sec : sec * 1000;
    }
    return null;
  }

  function formatCountdownZh(resetMs) {
    if (!resetMs) return '';
    var diff = resetMs - Date.now();
    if (diff <= 60000) return '<1分钟内刷新';
    var totalMins = Math.floor(diff / 60000);
    var days = Math.floor(totalMins / 1440);
    var hours = Math.floor((totalMins % 1440) / 60);
    var mins = totalMins % 60;
    if (days > 0) return '还有 ' + days + '天' + (hours > 0 ? hours + '小时' : '') + ' 刷新';
    if (hours > 0) return '还有 ' + hours + '小时' + (mins > 0 ? mins + '分钟' : '') + ' 刷新';
    return '还有 ' + mins + '分钟 刷新';
  }

  function classifyWindow(bucket) {
    var raw = String(bucket.window || bucket.displayName || bucket.bucketId || '').toLowerCase();
    if (raw.indexOf('week') >= 0 || raw.indexOf('7d') >= 0) return { key: 'weekly', label: '周' };
    if (raw.indexOf('5h') >= 0 || raw.indexOf('5 h') >= 0 || raw.indexOf('five') >= 0) return { key: '5h', label: '5h' };
    var m = raw.match(/(\d+h)/);
    if (m) return { key: m[1], label: m[1] };
    if (raw.indexOf('day') >= 0 || raw.indexOf('daily') >= 0 || raw.indexOf('24h') >= 0) return { key: 'daily', label: '日' };
    return { key: raw || 'other', label: bucket.window || '限' };
  }

  function extractRemainingFraction(bucket) {
    if (!bucket) return null;
    if (bucket.remaining && bucket.remaining.case === 'remainingFraction' && typeof bucket.remaining.value === 'number') {
      return bucket.remaining.value;
    }
    if (typeof bucket.remainingFraction === 'number') return bucket.remainingFraction;
    if (typeof bucket.getRemainingFraction === 'function') {
      try { return bucket.getRemainingFraction(); } catch (e) {}
    }
    return null;
  }

  function normalizeQuotaGroups(rawGroups, rawBuckets) {
    var result = {
      gemini: { weekly: null, short: null, extras: [] },
      other: { weekly: null, short: null, extras: [] },
      updatedAt: Date.now()
    };

    function toPlainBucket(b) {
      if (!b || typeof b !== 'object') return null;
      var rawReset = readField(b, 'resetTimeMs', 'getResetTimeMs');
      if (rawReset === undefined || rawReset === null) {
        rawReset = readField(b, 'resetTime', 'getResetTime');
      }
      return {
        bucketId: readField(b, 'bucketId', 'getBucketId') || '',
        displayName: readField(b, 'displayName', 'getDisplayName') || '',
        window: readField(b, 'window', 'getWindow') || '',
        remaining: b.remaining,
        remainingFraction: readField(b, 'remainingFraction', 'getRemainingFraction'),
        resetTime: rawReset,
        disabled: !!readField(b, 'disabled', 'getDisabled')
      };
    }

    function ingestBucket(catKey, rawB) {
      var b = toPlainBucket(rawB);
      if (!b) return;
      var frac = extractRemainingFraction(b);
      if (frac === null || frac === undefined || isNaN(frac)) return;
      var pct = Math.max(0, Math.min(100, Math.round(frac * 100)));
      var win = classifyWindow(b);
      var item = {
        key: win.key,
        label: win.label,
        pct: pct,
        resetMs: parseResetMs(b.resetTime),
        disabled: !!b.disabled
      };
      var cat = result[catKey];
      if (win.key === 'weekly') {
        if (!cat.weekly || pct < cat.weekly.pct) cat.weekly = item;
      } else if (win.key === '5h' || /^\d+h$/.test(win.key)) {
        if (!cat.short || pct < cat.short.pct) cat.short = item;
      } else {
        cat.extras.push(item);
      }
    }

    if (Array.isArray(rawGroups) && rawGroups.length > 0) {
      for (var i = 0; i < rawGroups.length; i++) {
        var g = rawGroups[i];
        if (!g) continue;
        var gName = String(readField(g, 'displayName', 'getDisplayName') || g.name || '');
        var isGem = /gemini/i.test(gName);
        var buckets = readField(g, 'buckets', 'getBucketsList') || [];
        for (var j = 0; j < buckets.length; j++) {
          var b = toPlainBucket(buckets[j]);
          if (!b) continue;
          var bIsGem = isGem || /gemini/i.test(String(b.displayName) + ' ' + String(b.bucketId));
          ingestBucket(bIsGem ? 'gemini' : 'other', b);
        }
      }
    } else if (Array.isArray(rawBuckets) && rawBuckets.length > 0) {
      for (var k = 0; k < rawBuckets.length; k++) {
        var bk = toPlainBucket(rawBuckets[k]);
        if (!bk) continue;
        var isG = /gemini/i.test(String(bk.displayName) + ' ' + String(bk.bucketId));
        ingestBucket(isG ? 'gemini' : 'other', bk);
      }
    }

    var hasAny = !!(result.gemini.weekly || result.gemini.short || result.gemini.extras.length ||
      result.other.weekly || result.other.short || result.other.extras.length);
    return hasAny ? result : null;
  }

  function parseJspbQuotaResponse(json) {
    try {
      if (!json) return null;
      if (!Array.isArray(json) && typeof json === 'object') {
        var resp = (json.summary && json.summary.response) || json.response || json;
        if (resp && (Array.isArray(resp.groups) || Array.isArray(resp.buckets))) {
          return normalizeQuotaGroups(resp.groups, resp.buckets);
        }
        return null;
      }
      var mp = json;
      if (Array.isArray(mp[0]) && mp.length <= 2 && Array.isArray(mp[0][0])) {
        mp = mp[0];
        if (Array.isArray(mp[0]) && mp.length <= 2 && (Array.isArray(mp[0][0]) || Array.isArray(mp[0][1]))) {
          mp = mp[0];
        }
      }
      function mapBucketArr(arr) {
        if (!Array.isArray(arr)) return null;
        return {
          bucketId: arr[0] || '',
          displayName: arr[1] || '',
          window: arr[2] || '',
          remainingFraction: typeof arr[3] === 'number' ? arr[3] : undefined,
          resetTime: parseResetMs(arr[5]) ? arr[5] : (parseResetMs(arr[4]) ? arr[4] : null),
          description: arr[6] || '',
          disabled: !!arr[7]
        };
      }
      var topBuckets = Array.isArray(mp[0]) ? mp[0].map(mapBucketArr).filter(Boolean) : [];
      var groups = [];
      if (Array.isArray(mp[1])) {
        for (var i = 0; i < mp[1].length; i++) {
          var ga = mp[1][i];
          if (!Array.isArray(ga)) continue;
          groups.push({
            buckets: Array.isArray(ga[0]) ? ga[0].map(mapBucketArr).filter(Boolean) : [],
            displayName: ga[1] || '',
            description: ga[2] || ''
          });
        }
      }
      return normalizeQuotaGroups(groups, topBuckets);
    } catch (e) {
      return null;
    }
  }

  function applyQuotaSnapshot(snap) {
    if (!snap) return;
    state.quotaData = snap;
    try { localStorage.setItem(STORAGE_QUOTA_KEY, JSON.stringify(snap)); } catch (e) {}
    renderQuotaBar();
    if (els.quotaToast && els.quotaToast.classList.contains('agm-show')) {
      renderQuotaDetailCard();
    }
  }

  function loadCachedQuota() {
    try {
      var raw = localStorage.getItem(STORAGE_QUOTA_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.gemini && parsed.other) state.quotaData = parsed;
      }
    } catch (e) {}
  }

  function hookNetworkForQuota() {
    if (window.__agmNetHooked) return;
    window.__agmNetHooked = true;

    if (typeof window.fetch === 'function') {
      var origFetch = window.fetch;
      window.fetch = function (input) {
        var url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        var p = origFetch.apply(this, arguments);
        if (url && (url.indexOf('GetUserQuotaSummary') >= 0 || url.indexOf('RetrieveUserQuotaSummary') >= 0)) {
          p.then(function (resp) {
            try {
              resp.clone().json().then(function (data) {
                var snap = parseJspbQuotaResponse(data);
                if (snap) applyQuotaSnapshot(snap);
              }).catch(function () {});
            } catch (e) {}
          }).catch(function () {});
        }
        return p;
      };
    }

    if (window.XMLHttpRequest && XMLHttpRequest.prototype) {
      var origOpen = XMLHttpRequest.prototype.open;
      var origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        this.__agmUrl = typeof url === 'string' ? url : '';
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        var xhr = this;
        if (xhr.__agmUrl && (xhr.__agmUrl.indexOf('GetUserQuotaSummary') >= 0 || xhr.__agmUrl.indexOf('RetrieveUserQuotaSummary') >= 0)) {
          xhr.addEventListener('load', function () {
            try {
              if (xhr.status >= 200 && xhr.status < 300 && typeof xhr.responseText === 'string') {
                var text = xhr.responseText.replace(/^\)\]\}'\s*/, '');
                var snap = parseJspbQuotaResponse(JSON.parse(text));
                if (snap) applyQuotaSnapshot(snap);
              }
            } catch (e) {}
          });
        }
        return origSend.apply(this, arguments);
      };
    }
  }

  function themePrefToEnum(pref) {
    if (pref === 'light') return THEME_MODE_LIGHT;
    if (pref === 'dark') return THEME_MODE_DARK;
    return THEME_MODE_INHERIT;
  }

  function themeEnumToPref(val) {
    if (val === THEME_MODE_LIGHT) return 'light';
    if (val === THEME_MODE_DARK) return 'dark';
    return 'system';
  }

  function discoverReactServices() {
    if (state.cachedCloudService && state.cachedStore && state.cachedThemeProvider) return true;
    var candidates = [
      document.querySelector('ga-remote-agents > div'),
      document.querySelector('[data-testid="sidebar-split"]'),
      document.querySelector('[data-testid="mobile-layout"]'),
      document.querySelector('ga-remote-agents'),
      document.getElementById('root')
    ];
    for (var c = 0; c < candidates.length; c++) {
      var el = candidates[c];
      if (!el) continue;
      var fiber = reactHostRecord(el, '__reactContainer$') || reactHostRecord(el, '__reactFiber$');
      if (!fiber) continue;
      var root = fiber;
      var steps = 0;
      while (root.return && steps < 260) {
        root = root.return;
        steps++;
      }
      var queue = [root];
      var visited = 0;
      while (queue.length > 0 && visited < 3500) {
        var cur = queue.shift();
        visited++;
        if (!cur) continue;
        var props = cur.memoizedProps;
        if (props && props.value && typeof props.value === 'object') {
          var v = props.value;
          if (!state.cachedStore && v.store && typeof v.store.getState === 'function' && typeof v.store.subscribe === 'function') {
            state.cachedStore = v.store;
          }
          if (!state.cachedCloudService && v.core && v.core.cloudCodeService && typeof v.core.cloudCodeService.retrieveUserQuotaSummary === 'function') {
            state.cachedCloudService = v.core.cloudCodeService;
          }
          if (!state.cachedCloudService && typeof v.retrieveUserQuotaSummary === 'function') {
            state.cachedCloudService = v;
          }
          if (!state.cachedThemeProvider && v.themeModeProvider && typeof v.themeModeProvider.pushUpdate === 'function') {
            state.cachedThemeProvider = v.themeModeProvider;
          }
        }
        if (props && props.store && typeof props.store.getState === 'function' && !state.cachedStore) {
          state.cachedStore = props.store;
        }
        if (state.cachedCloudService && state.cachedStore && state.cachedThemeProvider) break;
        if (cur.child) queue.push(cur.child);
        if (cur.sibling) queue.push(cur.sibling);
      }
      if (state.cachedCloudService && state.cachedStore && state.cachedThemeProvider) break;
    }

    if (state.cachedThemeProvider) {
      if (!state.themeProviderUnsub && typeof state.cachedThemeProvider.onDidChange === 'function') {
        try {
          state.themeProviderUnsub = state.cachedThemeProvider.onDidChange(function (nextVal) {
            if (nextVal === THEME_MODE_LIGHT || nextVal === THEME_MODE_DARK || nextVal === THEME_MODE_INHERIT) {
              writeSavedThemePref(themeEnumToPref(nextVal));
            }
            requestAnimationFrame(function () {
              syncTheme();
              syncAccountTheme();
            });
          });
        } catch (e) {}
      }
      if (state.pendingThemeMode) {
        var pending = state.pendingThemeMode;
        state.pendingThemeMode = null;
        state.appliedSavedTheme = true;
        try { state.cachedThemeProvider.pushUpdate(themePrefToEnum(pending)); } catch (e) {}
      } else if (!state.appliedSavedTheme) {
        state.appliedSavedTheme = true;
        var saved = readSavedThemePref();
        if (saved === 'light' || saved === 'dark' || saved === 'system') {
          var targetEnum = themePrefToEnum(saved);
          try {
            var curEnum = typeof state.cachedThemeProvider.getState === 'function' ? state.cachedThemeProvider.getState() : null;
            if (curEnum !== targetEnum) state.cachedThemeProvider.pushUpdate(targetEnum);
          } catch (e) {}
        }
      }
    }
    if (state.cachedStore && !state.reduxUnsub) {
      readQuotaFromRedux();
      try {
        state.reduxUnsub = state.cachedStore.subscribe(function () { readQuotaFromRedux(); });
      } catch (e) {}
    }
    return !!(state.cachedCloudService || state.cachedStore || state.cachedThemeProvider);
  }

  function readQuotaFromRedux() {
    if (!state.cachedStore) return false;
    try {
      var st = state.cachedStore.getState();
      var queries = st && st.modelQuotaApi && st.modelQuotaApi.queries;
      if (!queries) return false;
      var qKeys = Object.keys(queries);
      for (var i = 0; i < qKeys.length; i++) {
        var entry = queries[qKeys[i]];
        if (entry && entry.data && Array.isArray(entry.data.groups) && entry.data.groups.length > 0) {
          var snap = normalizeQuotaGroups(entry.data.groups, entry.data.buckets);
          if (snap) {
            applyQuotaSnapshot(snap);
            return true;
          }
        }
      }
    } catch (e) {}
    return false;
  }

  function fetchLiveQuota(force) {
    var now = Date.now();
    if (!force && now - state.lastQuotaFetchMs < 25000) return;
    discoverReactServices();
    if (readQuotaFromRedux() && !force) {
      state.lastQuotaFetchMs = now;
      return;
    }
    if (!state.cachedCloudService || typeof state.cachedCloudService.retrieveUserQuotaSummary !== 'function') {
      return;
    }
    state.lastQuotaFetchMs = now;
    state.quotaLoading = true;
    if (els.quotaBar) els.quotaBar.classList.add('agm-loading');

    Promise.resolve()
      .then(function () { return state.cachedCloudService.retrieveUserQuotaSummary(!!force); })
      .then(function (res) {
        var body = readField(res, 'response', 'getResponse') || readField(res, 'summary', 'getSummary') || res;
        if (body && readField(body, 'response', 'getResponse')) {
          body = readField(body, 'response', 'getResponse');
        }
        if (body) {
          var snap = normalizeQuotaGroups(
            readField(body, 'groups', 'getGroupsList'),
            readField(body, 'buckets', 'getBucketsList')
          );
          if (snap) applyQuotaSnapshot(snap);
        }
      })
      .catch(function () {})
      .finally(function () {
        state.quotaLoading = false;
        if (els.quotaBar) els.quotaBar.classList.remove('agm-loading');
        if (els.quotaToast && els.quotaToast.classList.contains('agm-show')) {
          renderQuotaDetailCard();
        }
      });
  }

  function barColorForPct(pct) {
    if (pct >= 50) return '#4caf50';
    if (pct >= 20) return '#fbbc04';
    return '#f28b82';
  }

  function buildQuotaBucketNode(bucket) {
    var item = document.createElement('span');
    item.className = 'agm-q-item';

    var w = document.createElement('span');
    w.className = 'agm-q-w';
    w.textContent = bucket.label;
    item.appendChild(w);

    var track = document.createElement('span');
    track.className = 'agm-q-track';
    var fill = document.createElement('span');
    fill.className = 'agm-q-fill';
    fill.style.width = bucket.pct + '%';
    fill.style.backgroundColor = bucket.disabled ? '#757575' : barColorForPct(bucket.pct);
    track.appendChild(fill);
    item.appendChild(track);

    var pct = document.createElement('span');
    pct.className = 'agm-q-pct';
    pct.textContent = bucket.pct + '%';
    item.appendChild(pct);
    return item;
  }

  function buildQuotaGroupNode(nameText, nameClass, catData) {
    var group = document.createElement('div');
    group.className = 'agm-q-group';

    var label = document.createElement('span');
    label.className = 'agm-q-gname ' + nameClass;
    label.textContent = nameText;
    group.appendChild(label);

    var items = [];
    if (catData && catData.weekly) items.push(catData.weekly);
    if (catData && catData.short) items.push(catData.short);
    if (items.length === 0 && catData && catData.extras && catData.extras.length > 0) {
      items.push(catData.extras[0]);
    }

    if (items.length === 0) {
      group.classList.add('agm-q-compact');
      var empty = document.createElement('span');
      empty.className = 'agm-q-empty';
      empty.textContent = state.quotaData ? '--' : '获取中';
      group.appendChild(empty);
    } else {
      for (var i = 0; i < items.length; i++) {
        group.appendChild(buildQuotaBucketNode(items[i]));
      }
    }
    return group;
  }

  function quotaRenderSignature(gData, oData) {
    function sigCat(c) {
      if (!c) return state.quotaData ? 'none' : 'loading';
      var parts = [];
      if (c.weekly) parts.push('w:' + c.weekly.label + ':' + c.weekly.pct + ':' + (c.weekly.disabled ? 1 : 0));
      if (c.short) parts.push('s:' + c.short.label + ':' + c.short.pct + ':' + (c.short.disabled ? 1 : 0));
      if (parts.length === 0 && c.extras && c.extras.length) {
        parts.push('e:' + c.extras[0].label + ':' + c.extras[0].pct + ':' + (c.extras[0].disabled ? 1 : 0));
      }
      return parts.join(',') || 'empty';
    }
    return sigCat(gData) + '|' + sigCat(oData);
  }

  function renderQuotaBar() {
    if (!els.quotaBar) return;
    var gData = state.quotaData ? state.quotaData.gemini : null;
    var oData = state.quotaData ? state.quotaData.other : null;
    var sig = quotaRenderSignature(gData, oData);
    if (sig === state.lastQuotaRenderSig && els.quotaBar.childNodes.length > 0) return;
    state.lastQuotaRenderSig = sig;
    while (els.quotaBar.firstChild) els.quotaBar.removeChild(els.quotaBar.firstChild);
    els.quotaBar.appendChild(buildQuotaGroupNode('Gemini', 'agm-q-gname-gemini', gData));
    var div = document.createElement('span');
    div.className = 'agm-q-div';
    els.quotaBar.appendChild(div);
    els.quotaBar.appendChild(buildQuotaGroupNode('其他', 'agm-q-gname-other', oData));
  }

  function renderQuotaDetailCard() {
    if (!els.quotaToast) return;
    while (els.quotaToast.firstChild) els.quotaToast.removeChild(els.quotaToast.firstChild);

    var hdr = document.createElement('div');
    hdr.className = 'agm-qt-hdr';
    var ttl = document.createElement('span');
    ttl.className = 'agm-qt-title';
    ttl.textContent = '模型额度刷新倒计时';
    var st = document.createElement('span');
    st.className = 'agm-qt-status';
    st.textContent = state.quotaLoading ? '刷新中…' : '点此收起';
    hdr.appendChild(ttl);
    hdr.appendChild(st);
    els.quotaToast.appendChild(hdr);

    function addSection(title, nameClass, cat) {
      var sec = document.createElement('div');
      sec.className = 'agm-qt-sec';
      var secName = document.createElement('div');
      secName.className = 'agm-qt-sec-name ' + nameClass;
      secName.textContent = title;
      sec.appendChild(secName);

      var items = [];
      if (cat && cat.weekly) items.push({ winName: '周额度', b: cat.weekly });
      if (cat && cat.short) items.push({ winName: cat.short.label + ' 额度', b: cat.short });
      if (items.length === 0 && cat && cat.extras && cat.extras.length > 0) {
        items.push({ winName: cat.extras[0].label + ' 额度', b: cat.extras[0] });
      }

      if (items.length === 0) {
        var emptyRow = document.createElement('div');
        emptyRow.className = 'agm-qt-row';
        emptyRow.textContent = '暂无额度数据';
        emptyRow.style.color = 'var(--agm-muted)';
        sec.appendChild(emptyRow);
      } else {
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          var row = document.createElement('div');
          row.className = 'agm-qt-row';

          var wn = document.createElement('span');
          wn.className = 'agm-qt-win';
          wn.textContent = it.winName;
          row.appendChild(wn);

          var bar = document.createElement('span');
          bar.className = 'agm-qt-bar';
          var fill = document.createElement('span');
          fill.className = 'agm-q-fill';
          fill.style.width = it.b.pct + '%';
          fill.style.backgroundColor = it.b.disabled ? '#757575' : barColorForPct(it.b.pct);
          bar.appendChild(fill);
          row.appendChild(bar);

          var pct = document.createElement('span');
          pct.className = 'agm-qt-pct';
          pct.textContent = it.b.pct + '%';
          row.appendChild(pct);

          var rst = document.createElement('span');
          rst.className = 'agm-qt-reset';
          var cd = formatCountdownZh(it.b.resetMs);
          rst.textContent = cd || (it.b.pct >= 100 ? '满额未消耗' : '刷新时间同步中');
          row.appendChild(rst);

          sec.appendChild(row);
        }
      }
      els.quotaToast.appendChild(sec);
    }

    if (state.quotaData) {
      addSection('Gemini', 'agm-q-gname-gemini', state.quotaData.gemini);
      addSection('其他模型', 'agm-q-gname-other', state.quotaData.other);
    } else {
      var hint = document.createElement('div');
      hint.style.color = 'var(--agm-muted)';
      hint.textContent = '正在获取额度与刷新倒计时…（如暂未返回，可在侧边栏底部打开「设置 → 模型与额度」同步）';
      els.quotaToast.appendChild(hint);
    }
  }

  function hideQuotaDetailToast() {
    if (!els.quotaToast) return;
    els.quotaToast.classList.remove('agm-show');
    if (state.quotaToastTimer) {
      clearTimeout(state.quotaToastTimer);
      state.quotaToastTimer = null;
    }
  }

  function showQuotaDetailToast() {
    if (!els.quotaToast) return;
    renderQuotaDetailCard();
    if (els.quotaBar && els.quotaBar.classList.contains('agm-mounted')) {
      var r = els.quotaBar.getBoundingClientRect();
      var vh = state.viewportHeight || window.innerHeight;
      var bottomPx = Math.max(64, Math.min(vh - 140, Math.round(vh - r.top + 8)));
      els.quotaToast.style.setProperty('--agm-quota-toast-bottom', bottomPx + 'px');
    }
    els.quotaToast.classList.add('agm-show');
    if (state.quotaToastTimer) clearTimeout(state.quotaToastTimer);
    state.quotaToastTimer = setTimeout(function () {
      hideQuotaDetailToast();
    }, 7000);
  }

  function toggleQuotaDetailToast() {
    if (!els.quotaToast) return;
    if (els.quotaToast.classList.contains('agm-show')) {
      hideQuotaDetailToast();
      return;
    }
    fetchLiveQuota(true);
    showQuotaDetailToast();
  }

  /* =========================================================================
   * 5. Floating Capsule Header, More Menu, Aux Header, Composer Quota Bar & Scrim
   * ========================================================================= */
  function setMoreMenuOpen(open) {
    state.moreMenuOpen = !!open;
    if (els.moreMenu) els.moreMenu.classList.toggle('agm-open', state.moreMenuOpen);
    if (els.moreBtn) els.moreBtn.setAttribute('aria-expanded', String(state.moreMenuOpen));
  }

  function nativeAuxToggle() {
    return document.querySelector('[data-testid="toggle-aux-sidebar"]');
  }

  function toggleAuxPane() {
    setMoreMenuOpen(false);
    var btn = nativeAuxToggle();
    if (btn) {
      btn.click();
      requestAnimationFrame(syncAuxPane);
    }
  }

  function syncAuxPane() {
    var openNode = document.querySelector('[data-testid="aux-pane-split"] :is([data-side-panel-open="true"], [data-aux-pane-open="true"])');
    var toggle = nativeAuxToggle();
    var isOpen = !!(openNode || (toggle && toggle.getAttribute('aria-expanded') === 'true'));
    state.auxPaneOpen = isOpen;
    document.documentElement.classList.toggle('agm-aux-open', isOpen);
    if (els.auxMenuItem) {
      els.auxMenuItem.hidden = !toggle;
      if (els.auxMenuLabel) els.auxMenuLabel.textContent = isOpen ? '收起侧边面板' : '展开侧边面板';
    }
  }

  function syncQuotaBarMount() {
    if (!els.quotaBar) return;
    var inputBox = document.querySelector('[data-testid="agent-input-box"]');
    if (!inputBox || !inputBox.isConnected) {
      els.quotaBar.classList.remove('agm-mounted');
      if (els.quotaBar.parentElement !== document.body && document.body) {
        document.body.appendChild(els.quotaBar);
      }
      return;
    }
    // Mount inside .surface-composer right BEFORE .surface-composer-card so the optional
    // HomeView project picker ("No Project") sits cleanly ABOVE the quota bar with zero gap.
    var composer = inputBox.querySelector('.surface-composer');
    var composerCard = composer && composer.querySelector(':scope > .surface-composer-card');
    var targetParent;
    var anchor;
    if (composer && composerCard) {
      targetParent = composer;
      anchor = composerCard;
    } else {
      var boxBorder = parseFloat(getComputedStyle(inputBox).borderTopWidth || '0');
      targetParent = boxBorder > 0 && inputBox.parentElement ? inputBox.parentElement : inputBox;
      anchor = targetParent === inputBox ? inputBox.firstChild : inputBox;
    }
    if (els.quotaBar.parentElement !== targetParent || (anchor && els.quotaBar.nextSibling !== anchor && els.quotaBar !== anchor)) {
      targetParent.insertBefore(els.quotaBar, anchor);
    }
    els.quotaBar.classList.add('agm-mounted');
  }

  function ensureCustomElements() {
    if (!document.body) return;
    if (els.quotaBar) {
      [els.quotaToast, els.topbar, els.moreMenu, els.auxHeader, els.scrim].forEach(function (el) {
        if (el && !el.isConnected) document.body.appendChild(el);
      });
      syncQuotaBarMount();
      return;
    }

    var quotaBar = document.createElement('div');
    quotaBar.id = 'agm-quota-bar';
    quotaBar.className = 'no-focus-agent-input';
    quotaBar.setAttribute('role', 'button');
    quotaBar.setAttribute('aria-label', '查看模型额度');
    quotaBar.addEventListener('pointerdown', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      guardModelFocus(500);
    });
    quotaBar.addEventListener('mousedown', function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      if (ev && ev.stopPropagation) ev.stopPropagation();
      guardModelFocus(500);
    });
    quotaBar.addEventListener('click', function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      guardModelFocus(500);
      toggleQuotaDetailToast();
    });
    document.body.appendChild(quotaBar);
    els.quotaBar = quotaBar;

    var quotaToast = document.createElement('div');
    quotaToast.id = 'agm-quota-toast';
    quotaToast.className = 'no-focus-agent-input';
    quotaToast.addEventListener('pointerdown', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      guardModelFocus(550);
    });
    quotaToast.addEventListener('mousedown', function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      if (ev && ev.stopPropagation) ev.stopPropagation();
      guardModelFocus(550);
    });
    quotaToast.addEventListener('click', function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      state.quotaDismissBlockUntil = Date.now() + 450;
      guardModelFocus(550);
      hideQuotaDetailToast();
    });
    document.body.appendChild(quotaToast);
    els.quotaToast = quotaToast;
    document.addEventListener('pointerdown', function (ev) {
      var t = ev.target;
      if (els.quotaToast && els.quotaToast.classList.contains('agm-show')) {
        if (!t || (!els.quotaToast.contains(t) && !els.quotaBar.contains(t))) {
          state.quotaDismissBlockUntil = Date.now() + 450;
          guardModelFocus(550);
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          hideQuotaDetailToast();
        }
      }
    }, true);
    document.addEventListener('mousedown', function (ev) {
      if (Date.now() < state.quotaDismissBlockUntil) {
        var t = ev.target;
        if (!t || !els.quotaBar || !els.quotaBar.contains(t)) {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          guardModelFocus(450);
        }
      }
    }, true);
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (Date.now() < state.quotaDismissBlockUntil) {
        if (!t || !els.quotaBar || !els.quotaBar.contains(t)) {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          guardModelFocus(450);
          return;
        }
      }
      if (els.quotaToast && els.quotaToast.classList.contains('agm-show')) {
        if (!t || (!els.quotaToast.contains(t) && !els.quotaBar.contains(t))) {
          ev.preventDefault();
          ev.stopPropagation();
          guardModelFocus(500);
          hideQuotaDetailToast();
        }
      }
      if (state.moreMenuOpen && els.moreMenu) {
        if (!t || (!els.moreMenu.contains(t) && (!els.moreBtn || !els.moreBtn.contains(t)))) setMoreMenuOpen(false);
      }
    }, true);

    /* Minimal floating capsule topbar (ChatGPT-style: left menu pill + right [Compose | ⋮] pill, no center title!) */
    var topbar = document.createElement('div');
    topbar.id = 'agm-topbar';

    var menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'agm-pill-btn';
    menuBtn.setAttribute('aria-label', '打开侧边栏');
    menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn.appendChild(makeSvg(19, [
      { tag: 'line', x1: '4', y1: '9', x2: '20', y2: '9' },
      { tag: 'line', x1: '4', y1: '15', x2: '15', y2: '15' }
    ]));
    menuBtn.addEventListener('click', function () {
      setMoreMenuOpen(false);
      setDrawerOpen(!state.drawerOpen);
    });
    topbar.appendChild(menuBtn);
    els.menuBtn = menuBtn;

    var rightPill = document.createElement('div');
    rightPill.className = 'agm-pill-group';

    var newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.setAttribute('aria-label', '新建对话');
    newBtn.appendChild(makeSvg(18, [
      { d: 'M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6' },
      { d: 'M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z' }
    ]));
    newBtn.addEventListener('click', function () {
      setMoreMenuOpen(false);
      triggerNewConversation();
    });
    rightPill.appendChild(newBtn);
    els.newBtn = newBtn;

    var moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.setAttribute('aria-label', '更多操作');
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.setAttribute('aria-expanded', 'false');
    moreBtn.appendChild(makeSvg(18, [
      { tag: 'circle', cx: '12', cy: '5.5', r: '1.35', fill: 'currentColor', stroke: 'none' },
      { tag: 'circle', cx: '12', cy: '12', r: '1.35', fill: 'currentColor', stroke: 'none' },
      { tag: 'circle', cx: '12', cy: '18.5', r: '1.35', fill: 'currentColor', stroke: 'none' }
    ]));
    moreBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      syncAuxPane();
      updateThemeMenuLabel();
      setMoreMenuOpen(!state.moreMenuOpen);
    });
    rightPill.appendChild(moreBtn);
    els.moreBtn = moreBtn;

    topbar.appendChild(rightPill);
    document.body.appendChild(topbar);
    els.topbar = topbar;

    /* Three-dot popover menu: Search, Aux Side Panel toggle, Quick Light/Dark theme switch */
    var moreMenu = document.createElement('div');
    moreMenu.id = 'agm-more-menu';
    moreMenu.setAttribute('role', 'menu');

    function addMenuItem(svgPaths, labelText, onClick) {
      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'agm-more-item';
      item.setAttribute('role', 'menuitem');
      item.appendChild(makeSvg(17, svgPaths));
      var span = document.createElement('span');
      span.textContent = labelText;
      item.appendChild(span);
      item.addEventListener('click', onClick);
      moreMenu.appendChild(item);
      return { item: item, label: span };
    }

    addMenuItem([
      { tag: 'circle', cx: '11', cy: '11', r: '7' },
      { tag: 'line', x1: '21', y1: '21', x2: '16.65', y2: '16.65' }
    ], '搜索对话', function () {
      setMoreMenuOpen(false);
      triggerSearch();
    });

    var auxEntry = addMenuItem([
      { tag: 'rect', x: '3', y: '4', width: '18', height: '16', rx: '2' },
      { tag: 'line', x1: '14', y1: '4', x2: '14', y2: '20' }
    ], '展开侧边面板', toggleAuxPane);
    auxEntry.item.hidden = true;
    els.auxMenuItem = auxEntry.item;
    els.auxMenuLabel = auxEntry.label;

    var themeEntry = addMenuItem([
      { tag: 'circle', cx: '12', cy: '12', r: '4' },
      { d: 'M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41' }
    ], '切换浅色主题', function () {
      setMoreMenuOpen(false);
      toggleThemeMode();
    });
    els.themeMenuItem = themeEntry.item;
    els.themeMenuLabel = themeEntry.label;

    document.body.appendChild(moreMenu);
    els.moreMenu = moreMenu;

    /* Fullscreen mobile header shown while Aux Side Panel overlay is open */
    var auxHeader = document.createElement('div');
    auxHeader.id = 'agm-aux-header';
    var auxBack = document.createElement('button');
    auxBack.type = 'button';
    auxBack.className = 'agm-icon-btn';
    auxBack.setAttribute('aria-label', '返回对话');
    auxBack.appendChild(makeSvg(20, [{ d: 'M19 12H5m7-7-7 7 7 7' }]));
    auxBack.addEventListener('click', toggleAuxPane);
    var auxTitle = document.createElement('span');
    auxTitle.className = 'agm-aux-title';
    auxTitle.textContent = '侧边面板';
    auxHeader.append(auxBack, auxTitle);
    document.body.appendChild(auxHeader);
    els.auxHeader = auxHeader;

    var scrim = document.createElement('div');
    scrim.id = 'agm-drawer-scrim';
    scrim.addEventListener('click', function () { setDrawerOpen(false); });
    document.body.appendChild(scrim);
    els.scrim = scrim;

    renderQuotaBar();
    syncQuotaBarMount();
    updateThemeMenuLabel();
  }

  function triggerSearch() {
    setDrawerOpen(false);
    var sb = document.querySelector('[data-testid="sidebar-search-button"], [data-testid="mobile-search-conversations"]');
    if (sb) { sb.click(); return; }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true }));
  }

  function triggerNewConversation() {
    setDrawerOpen(false);
    var btn = document.querySelector('[data-testid="new-conversation-button"], [data-testid="app-icon-new-conversation-button"]');
    if (btn) {
      btn.click();
    } else {
      var back = document.querySelector('[data-testid="mobile-back-to-home"]');
      if (back) back.click();
    }
    setTimeout(function () {
      var ed = document.querySelector('[contenteditable="true"], textarea');
      if (ed && typeof ed.focus === 'function') ed.focus();
    }, 180);
  }

  function ensureDesktopSidebarMounted(opening) {
    if (state.mode !== 'desktop-sidebar') return;
    var nav = document.querySelector(SIDEBAR_SELECTOR);
    if (!nav) state.sidebar = null;
    var toggle = document.querySelector('[data-testid="sidebar-toggle"]');
    var wrapper = nav && nav.closest('[role="dialog"][aria-hidden="true"]');
    var storeState = state.cachedStore && state.cachedStore.getState();
    var slice = storeState && storeState.sideBar;
    if (toggle && (opening || !state.triedAutoExpandSidebar) && (!nav || wrapper || (slice && slice.isOpen === false))) {
      state.triedAutoExpandSidebar = true;
      toggle.click();
    }
    if (!nav || nav === state.sidebar) return;

    state.sidebar = nav;
    nav.inert = !state.drawerOpen;
    nav.id = nav.id || 'antigravity-conversation-drawer';
    els.menuBtn.setAttribute('aria-controls', nav.id);
    for (var parent = nav.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      var style = getComputedStyle(parent);
      if (style.position === 'fixed' && !parent.matches('[role="dialog"]')) {
        parent.classList.add('agm-sidebar-fixed-parent');
      }
      if (style.zIndex !== 'auto' || style.isolation === 'isolate' || style.transform !== 'none' ||
          style.clipPath !== 'none' || style.contain !== 'none' || style.filter !== 'none' ||
          (style.backdropFilter && style.backdropFilter !== 'none') || style.perspective !== 'none' ||
          style.willChange !== 'auto' || style.mixBlendMode !== 'normal' || style.opacity !== '1') {
        parent.classList.add('agm-sidebar-context');
      }
    }
  }

  function syncSidebarControls() {
    if (!state.sidebar) return;
    var gearButton = state.sidebar.querySelector('[data-testid="settings-button"]');
    if (gearButton) syncSidebarFooter(gearButton);

    var actions = state.sidebar.querySelectorAll('[data-testid="new-conversation-button"], [data-testid="sidebar-navigation-items"] :is(a, button), :scope > :is(a, button), :scope > div > :is(a, button)');
    actions.forEach(function (action) {
      if (action.closest('.agm-sidebar-footer, [data-testid="conversation-list-sidebar"]')) return;
      var label = action.querySelector('.truncate') || action;
      var txt = (label.textContent || '').trim();
      var shouldCenter = action.matches('[data-testid="new-conversation-button"]') ||
        !!action.closest('[data-testid="sidebar-navigation-items"]') ||
        /^(New Conversation|新建对话|Customizations|自定义配置|Remote Control|远程控制|Automations|自动化|Feeds|动态|Plugins|插件)$/.test(txt);
      action.classList.toggle('agm-sidebar-centered-action', shouldCenter);
    });
  }

  function syncSidebarFooter(nativeGear) {
    var footer = state.sidebar.lastElementChild;
    if (!footer || !footer.contains(nativeGear) || footer === nativeGear) return;
    if (els.footerRow && els.footerRow.parentElement === footer) return;
    footer.classList.add('agm-sidebar-footer');
    if (nativeGear.parentElement !== footer) nativeGear.parentElement.classList.add('agm-sidebar-settings-slot');

    var row = document.createElement('div');
    row.id = 'agm-sidebar-footer-row';
    row.className = 'agm-sidebar-footer-row';
    var gear = document.createElement('button');
    gear.type = 'button';
    gear.setAttribute('aria-label', '设置');
    var gearIcon = makeSvg(22, [
      { tag: 'circle', cx: '12', cy: '12', r: '3' },
      { d: 'M9.8 2h4.4l.5 2.8 2.1 1.2 2.7-1 2.2 3.8-2.2 1.9v2.6l2.2 1.9-2.2 3.8-2.7-1-2.1 1.2-.5 2.8H9.8l-.5-2.8-2.1-1.2-2.7 1-2.2-3.8 2.2-1.9v-2.6L2.3 8.8 4.5 5l2.7 1 2.1-1.2.5-2.8Z' }
    ]);
    gearIcon.setAttribute('class', 'agm-footer-icon');
    gearIcon.setAttribute('aria-hidden', 'true');
    gear.appendChild(gearIcon);
    gear.addEventListener('click', function () {
      var button = footer.querySelector('[data-testid="settings-button"]');
      if (button) button.click();
    });

    var avatar = document.createElement('button');
    avatar.type = 'button';
    avatar.className = 'agm-footer-avatar';
    avatar.setAttribute('aria-label', '切换账号');
    avatar.setAttribute('aria-haspopup', 'dialog');
    avatar.hidden = true;
    var image = document.createElement('img');
    image.className = 'agm-avatar-photo';
    image.alt = '';
    image.referrerPolicy = 'no-referrer';
    image.hidden = true;
    var ringImage = document.createElement('img');
    ringImage.className = 'agm-avatar-ring';
    ringImage.alt = '';
    ringImage.referrerPolicy = 'no-referrer';
    ringImage.hidden = true;
    var ringSvgHost = document.createElement('span');
    ringSvgHost.className = 'agm-avatar-ring-svg';
    ringSvgHost.setAttribute('aria-hidden', 'true');
    ringSvgHost.hidden = true;
    var avatarIcon = makeSvg(22, [
      { tag: 'circle', cx: '12', cy: '8', r: '3.5' },
      { d: 'M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1' }
    ]);
    avatarIcon.setAttribute('class', 'agm-footer-icon');
    avatarIcon.setAttribute('aria-hidden', 'true');
    avatar.append(image, ringImage, ringSvgHost, avatarIcon);
    image.addEventListener('load', function () {
      image.hidden = false;
      avatarIcon.setAttribute('hidden', '');
    });
    image.addEventListener('error', function () {
      if (image.referrerPolicy === 'no-referrer' && image.getAttribute('src')) {
        image.referrerPolicy = '';
        image.src = image.getAttribute('src');
        return;
      }
      image.hidden = true;
      avatarIcon.removeAttribute('hidden');
    });
    ringImage.addEventListener('load', function () {
      ringImage.hidden = false;
      avatar.classList.add('agm-has-ring');
    });
    ringImage.addEventListener('error', function () {
      ringImage.hidden = true;
      if (ringSvgHost.hidden) avatar.classList.remove('agm-has-ring');
    });
    avatar.addEventListener('click', function () {
      var trigger = nativeAccountTrigger();
      if (!trigger) return;
      syncAccountTheme();
      trigger.click();
      requestAnimationFrame(syncAccountControl);
    });
    row.append(gear, avatar);
    footer.appendChild(row);
    els.footerRow = row;
    els.accountAvatar = avatar;
    els.accountImage = image;
    els.accountRingImage = ringImage;
    els.accountRingSvgHost = ringSvgHost;
    els.accountFallbackIcon = avatarIcon;
  }

  function googleBarService() {
    var registry = window.gbar_;
    return registry && typeof registry.be === 'function' ? registry.be('dd') : null;
  }

  function googleAccountPanel(service) {
    var account = service && typeof service.o === 'function' && service.o('account');
    return account && account.j;
  }

  function syncAccountTheme() {
    var dark = document.documentElement.getAttribute('data-agm-theme') === 'dark';
    // Google owns the cross-origin chooser. Ask its host service to apply its supported theme.
    try {
      var service = googleBarService();
      if (service && typeof service.Ba === 'function' && typeof service.Xa === 'function' && service.Ba() !== dark) {
        service.Xa(dark);
      }
      var panel = googleAccountPanel(service);
      var surface = panel && typeof panel.H === 'function' && panel.H();
      if (surface instanceof Element) surface.classList.add('agm-account-panel');
    } catch (e) { /* The account widget can finish loading after the app. */ }
  }

  function isAccountChooserOpen(bar) {
    bar = bar || document.querySelector(ACCOUNT_BAR_SELECTOR);
    if (!bar) return false;
    var trigger = nativeAccountTrigger(bar);
    if (trigger && trigger.getAttribute('aria-expanded') === 'true') return true;
    var frames = bar.querySelectorAll('iframe[name="account"], iframe[src*="ogs.google.com/u/"], [role="dialog"]');
    for (var i = 0; i < frames.length; i++) {
      var f = frames[i];
      if (f.getAttribute('aria-hidden') === 'true') continue;
      var host = f.parentElement || f;
      var hs = getComputedStyle(host);
      var r = f.getBoundingClientRect();
      if (hs.visibility !== 'hidden' && r.width > 40 && r.height > 40) return true;
    }
    return false;
  }

  function closeAccountChooser() {
    try {
      var panel = googleAccountPanel(googleBarService());
      if (panel && typeof panel.isVisible === 'function' && panel.isVisible() && typeof panel.M === 'function') {
        panel.M(false);
        if (state.drawerOpen && els.accountAvatar && !els.accountAvatar.hidden) els.accountAvatar.focus({ preventScroll: true });
        return true;
      }
    } catch (e) { /* The normal widget trigger is a fallback. */ }
    var bar = document.querySelector(ACCOUNT_BAR_SELECTOR);
    var trigger = nativeAccountTrigger(bar);
    if (trigger && isAccountChooserOpen(bar)) {
      trigger.click();
      trigger.blur();
      return true;
    }
    return false;
  }

  function nativeAccountTrigger(bar) {
    bar = bar || document.querySelector(ACCOUNT_BAR_SELECTOR);
    if (!bar) return null;
    var control = 'a[href], button, [role="button"]';
    return bar.querySelector('[data-ogsr-up] :is(' + control + '):has(img), [data-ogsr-up]:is(' + control + '), :is(' + control + '):has(img.gbii)') ||
      bar.querySelector('[data-ogsr-up] :is(' + control + ')');
  }

  function extractAvatarAssets(trigger, bar) {
    var result = { photoUrl: '', ringUrl: '', ringSvg: null, photoImg: null };
    if (!trigger) return result;
    var scope = trigger.closest('[data-ogsr-up]') || bar || trigger;

    function firstUrl(img) {
      if (!img) return '';
      var u = img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || '';
      if (!u && img.getAttribute('srcset')) {
        u = img.getAttribute('srcset').split(',')[0].trim().split(/\s+/)[0] || '';
      }
      return u;
    }

    var photoSelector = 'img.gbii, img[src*="googleusercontent.com"], img[src*="ggpht.com"], img[srcset*="googleusercontent.com"], img[data-src*="googleusercontent.com"]';
    var photoImg = trigger.querySelector(photoSelector) || (scope !== trigger ? scope.querySelector(photoSelector) : null);
    var allImgs = Array.from(trigger.querySelectorAll('img'));
    if (!photoImg) {
      for (var j = allImgs.length - 1; j >= 0; j--) {
        var candUrl = firstUrl(allImgs[j]);
        if (candUrl && !/gstatic\.com\/images\/branding|googleone|\/ring|badge|data:image\/svg/i.test(candUrl)) {
          photoImg = allImgs[j];
          break;
        }
      }
    }
    if (photoImg) {
      result.photoImg = photoImg;
      result.photoUrl = firstUrl(photoImg);
    }

    // Fallback: CSS background-image on .gbii / .gb_4 / styled avatar spans
    if (!result.photoUrl) {
      var bgNodes = scope.querySelectorAll('.gbii, .gb_4, [style*="background-image"]');
      for (var i = 0; i < bgNodes.length; i++) {
        var bg = bgNodes[i].style.backgroundImage || getComputedStyle(bgNodes[i]).backgroundImage || '';
        var m = bg.match(/url\(["']?([^"')]+)["']?\)/i);
        if (m && m[1] && !/branding|googleone|\/ring/i.test(m[1])) {
          result.photoUrl = m[1];
          break;
        }
      }
    }

    // Optional Google One / AI Pro ring overlay (either a second <img> or a framing <svg>)
    for (var k = 0; k < allImgs.length; k++) {
      if (allImgs[k] === photoImg) continue;
      var rUrl = firstUrl(allImgs[k]);
      if (rUrl && rUrl !== result.photoUrl) {
        result.ringUrl = rUrl;
        break;
      }
    }
    if (!result.ringUrl) {
      var svgs = trigger.querySelectorAll('svg');
      for (var s = 0; s < svgs.length; s++) {
        var vb = (svgs[s].getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
        var wAttr = parseFloat(svgs[s].getAttribute('width') || '0');
        if ((vb.length === 4 && vb[2] >= 32 && vb[2] === vb[3]) || wAttr >= 32) {
          result.ringSvg = svgs[s];
          break;
        }
      }
    }
    return result;
  }

  function syncAccountControl() {
    var bar = document.querySelector(ACCOUNT_BAR_SELECTOR);
    var trigger = bar && nativeAccountTrigger(bar);
    var avatar = els.accountAvatar;
    if (!avatar || !avatar.isConnected || !state.sidebar || !state.sidebar.contains(avatar)) return;
    avatar.hidden = !trigger;
    if (!trigger) return;

    var signIn = trigger.matches('a[href*="/ServiceLogin"]');
    bar.classList.add('agm-account-bridge');
    trigger.classList.add('agm-account-trigger');
    var triggerWrap = trigger.closest('.gb_1d');
    if (triggerWrap && bar.contains(triggerWrap) && !triggerWrap.querySelector('iframe[name="account"]')) {
      triggerWrap.classList.add('agm-account-trigger-wrap');
    }
    trigger.tabIndex = -1;
    ['title', 'data-tooltip', 'data-tooltip-id'].forEach(function (attr) { trigger.removeAttribute(attr); });
    hideDescribedTooltip(trigger, 'agm-account-tooltip');

    var assets = extractAvatarAssets(trigger, bar);
    if (assets.photoImg && !assets.photoImg.__agmLoadBound) {
      assets.photoImg.__agmLoadBound = true;
      assets.photoImg.addEventListener('load', syncAccountControl);
    }

    if (assets.photoUrl) {
      if (els.accountImage.getAttribute('src') !== assets.photoUrl) {
        els.accountImage.referrerPolicy = 'no-referrer';
        els.accountImage.src = assets.photoUrl;
      }
      if (els.accountImage.complete && els.accountImage.naturalWidth > 0) {
        els.accountImage.hidden = false;
        if (els.accountFallbackIcon) els.accountFallbackIcon.setAttribute('hidden', '');
      }
    } else if (els.accountImage.hasAttribute('src')) {
      els.accountImage.removeAttribute('src');
      els.accountImage.hidden = true;
      if (els.accountFallbackIcon) els.accountFallbackIcon.removeAttribute('hidden');
    }

    if (assets.ringUrl && assets.photoUrl) {
      if (els.accountRingImage.getAttribute('src') !== assets.ringUrl) {
        els.accountRingImage.referrerPolicy = 'no-referrer';
        els.accountRingImage.src = assets.ringUrl;
      }
      if (els.accountRingImage.complete && els.accountRingImage.naturalWidth > 0) {
        els.accountRingImage.hidden = false;
        avatar.classList.add('agm-has-ring');
      }
      els.accountRingSvgHost.hidden = true;
    } else if (assets.ringSvg && assets.photoUrl) {
      els.accountRingImage.hidden = true;
      if (els.accountRingSvgHost.__agmSource !== assets.ringSvg) {
        while (els.accountRingSvgHost.firstChild) els.accountRingSvgHost.removeChild(els.accountRingSvgHost.firstChild);
        els.accountRingSvgHost.appendChild(assets.ringSvg.cloneNode(true));
        els.accountRingSvgHost.__agmSource = assets.ringSvg;
      }
      els.accountRingSvgHost.hidden = false;
      avatar.classList.add('agm-has-ring');
    } else {
      els.accountRingImage.hidden = true;
      els.accountRingSvgHost.hidden = true;
      avatar.classList.remove('agm-has-ring');
    }

    if (signIn) avatar.removeAttribute('aria-haspopup');
    else if (!avatar.hasAttribute('aria-haspopup')) avatar.setAttribute('aria-haspopup', 'dialog');
    var label = signIn ? '登录 Google 账号' : '切换账号';
    if (avatar.getAttribute('aria-label') !== label) avatar.setAttribute('aria-label', label);
    var expanded = trigger.getAttribute('aria-expanded') === 'true';
    if (avatar.getAttribute('aria-expanded') !== String(expanded)) avatar.setAttribute('aria-expanded', String(expanded));
    syncAccountTheme();
  }

  function reactHostRecord(element, prefix) {
    var key = Object.keys(element).find(function (name) { return name.indexOf(prefix) === 0; });
    return key ? element[key] : null;
  }

  function hideDescribedTooltip(control, className) {
    var ids = (control.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    var remaining = ids.filter(function (id) {
      var description = document.getElementById(id);
      if (!description?.matches('[role="tooltip"], .compact-tooltip, .additionalAccountInfo, .gb_ed')) return true;
      description.classList.add(className);
      return false;
    });
    if (ids.length === remaining.length) return;
    if (remaining.length) control.setAttribute('aria-describedby', remaining.join(' '));
    else control.removeAttribute('aria-describedby');
  }

  function suppressModelTooltips(trigger) {
    if (!trigger) return;
    trigger.removeAttribute('title');
    trigger.removeAttribute('data-tooltip-id');
    trigger.querySelectorAll('[data-tooltip-id]').forEach(function (anchor) { anchor.removeAttribute('data-tooltip-id'); });
    hideDescribedTooltip(trigger, 'agm-model-tooltip');
  }

  function syncModelMenus() {
    document.querySelectorAll(MODEL_TRIGGER).forEach(function (trigger) {
      suppressModelTooltips(trigger);
      // Clean up any stale custom effort button if leftover
      var stale = trigger.parentElement && trigger.parentElement.querySelector(':scope > .agm-effort-trigger');
      if (stale) stale.remove();
    });

    function markMenu(content, className) {
      var menu = content.closest('[role="menu"], [data-bottom-sheet-popup]');
      if (!menu) return;
      menu.classList.add(className);
      if (menu.parentElement && menu.parentElement.matches('[data-side]')) {
        menu.parentElement.classList.add('agm-model-positioner');
      }
    }
    document.querySelectorAll(MODEL_PANEL).forEach(function (panel) {
      markMenu(panel, 'agm-model-menu');
      panel.querySelectorAll('[role="menuitem"][aria-haspopup="menu"]').forEach(function (item) {
        if (!item.querySelector('[data-testid="model-selector-effort-group"]')) return;
        item.classList.add('agm-model-split-item');
        var children = item.children;
        var arrowWrap = children.length >= 2 ? children[children.length - 1] : null;
        if (arrowWrap && arrowWrap.querySelector('svg')) {
          arrowWrap.classList.add('agm-effort-arrow-hit');
          if (!arrowWrap.getAttribute('aria-label')) arrowWrap.setAttribute('aria-label', '选择思考强度');
        }
      });
    });
    document.querySelectorAll('[data-testid="model-selector-effort-header"], [data-testid="model-selector-effort-option"], [data-testid="orchestrator-picker-effort"], [data-testid="model-quota-panel"], [data-testid="model-selector-context-window-option"]').forEach(function (option) {
      markMenu(option, 'agm-model-submenu');
    });
    document.querySelectorAll('.compact-tooltip, [role="tooltip"]').forEach(function (tooltip) {
      tooltip.classList.toggle('agm-model-shortcut-tooltip', /^select(?:ed)? model/i.test(tooltip.textContent.trim()));
    });
  }

  function releaseModelFocus() {
    clearTimeout(modelFocusTimer);
    modelFocusTimer = null;
    guardedEditors.forEach(function (editor) { editor.inert = false; });
    guardedEditors.clear();
  }

  function guardModelFocus(durationMs) {
    // Selection and popup focus restoration both target the Lexical composer on desktop.
    var active = document.activeElement;
    if (active && active.matches(COMPOSER_EDITABLE)) active.blur();
    document.querySelectorAll(COMPOSER_EDITABLE).forEach(function (editor) {
      if (!editor.inert) {
        editor.inert = true;
        guardedEditors.add(editor);
      }
    });
    clearTimeout(modelFocusTimer);
    modelFocusTimer = setTimeout(releaseModelFocus, typeof durationMs === 'number' ? durationMs : 450);
  }

  function modelInteraction(target) {
    return target && target.closest ? target.closest(MODEL_TRIGGER + ', ' + MODEL_PANEL + ', ' + MODEL_MENU) : null;
  }

  function hasVisibleModelMenu() {
    var nodes = document.querySelectorAll(MODEL_MENU + ', ' + MODEL_PANEL);
    for (var i = 0; i < nodes.length; i++) {
      if (isVisibleOverlay(nodes[i])) return true;
    }
    return false;
  }

  function dispatchSyntheticMouseClick(el, x, y) {
    if (!el) return;
    var coords = { bubbles: true, cancelable: true, clientX: x || 0, clientY: y || 0, button: 0, buttons: 1 };
    function fire(ev) {
      ev.__agmSynthetic = true;
      el.dispatchEvent(ev);
    }
    if (typeof PointerEvent === 'function') {
      fire(new PointerEvent('pointerdown', Object.assign({ pointerType: 'mouse', isPrimary: true }, coords)));
    }
    fire(new MouseEvent('mousedown', coords));
    if (typeof PointerEvent === 'function') {
      fire(new PointerEvent('pointerup', Object.assign({ pointerType: 'mouse', isPrimary: true, buttons: 0 }, coords)));
    }
    fire(new MouseEvent('mouseup', Object.assign({}, coords, { buttons: 0 })));
    fire(new MouseEvent('click', Object.assign({}, coords, { buttons: 0 })));
  }

  function closeOpenModelMenus(onlyTop) {
    guardModelFocus(500);
    if (onlyTop) {
      var topMenu = Array.from(document.querySelectorAll(MODEL_MENU)).reverse().find(isVisibleOverlay);
      if (topMenu) {
        dispatchEscape(topMenu.contains(document.activeElement) ? document.activeElement : topMenu);
        return true;
      }
      return false;
    }
    var closedAny = false;
    var backdrops = document.querySelectorAll('[data-base-ui-portal] > [data-base-ui-inert]');
    for (var i = backdrops.length - 1; i >= 0; i--) {
      var bd = backdrops[i];
      var portal = bd.parentElement;
      if (portal && portal.querySelector(MODEL_MENU + ', ' + MODEL_PANEL)) {
        var md = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        md.__agmSynthetic = true;
        bd.dispatchEvent(md);
        var mu = new MouseEvent('mouseup', { bubbles: true, cancelable: true });
        mu.__agmSynthetic = true;
        bd.dispatchEvent(mu);
        closedAny = true;
      }
    }
    var remaining = Array.from(document.querySelectorAll(MODEL_MENU + ', ' + MODEL_PANEL)).reverse().filter(isVisibleOverlay);
    for (var j = 0; j < remaining.length; j++) {
      dispatchEscape(remaining[j].contains(document.activeElement) ? document.activeElement : remaining[j]);
      closedAny = true;
    }
    if (closedAny) {
      setTimeout(function () {
        if (hasVisibleModelMenu()) {
          var stillOpen = Array.from(document.querySelectorAll(MODEL_MENU + ', ' + MODEL_PANEL)).reverse().filter(isVisibleOverlay);
          stillOpen.forEach(function (m) { dispatchEscape(m); });
        }
      }, 60);
    }
    return closedAny;
  }

  function isEffortArrowHit(trigger, event) {
    var target = event.target;
    if (target instanceof Element && target.closest('.agm-effort-arrow-hit')) return true;
    if (typeof event.clientX === 'number' && event.clientX > 0) {
      var rect = trigger.getBoundingClientRect();
      var isRtl = getComputedStyle(trigger).direction === 'rtl';
      var arrowZone = Math.min(50, Math.max(40, Math.round(rect.width * 0.22)));
      if (isRtl ? (event.clientX - rect.left <= arrowZone) : (rect.right - event.clientX <= arrowZone)) {
        return true;
      }
    }
    return false;
  }

  function installModelMenuTouch() {
    document.addEventListener('pointerover', function (event) {
      if (event.target instanceof Element) suppressModelTooltips(event.target.closest(MODEL_TRIGGER));
    }, true);
    document.addEventListener('pointerdown', function (event) {
      if (event.__agmSynthetic) return;
      var target = event.target;
      if (state.mode === 'none' || !(target instanceof Element)) return;
      suppressModelTooltips(target.closest(MODEL_TRIGGER));
      if (target.closest('#agm-quota-bar, #agm-quota-toast, .no-focus-agent-input') || Date.now() < state.quotaDismissBlockUntil) {
        return;
      }
      var inModel = !!modelInteraction(target);
      if (inModel) {
        guardModelFocus(500);
        // For split effort-group model rows, keep touch pointerdown from forcing Base-UI submenu-open
        // so tapping the model body commits the model directly while tapping the right arrow opens effort choices.
        var effortRow = target.closest('[role="menuitem"][aria-haspopup="menu"]');
        if (effortRow && effortRow.querySelector('[data-testid="model-selector-effort-group"]')) {
          if (event.pointerType === 'touch' || isEffortArrowHit(effortRow, event)) {
            event.stopPropagation();
          }
        }
        return;
      }
      if (hasVisibleModelMenu()) {
        // Touch taps outside the model menu (including right-side blank area) must dismiss cleanly without focusing composer.
        state.modelOutsideDismissUntil = Date.now() + 420;
        guardModelFocus(550);
        event.stopPropagation();
        event.stopImmediatePropagation();
        closeOpenModelMenus(false);
        return;
      }
      if (target.closest('[data-testid="agent-input-box"]')) {
        releaseModelFocus();
      }
    }, true);
    document.addEventListener('mousedown', function (event) {
      if (event.__agmSynthetic) return;
      if (Date.now() < state.modelOutsideDismissUntil && event.target instanceof Element && !modelInteraction(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        guardModelFocus(450);
      }
    }, true);
    document.addEventListener('focusin', function (event) {
      if (!(event.target instanceof Element)) return;
      suppressModelTooltips(event.target.closest(MODEL_TRIGGER));
      if (modelFocusTimer !== null && event.target.matches(COMPOSER_EDITABLE)) event.target.blur();
    }, true);
    document.addEventListener('keydown', function (event) {
      if (state.mode !== 'none' && event.target instanceof Element && modelInteraction(event.target) &&
          ['Enter', ' ', 'Escape'].includes(event.key)) guardModelFocus(500);
    }, true);
    document.addEventListener('click', function (event) {
      if (event.__agmSynthetic) return;
      var target = event.target;
      if (state.mode === 'none' || !(target instanceof Element)) return;
      if (Date.now() < state.modelOutsideDismissUntil && !modelInteraction(target)) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        guardModelFocus(450);
        return;
      }
      if (!modelInteraction(target)) return;
      guardModelFocus(500);
      var trigger = target.closest('[role="menuitem"][aria-haspopup="menu"]');
      if (!trigger || trigger.getAttribute('aria-disabled') === 'true') return;

      var pureSubmenu = '[data-testid="model-selector-view-usage"], [data-testid="model-selector-orchestrator"], [data-testid="orchestrator-picker-row"]';
      var isPureSubmenu = trigger.matches(pureSubmenu) || !!trigger.querySelector(pureSubmenu);
      var hasEffortGroup = !!trigger.querySelector('[data-testid="model-selector-effort-group"]');
      if (!isPureSubmenu && !hasEffortGroup) return;

      var openSubmenu = isPureSubmenu || isEffortArrowHit(trigger, event);
      event.preventDefault();
      event.stopImmediatePropagation();

      if (openSubmenu) {
        var isRtl = getComputedStyle(trigger).direction === 'rtl';
        if (trigger.getAttribute('aria-expanded') === 'true') {
          var closeDir = isRtl ? 'ArrowRight' : 'ArrowLeft';
          trigger.dispatchEvent(new KeyboardEvent('keydown', { key: closeDir, code: closeDir, bubbles: true, cancelable: true }));
        } else {
          trigger.focus({ preventScroll: true });
          var openDir = isRtl ? 'ArrowLeft' : 'ArrowRight';
          trigger.dispatchEvent(new KeyboardEvent('keydown', { key: openDir, code: openDir, bubbles: true, cancelable: true }));
        }
        return;
      }

      // Main model body tapped: commit this model directly using a mouse-style synthetic click!
      var r = trigger.getBoundingClientRect();
      dispatchSyntheticMouseClick(trigger, event.clientX || (r.left + 16), event.clientY || (r.top + r.height / 2));
    }, true);
  }

  function setDrawerOpen(open) {
    if (state.mode !== 'desktop-sidebar') return;
    var root = document.documentElement;
    var wasOpen = state.drawerOpen;
    if (!open && wasOpen) closeAccountChooser();
    if (open) {
      ensureDesktopSidebarMounted(true);
      hideQuotaDetailToast();
      var active = document.activeElement;
      if (active && active.matches('input, textarea, [contenteditable]')) active.blur();
    }
    if (!open && state.sidebar && state.sidebar.contains(document.activeElement)) {
      if (wasOpen && !hasBlockingOverlay()) els.menuBtn.focus({ preventScroll: true });
      else document.activeElement.blur();
    }

    state.dragging = false;
    state.dragDirectionLocked = false;
    state.drawerOpen = open;
    if (state.sidebar) state.sidebar.inert = !open;
    els.menuBtn.setAttribute('aria-expanded', String(open));
    els.menuBtn.setAttribute('aria-label', open ? '关闭侧边栏' : '打开侧边栏');
    root.classList.add('agm-drawer-anim');
    root.classList.toggle('agm-drawer-open', open);
    root.classList.remove('agm-dragging');
    root.style.removeProperty('--agm-drawer-x');
    root.style.removeProperty('--agm-scrim-o');
    if (open) requestAnimationFrame(syncAccountControl);
  }

  function isVisibleOverlay(el) {
    if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 24 && rect.height > 24 && getComputedStyle(el).visibility === 'visible';
  }

  function blockingOverlays() {
    return Array.from(document.querySelectorAll(OVERLAY_SELECTOR)).filter(function (el) {
      return !el.contains(state.sidebar) && isVisibleOverlay(el);
    });
  }

  function hasBlockingOverlay() {
    return blockingOverlays().length > 0;
  }

  function isInsideHorizontalScroller(el) {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 4 && /^(auto|scroll)$/.test(getComputedStyle(el).overflowX)) return true;
      if (el === state.sidebar) break;
    }
    return false;
  }

  function installCaptureSwipeGesture() {
    function finishDrag(cancelled) {
      if (!state.dragging) return;
      var tracked = state.dragDirectionLocked;
      state.dragging = false;
      if (!tracked) return;
      var dx = state.dragCurrentX - state.dragStartX;
      var distance = state.drawerOpen ? -dx : dx;
      var elapsed = Math.max(1, performance.now() - state.dragStartTime);
      var travel = state.drawerOpen ? state.drawerWidth : Math.min(state.drawerWidth, window.innerWidth - state.dragStartX);
      var threshold = Math.max(16, Math.min(60, travel * 0.24));
      var reachedThreshold = distance >= threshold || (distance >= 14 && distance / elapsed > 0.35);
      setDrawerOpen(!cancelled && reachedThreshold ? !state.drawerOpen : state.drawerOpen);
    }

    window.addEventListener('touchstart', function (ev) {
      if (ev.touches.length !== 1) {
        finishDrag(true);
        return;
      }
      if (state.mode !== 'desktop-sidebar' || !state.sidebar || hasBlockingOverlay()) return;
      var target = ev.target;
      var selection = window.getSelection();
      if (!target.closest || target.closest('iframe, ' + ACCOUNT_BAR_SELECTOR) ||
          isInsideHorizontalScroller(target) || (selection && !selection.isCollapsed)) return;
      var editable = target.closest('input, textarea, [contenteditable]');
      if (editable && editable.contains(document.activeElement)) return;
      var t = ev.touches[0];
      state.drawerWidth = state.sidebar.getBoundingClientRect().width;
      state.dragging = state.drawerWidth > 0;
      state.dragStartX = t.clientX;
      state.dragStartY = t.clientY;
      state.dragStartTime = performance.now();
      state.dragCurrentX = t.clientX;
      state.dragDirectionLocked = false;
    }, { capture: true, passive: true });

    window.addEventListener('touchmove', function (ev) {
      if (!state.dragging) return;
      if (ev.touches.length !== 1) {
        finishDrag(true);
        return;
      }
      var t = ev.touches[0];
      var dx = t.clientX - state.dragStartX;
      var dy = t.clientY - state.dragStartY;
      if (!state.dragDirectionLocked) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
        if (Math.abs(dx) <= Math.abs(dy) * 1.35 || (state.drawerOpen ? dx >= 0 : dx <= 0) || !ev.cancelable) {
          finishDrag(true);
          return;
        }
        state.dragDirectionLocked = true;
        document.documentElement.classList.add('agm-dragging');
      }
      if (ev.cancelable) ev.preventDefault();
      ev.stopPropagation();

      state.dragCurrentX = t.clientX;
      var w = state.drawerWidth;
      var available = Math.max(24, Math.min(w, window.innerWidth - state.dragStartX));
      var offset = Math.max(-w, Math.min(0, state.drawerOpen ? dx : dx * w / available - w));
      document.documentElement.style.setProperty('--agm-drawer-x', Math.round(offset) + 'px');
      document.documentElement.style.setProperty('--agm-scrim-o', (1 + offset / w).toFixed(3));
    }, { capture: true, passive: false });

    window.addEventListener('touchend', function (event) {
      if (state.dragDirectionLocked && event.changedTouches.length === 1) {
        state.dragCurrentX = event.changedTouches[0].clientX;
      }
      finishDrag(false);
    }, { capture: true, passive: true });
    window.addEventListener('touchcancel', function () { finishDrag(true); }, { capture: true, passive: true });
  }

  function installDrawerAutoClose() {
    document.addEventListener('click', function (ev) {
      var target = ev.target;
      if (!state.drawerOpen || !state.sidebar || !state.sidebar.contains(target) || !target.closest) return;
      if (target.closest('button:is([aria-label="Close Sidebar"], [aria-label="关闭侧边栏"])')) {
        ev.stopPropagation();
        setDrawerOpen(false);
        return;
      }
      var action = target.closest('a[href], .agm-sidebar-centered-action, [data-testid="settings-button"], [data-testid="automations-button"], [data-testid="feeds-button"], [data-testid="plugins-button"]');
      var button = target.closest('button');
      var text = button && (button.textContent || '').trim();
      if (action || ['自定义配置', 'Customizations', '远程控制', 'Remote Control'].includes(text)) {
        queueMicrotask(function () {
          if (state.drawerOpen) setDrawerOpen(false);
        });
      }
    }, true);
  }

  function settingsButton(className, label, path) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'agm-icon-btn ' + className;
    button.setAttribute('aria-label', label);
    button.appendChild(makeSvg(20, [{ d: path }]));
    return button;
  }

  function dispatchEscape(el) {
    el.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape', code: 'Escape', bubbles: true, cancelable: true
    }));
  }

  var SETTINGS_NAV_ITEM = '[data-testid^="settings-nav-item-"]';
  var SETTINGS_NAV_ACTION = SETTINGS_NAV_ITEM + ', [data-testid="settings-search-results"] [role="option"]';
  var SETTINGS_CATEGORY_NOTES = {
    'General': '智能体执行、排队消息与权限',
    'Appearance': '界面主题与显示偏好',
    'Models': '模型额度、订阅与积分',
    'Notifications': '通知偏好与提示音',
    'Shortcuts': '键盘操作与快捷键',
    'Browser': '链接打开方式与浏览器权限',
    'App': '应用与远程控制偏好',
    'Application': '应用与远程控制偏好',
    'Customizations': '技能、规则与插件',
    'Credentials': '管理已连接的服务与凭据',
    'Permissions': '工具与文件访问权限',
    'Account': '账号资料与隐私设置',
    'Provide Feedback': '反馈问题与使用体验'
  };

  var SETTINGS_CATEGORY_ICONS = {
    Appearance: 'M12 4V2m0 20v-2M4 12H2m20 0h-2M6 6 4.5 4.5m15 15L18 18m0-12 1.5-1.5m-15 15L6 18M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    Models: 'M3 8h18v10H3Zm4 10v3m10-3v3M7 8V5h10v3m-9 5h2m4 0h2',
    Notifications: 'M6 16h12l-2-3V9a4 4 0 0 0-8 0v4Zm4 4h4',
    Shortcuts: 'M3 6h18v12H3Zm4 4h1m3 0h1m3 0h1m-9 4h10',
    Browser: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2c5 5 5 15 0 20-5-5-5-15 0-20Z',
    Account: 'M20 21H4v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5ZM16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    Credentials: 'M14 9a5 5 0 1 0-5 5l-6 6v1h3v-2h2v-2l3-3a5 5 0 0 0 3-5Z',
    Permissions: 'M12 3l8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6Zm-3 9 2 2 4-4'
  };

  function settingsEntryTitle(entry) {
    var label = entry.querySelector('.truncate') || entry.firstElementChild || entry;
    return entry.getAttribute('aria-label') || label.textContent.trim();
  }

  function decorateSettingsCategories(scope) {
    scope.querySelectorAll('button' + SETTINGS_NAV_ITEM).forEach(function (row) {
      if (row.classList.contains('agm-settings-category')) return;
      var key = row.getAttribute('data-testid').slice('settings-nav-item-'.length);
      if (key === 'Account' && row.querySelector('img')) {
        row.classList.add('agm-settings-profile');
        return;
      }
      row.classList.add('agm-settings-category');
      var path = ownTranslation(SETTINGS_CATEGORY_ICONS, key) || 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4M9 16v4';
      var icon = makeSvg(18, [{ d: path }]);
      icon.setAttribute('class', 'agm-settings-category-icon');
      icon.setAttribute('aria-hidden', 'true');
      row.appendChild(icon);
      var summary = ownTranslation(SETTINGS_CATEGORY_NOTES, key);
      if (summary) {
        var note = document.createElement('small');
        note.className = 'agm-settings-category-note';
        note.textContent = summary;
        row.appendChild(note);
      }
    });
  }

  function previousSettingsPage(settings) {
    var overlays = blockingOverlays().filter(function (el) {
      return el !== settings.popup && !el.contains(settings.popup) &&
        !el.closest('[data-testid="settings-sidebar"]');
    });
    if (overlays.length) {
      dispatchEscape(overlays[overlays.length - 1]);
      return;
    }

    if (settings.detail) {
      var originalBack = Array.from(settings.popup.querySelectorAll('button:is([aria-label="Back"], [aria-label="返回"])'))
        .reverse().find(function (button) {
          return !button.closest('[hidden], [inert], [aria-hidden="true"]') &&
            (button.classList.contains('agm-settings-native-back') || isVisibleOverlay(button));
        });
      if (originalBack) {
        originalBack.click();
        return;
      }
      if (!settings.sheet) {
        settings.detail = false;
        settings.restoreScroll = true;
        updateSettingsHeader(settings);
        syncSettingsCategories(settings);
        return;
      }
    }

    if (settings.close) settings.close.click();
    else dispatchEscape(settings.back);
  }

  function goToSettingsDetail(settings, entry) {
    var scroll = settings.categoryScroll;
    if (scroll) settings.scrollTop = scroll.scrollTop;
    settings.selectedId = entry.getAttribute('data-testid');
    settings.selectedTitle = settingsEntryTitle(entry);
    settings.detail = true;
    updateSettingsHeader(settings);
    if (!settings.sheet) {
      var content = settings.split.querySelector(':scope > :last-child > div > .overflow-auto');
      if (content) content.scrollTop = 0;
    }
    settings.back.focus({ preventScroll: true });
  }

  function updateSettingsHeader(settings) {
    var page = settings.popup;
    var title = '设置';
    if (settings.detail) {
      var content = settings.split ? settings.split.lastElementChild : page;
      var heading = Array.from(content.querySelectorAll('.max-w-2xl h2')).find(function (el) {
        return el.getClientRects().length && !el.closest('[inert]');
      });
      var text = heading && heading.textContent.trim();
      title = text || settings.selectedTitle || title;
      title = translateText(title, true) || title;
      if (heading && !heading.querySelector('button, a, input, [role="button"]')) {
        heading.classList.add('agm-settings-redundant-title');
      }
    }
    var level = settings.detail ? 'detail' : 'categories';
    if (page.getAttribute('data-agm-settings-level') !== level) page.setAttribute('data-agm-settings-level', level);
    if (settings.title.textContent !== title) settings.title.textContent = title;
    settings.back.setAttribute('aria-label', settings.detail ? '返回设置' : '关闭设置');
  }

  function syncSettingsCategories(settings) {
    var popup = settings.popup;
    var sidebar = popup.querySelector('[data-testid="settings-sidebar"]');
    if (settings.sheet) {
      decorateSettingsCategories(popup);
      var nativeBack = Array.from(popup.querySelectorAll('button:is([aria-label="Back"], [aria-label="返回"])')).find(function (el) {
        return el.parentElement.classList.contains('sticky') && !el.closest('[inert]') &&
          (el.classList.contains('agm-settings-native-back') || el.getClientRects().length);
      });
      if (nativeBack) nativeBack.classList.add('agm-settings-native-back', 'agm-settings-old-chrome');
      settings.detail = !!nativeBack;
      return;
    }
    if (!settings.split) return;
    if (settings.opener) {
      if (!sidebar && !settings.detail && !settings.requestedList) {
        settings.requestedList = true;
        settings.opener.click();
        sidebar = popup.querySelector('[data-testid="settings-sidebar"]');
      }
      if (sidebar) {
        var panel = sidebar.parentElement.parentElement;
        panel.classList.add('agm-settings-menu-panel');
        if (panel.previousElementSibling) panel.previousElementSibling.classList.add('agm-settings-old-chrome');
        if (panel.firstElementChild) panel.firstElementChild.classList.add('agm-settings-old-chrome');
        settings.requestedList = false;
      }
    }
    if (!sidebar) return;
    sidebar.querySelectorAll('h1').forEach(function (heading) {
      if (/^(Settings|设置)$/.test(heading.textContent.trim())) heading.classList.add('agm-settings-old-chrome');
    });
    decorateSettingsCategories(sidebar);
    settings.categoryScroll = sidebar;
    sidebar.classList.add('agm-settings-category-scroll');
    if (settings.restoreScroll && !settings.detail) {
      settings.restoreScroll = false;
      var selected = Array.from(sidebar.querySelectorAll(SETTINGS_NAV_ITEM)).find(function (entry) {
        return entry.getAttribute('data-testid') === settings.selectedId;
      });
      (selected || settings.back).focus({ preventScroll: true });
      sidebar.scrollTop = settings.scrollTop;
    }
  }

  function mountSettings(popup) {
    var sheet = popup.matches('[data-bottom-sheet-popup]');
    var opener = popup.querySelector('button:is([aria-label="Open settings menu"], [aria-label="打开设置分类"])');
    var split = !sheet && (opener ? opener.parentElement.querySelector(':scope > div > [data-split-root="true"]') :
      popup.querySelector('[data-testid="settings-sidebar"]')?.closest('[data-split-root="true"]'));
    if (!sheet && !split) return null;

    var back = settingsButton('agm-settings-return', '关闭设置', 'M19 12H5m7-7-7 7 7 7');
    var header = document.createElement('header');
    header.id = 'agm-settings-header';
    header.className = 'agm-settings-header';
    var title = document.createElement('h1');
    title.id = 'agm-settings-title';
    title.className = 'agm-settings-title';
    header.append(back, title);

    var close = popup.querySelector(':scope > button[data-autofocus]');
    if (close) close.classList.add('agm-settings-old-chrome');
    if (opener) {
      opener.classList.add('agm-settings-old-chrome');
      opener.parentElement.classList.add('agm-settings-compact');
      if (opener.previousElementSibling) opener.previousElementSibling.classList.add('agm-settings-old-chrome');
    }
    if (split) {
      split.classList.add('agm-settings-split');
      if (!opener) split.classList.add('agm-settings-wide');
    }
    if (sheet) popup.setAttribute('data-agm-settings-sheet', '');
    popup.classList.add('agm-settings-page');
    popup.setAttribute('aria-labelledby', title.id);
    popup.appendChild(header);

    var settings = { popup: popup, title: title, back: back, close: close, split: split, opener: opener, sheet: sheet, detail: false };
    updateSettingsHeader(settings);
    back.addEventListener('click', function () { previousSettingsPage(settings); });
    popup.addEventListener('click', function (ev) {
      var entry = ev.target.closest(SETTINGS_NAV_ACTION);
      if (entry && !settings.detail) goToSettingsDetail(settings, entry);
    }, true);
    popup.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' || settings.detail || !ev.target.matches('[data-testid="settings-search-input"]')) return;
      var result = document.getElementById(ev.target.getAttribute('aria-activedescendant'));
      if (result) goToSettingsDetail(settings, result);
    }, true);
    back.focus({ preventScroll: true });
    return settings;
  }

  function syncSettings() {
    var popup = document.querySelector('.settings-modal-container');
    if (!popup && state.mode === 'mobile-fallback') {
      var item = document.querySelector('[data-bottom-sheet-popup] ' + SETTINGS_NAV_ITEM);
      popup = item && item.closest('[data-bottom-sheet-popup]');
    }
    if (!popup || !isVisibleOverlay(popup)) {
      if (state.settings && !state.settings.popup.isConnected) state.settings = null;
      return;
    }
    if (!state.settings || state.settings.popup !== popup) state.settings = mountSettings(popup);
    if (!state.settings) return;
    syncSettingsCategories(state.settings);
    updateSettingsHeader(state.settings);
  }

  function ensureViewportMetaLock() {
    var meta = document.querySelector('meta[name="viewport"]');
    var desired = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content';
    if (meta) {
      if (meta.getAttribute('content') !== desired) meta.setAttribute('content', desired);
    } else if (document.head) {
      meta = document.createElement('meta');
      meta.name = 'viewport';
      meta.content = desired;
      document.head.appendChild(meta);
    }
  }

  function clampHorizontalScroll() {
    if (document.documentElement && document.documentElement.scrollLeft !== 0) document.documentElement.scrollLeft = 0;
    if (document.body && document.body.scrollLeft !== 0) document.body.scrollLeft = 0;
    if (window.scrollX !== 0) {
      try { window.scrollTo(0, window.scrollY); } catch (e) {}
    }
  }

  function syncViewport() {
    clampHorizontalScroll();
    var viewport = window.visualViewport;
    var height = Math.floor(Math.min(window.innerHeight, viewport ? viewport.height : window.innerHeight));
    if (height <= 0) return;
    if (height !== state.viewportHeight) {
      state.viewportHeight = height;
      document.documentElement.style.setProperty('--agm-viewport-h', height + 'px');
    }
    if (state.mode === 'none') return;
    document.querySelectorAll('.agy-home, [data-testid="conversation-view"], [data-testid="mobile-layout"] [data-media-drop-scope]').forEach(function (pane) {
      var rect = pane.getBoundingClientRect();
      if (!rect.width) return;
      var room = Math.floor(height - Math.max(rect.top, 0));
      var size = Math.max(0, room) + 'px';
      if (pane.style.getPropertyValue('--agm-pane-height') !== size) pane.style.setProperty('--agm-pane-height', size);
    });
  }

  function syncComposerLayout() {
    var panes = document.querySelectorAll('.agy-home > [data-media-drop-scope], [data-testid="mobile-layout"] [data-media-drop-scope]');
    panes.forEach(function (pane) {
      // The web app keeps its editor and suggestions mounted inside the dock.
      var dock = Array.from(pane.children).find(function (child) {
        return child.classList.contains('shrink-0') && child.querySelector('[data-testid="agent-input-box"]');
      });
      pane.classList.toggle('agm-home-flow', !!dock);
    });
  }

  function readSavedThemePref() {
    try {
      var v = localStorage.getItem(STORAGE_THEME_KEY);
      return (v === 'light' || v === 'dark' || v === 'system') ? v : null;
    } catch (e) { return null; }
  }

  function writeSavedThemePref(pref) {
    try {
      if (pref) localStorage.setItem(STORAGE_THEME_KEY, pref);
      else localStorage.removeItem(STORAGE_THEME_KEY);
    } catch (e) {}
  }

  function updateThemeMenuLabel() {
    if (!els.themeMenuLabel) return;
    var isLight = document.documentElement.getAttribute('data-agm-theme') === 'light';
    els.themeMenuLabel.textContent = isLight ? '切换深色主题' : '切换浅色主题';
  }

  function applyThemeChoice(mode) {
    if (mode !== 'light' && mode !== 'dark' && mode !== 'system') return;
    writeSavedThemePref(mode);
    discoverReactServices();
    if (state.cachedThemeProvider && typeof state.cachedThemeProvider.pushUpdate === 'function') {
      state.pendingThemeMode = null;
      state.appliedSavedTheme = true;
      try {
        state.cachedThemeProvider.pushUpdate(themePrefToEnum(mode));
      } catch (e) {}
    } else {
      state.pendingThemeMode = mode;
    }
    requestAnimationFrame(function () {
      syncTheme();
      syncAccountTheme();
    });
  }

  function toggleThemeMode() {
    var currentLight = document.documentElement.getAttribute('data-agm-theme') === 'light';
    applyThemeChoice(currentLight ? 'dark' : 'light');
  }

  function notifyNativeTheme(isLight) {
    try {
      var bg = getComputedStyle(document.documentElement).getPropertyValue('--background').trim() ||
        (document.body ? getComputedStyle(document.body).backgroundColor : '') ||
        (isLight ? '#ffffff' : '#0e0e0f');
      var key = (isLight ? 'L:' : 'D:') + bg;
      if (key === state.lastNativeThemeKey) return;
      state.lastNativeThemeKey = key;
      if (window.AntigravityNative && typeof window.AntigravityNative.onThemeChanged === 'function') {
        window.AntigravityNative.onThemeChanged(bg, !!isLight);
      }
    } catch (e) {}
  }

  function syncTheme() {
    try {
      if (!state.cachedThemeProvider) discoverReactServices();
      var isLight = false;
      var themed = document.querySelector('.theme-standalone.theme-dark, .theme-standalone.theme-light');
      if (themed) {
        isLight = themed.classList.contains('theme-light');
      } else {
        var bg = document.body ? getComputedStyle(document.body).backgroundColor : '';
        var m = bg && bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        if (m && (m[4] === undefined || Number(m[4]) > 0.5)) {
          var lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
          isLight = lum > 0.62;
        } else {
          isLight = !(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
        }
      }
      var nextAttr = isLight ? 'light' : 'dark';
      if (document.documentElement.getAttribute('data-agm-theme') !== nextAttr) {
        document.documentElement.setAttribute('data-agm-theme', nextAttr);
      }
      updateThemeMenuLabel();
      notifyNativeTheme(isLight);
    } catch (e) {}
  }

  function installThemeSettingsSync() {
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!(t instanceof Element)) return;
      var btn = t.closest('#theme [data-slot="toggle-group"] > button, .agm-settings-page [data-slot="toggle-group"] > button');
      if (!btn) return;
      var label = (btn.getAttribute('aria-label') || btn.textContent || '').trim().toLowerCase();
      if (label === 'light' || label === '浅色') {
        applyThemeChoice('light');
      } else if (label === 'dark' || label === '深色') {
        applyThemeChoice('dark');
      } else if (label === 'system' || label === '跟随系统' || label === 'follow system') {
        applyThemeChoice('system');
      }
    }, true);
  }

  function refreshLayoutState() {
    ensureViewportMetaLock();
    injectStyle();
    syncTheme();

    var hasDesktopSplit = !!document.querySelector('ga-remote-agents .agy-shell, [data-testid="sidebar-split"], ' + SIDEBAR_SELECTOR);
    var hasMobileLayout = !!document.querySelector('[data-testid="mobile-layout"]');
    var nextMode = hasMobileLayout ? 'mobile-fallback' : (hasDesktopSplit ? 'desktop-sidebar' : 'none');

    if (nextMode !== state.mode) {
      if (state.drawerOpen || state.dragging) setDrawerOpen(false);
      setMoreMenuOpen(false);
      state.sidebar = null;
      state.triedAutoExpandSidebar = false;
      state.mode = nextMode;
      var root = document.documentElement;
      root.classList.toggle('agm-active', nextMode !== 'none');
      root.classList.toggle('agm-desktop-sidebar', nextMode === 'desktop-sidebar');
      root.classList.toggle('agm-mobile-fallback', nextMode === 'mobile-fallback');
      if (nextMode !== 'none') {
        ensureCustomElements();
        setTimeout(function () { fetchLiveQuota(false); }, 900);
      }
    }

    if (state.mode !== 'none') {
      ensureCustomElements();
      syncComposerLayout();
      syncQuotaBarMount();
      syncAuxPane();
      syncViewport();
      ensureDesktopSidebarMounted();
      syncSidebarControls();
      syncAccountControl();
      syncModelMenus();
      syncSettings();
      if (!state.quotaData || Date.now() - state.lastQuotaFetchMs > 120000) {
        fetchLiveQuota(false);
      }
    }

    localizeSubtree(document.body);
  }

  /* =========================================================================
   * 9. Android Back Bridge & Bootstrap
   * ========================================================================= */
  window.__agmHandleBack = function () {
    if (closeAccountChooser()) {
      return 'handled';
    }
    if (state.moreMenuOpen) {
      setMoreMenuOpen(false);
      return 'handled';
    }
    if (closeOpenModelMenus(true)) {
      return 'handled';
    }
    if (els.quotaToast && els.quotaToast.classList.contains('agm-show')) {
      guardModelFocus(450);
      hideQuotaDetailToast();
      return 'handled';
    }
    var settings = state.settings;
    if (settings && settings.popup.isConnected && isVisibleOverlay(settings.popup)) {
      previousSettingsPage(settings);
      return 'handled';
    }
    if (state.auxPaneOpen) {
      toggleAuxPane();
      return 'handled';
    }
    if (state.drawerOpen) {
      if (!closeAccountChooser()) setDrawerOpen(false);
      return 'handled';
    }
    return 'pass';
  };

  window.__agmToggleTheme = toggleThemeMode;
  window.__agmApplyTheme = applyThemeChoice;

  window.__agmRefreshLayout = refreshLayoutState;

  window.__agmSetQuotaDebug = function (groups) {
    var snap = normalizeQuotaGroups(groups, null);
    if (snap) applyQuotaSnapshot(snap);
  };

  injectStyle();
  ensureViewportMetaLock();
  loadCachedQuota();
  hookNetworkForQuota();
  installCaptureSwipeGesture();
  installDrawerAutoClose();
  installModelMenuTouch();
  installThemeSettingsSync();
  window.addEventListener('scroll', clampHorizontalScroll, { passive: true });
  document.addEventListener('pointerdown', function (event) {
    if (event.target.closest && event.target.closest(ACCOUNT_BAR_SELECTOR)) syncAccountTheme();
  }, true);

  var pendingTick = null;
  function scheduleRefresh() {
    if (pendingTick) return;
    pendingTick = requestAnimationFrame(function () {
      pendingTick = null;
      refreshLayoutState();
    });
  }

  var observer = new MutationObserver(function (records) {
    var touchedSettings = false;
    var shouldRefresh = false;
    for (var r = 0; r < records.length; r++) {
      var record = records[r];
      var el = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (!el) continue;
      if (record.type === 'childList') {
        if (el.closest('.settings-modal-container, [data-testid="settings-sidebar"]')) touchedSettings = true;
        else if (record.addedNodes && record.addedNodes.length) {
          for (var n = 0; n < record.addedNodes.length; n++) {
            var nd = record.addedNodes[n];
            if (nd.nodeType === 1 && (nd.matches('.settings-modal-container, .settings-modal-backdrop, [data-testid="settings-sidebar"]') ||
                (nd.querySelector && nd.querySelector('.settings-modal-container, [data-testid="settings-sidebar"]')))) {
              touchedSettings = true;
              break;
            }
          }
        }
        if (el.closest(ACCOUNT_BAR_SELECTOR)) shouldRefresh = true;
      }
      if (!shouldRefresh && !el.closest('[id^="agm-"], style, ' + PROTECTED_CONTENT) &&
          (record.type !== 'characterData' || translatedNodes.get(record.target) !== record.target.nodeValue)) {
        shouldRefresh = true;
      }
    }
    if (touchedSettings && state.mode !== 'none') {
      // Decorate & localize Settings synchronously before first paint so category chevrons never jump.
      syncSettings();
      if (state.settings && state.settings.popup) localizeSubtree(state.settings.popup);
    }
    if (shouldRefresh) scheduleRefresh();
  });
  observer.observe(document, { childList: true, characterData: true, subtree: true });
  // Route hosts may be reused and acquire their identifying attribute after mounting.
  var modeObserver = new MutationObserver(function (records) {
    if (records.some(function (record) {
      var el = record.target;
      if (record.attributeName === 'class') {
        return el === document.body || el.matches('.theme-standalone') ||
          (state.mode === 'none' && el.matches('ga-remote-agents .agy-shell'));
      }
      return el.matches('[data-testid="mobile-layout"], [data-testid="sidebar-split"], ' + SIDEBAR_SELECTOR) ||
        (state.mode === 'none' && !!el.closest('ga-remote-agents'));
    })) scheduleRefresh();
  });
  modeObserver.observe(document, { attributes: true, attributeFilter: ['class', 'data-testid', 'aria-label', 'role'], subtree: true });
  var controlObserver = new MutationObserver(function (records) {
    if (records.some(function (record) {
      var el = record.target;
      return !!el.closest(MODEL_TRIGGER) || !!el.closest(ACCOUNT_BAR_SELECTOR);
    })) scheduleRefresh();
  });
  controlObserver.observe(document, {
    attributes: true, subtree: true,
    attributeFilter: ['data-tooltip-id', 'aria-describedby', 'data-model-label', 'aria-disabled', 'aria-expanded', 'src', 'srcset', 'data-ogsr-up']
  });
  window.addEventListener('DOMContentLoaded', scheduleRefresh);
  window.addEventListener('pageshow', scheduleRefresh);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) scheduleRefresh();
  });
  window.addEventListener('resize', syncViewport);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', syncViewport);
  setInterval(function () {
    if (state.mode !== 'none') fetchLiveQuota(false);
  }, 90000);

  window.__AGM_INSTALLED__ = true;
  if (document.body) refreshLayoutState();
})();
