package io.github.lorcinv.antigravity;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.DisplayCutout;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public final class MainActivity extends Activity {
    private static final String HOME_URL = "https://antigravity.google.com/";
    private static final String ACTION_HOME = "io.github.lorcinv.antigravity.ACTION_HOME";
    private static final String ACTION_RELOAD = "io.github.lorcinv.antigravity.ACTION_RELOAD";

    private static final String STATE_WEB_URL = "antigravity.webUrl";

    private static final int REQUEST_FILE_CHOOSER = 1001;
    private static final int REQUEST_MEDIA_PERMISSIONS = 1002;
    private static final int DEFAULT_DARK_BG = 0xFF0E0E0F;
    private static final int DEFAULT_LIGHT_BG = 0xFFFFFFFF;
    private static final int ACCENT_BLUE = 0xFF4285F4;
    private static final long BACK_EXIT_WINDOW_MS = 2000L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private FrameLayout rootLayout;
    private FrameLayout contentLayout;
    private FrameLayout popupHost;
    private WebView webView;
    private WebView popupWebView;
    private ProgressBar progressBar;
    private LinearLayout splashOverlay;
    private LinearLayout errorOverlay;
    private TextView errorDetailView;

    private ValueCallback<Uri[]> filePathCallback;
    private PermissionRequest pendingWebPermission;
    private String lastFailedUrl;
    private String enhancerScript;
    private String defaultUserAgent;
    private String desktopLayoutUserAgent;
    private boolean splashDismissed;
    private boolean mainFrameHasError;
    private long lastBackPressMs;
    private int currentSurfaceColor = DEFAULT_DARK_BG;

    private final Runnable splashFallback = this::dismissSplash;
    private final Runnable enhancerRecovery = this::refreshEnhancerInCurrentPage;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        currentSurfaceColor = isSystemNightMode() ? DEFAULT_DARK_BG : DEFAULT_LIGHT_BG;
        enhancerScript = loadAssetText("ag_mobile_enhancer.js");
        buildViewHierarchy();
        configureWindow();
        configureWebView(webView, false);

        if (savedInstanceState != null) {
            applyUserAgentForUrl(webView, savedInstanceState.getString(STATE_WEB_URL, HOME_URL));
            webView.restoreState(savedInstanceState);
        }

        String startUrl = resolveIntentUrl(getIntent());
        String initialUrl = startUrl != null ? startUrl : HOME_URL;
        if (savedInstanceState == null || webView.getUrl() == null) {
            applyUserAgentForUrl(webView, initialUrl);
            webView.loadUrl(initialUrl);
        } else if (startUrl != null) {
            applyUserAgentForUrl(webView, startUrl);
            webView.loadUrl(startUrl);
        }

        mainHandler.postDelayed(splashFallback, 4500L);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent == null) {
            return;
        }
        String action = intent.getAction();
        if (ACTION_HOME.equals(action)) {
            closePopupWebView();
            hideErrorOverlay();
            applyUserAgentForUrl(webView, HOME_URL);
            webView.loadUrl(HOME_URL);
            return;
        }
        if (ACTION_RELOAD.equals(action)) {
            closePopupWebView();
            hideErrorOverlay();
            if (webView.getUrl() != null && !webView.getUrl().isEmpty()) {
                applyUserAgentForUrl(webView, webView.getUrl());
                webView.reload();
            } else {
                applyUserAgentForUrl(webView, HOME_URL);
                webView.loadUrl(HOME_URL);
            }
            return;
        }
        String targetUrl = resolveIntentUrl(intent);
        if (targetUrl != null) {
            closePopupWebView();
            hideErrorOverlay();
            applyUserAgentForUrl(webView, targetUrl);
            webView.loadUrl(targetUrl);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
            outState.putString(STATE_WEB_URL, webView.getUrl());
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
            refreshEnhancerInCurrentPage();
            scheduleEnhancerRecovery();
        }
        if (popupWebView != null) {
            popupWebView.onResume();
        }
    }

    @Override
    protected void onPause() {
        CookieManager.getInstance().flush();
        if (popupWebView != null) {
            popupWebView.onPause();
        }
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        CookieManager.getInstance().flush();
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        mainHandler.removeCallbacks(splashFallback);
        mainHandler.removeCallbacks(enhancerRecovery);
        clearPendingFileChooser();
        closePopupWebView();
        if (webView != null) {
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (parent != null) {
                parent.removeView(webView);
            }
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (popupWebView != null) {
            if (popupWebView.canGoBack()) {
                popupWebView.goBack();
            } else {
                closePopupWebView();
            }
            return;
        }

        if (webView != null && isAntigravityWebUrl(webView.getUrl())) {
            webView.evaluateJavascript(
                    "(function(){return window.__agmHandleBack?window.__agmHandleBack():'pass';})();",
                    value -> {
                        if (value != null && value.contains("handled")) {
                            return;
                        }
                        handleDefaultBackNavigation();
                    });
            return;
        }

        handleDefaultBackNavigation();
    }

    private void handleDefaultBackNavigation() {
        if (webView != null && webView.canGoBack()) {
            hideErrorOverlay();
            webView.goBack();
            return;
        }

        long now = SystemClock.uptimeMillis();
        if (now - lastBackPressMs <= BACK_EXIT_WINDOW_MS) {
            super.onBackPressed();
        } else {
            lastBackPressMs = now;
            Toast.makeText(this, "再按一次退出 Antigravity", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_FILE_CHOOSER) {
            return;
        }
        ValueCallback<Uri[]> callback = filePathCallback;
        filePathCallback = null;
        if (callback == null) {
            return;
        }
        if (resultCode != RESULT_OK || data == null) {
            callback.onReceiveValue(null);
            return;
        }
        Uri[] uris = extractSelectedUris(data);
        callback.onReceiveValue(uris);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_MEDIA_PERMISSIONS || pendingWebPermission == null) {
            return;
        }
        PermissionRequest request = pendingWebPermission;
        pendingWebPermission = null;

        boolean allGranted = grantResults.length > 0;
        for (int result : grantResults) {
            if (result != PackageManager.PERMISSION_GRANTED) {
                allGranted = false;
                break;
            }
        }
        if (allGranted) {
            request.grant(request.getResources());
        } else {
            request.deny();
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (webView != null) {
            refreshEnhancerInCurrentPage();
            mainHandler.postDelayed(() -> syncSystemThemeWithPage(webView), 180L);
        }
    }

    private boolean isSystemNightMode() {
        int night = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return night == Configuration.UI_MODE_NIGHT_YES;
    }

    private void configureWindow() {
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        if (Build.VERSION.SDK_INT >= 29) {
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
        }
        applySystemBarAppearance(currentSurfaceColor);
    }

    private void buildViewHierarchy() {
        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(currentSurfaceColor);

        contentLayout = new FrameLayout(this);
        contentLayout.setBackgroundColor(currentSurfaceColor);
        rootLayout.addView(contentLayout, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        webView = new WebView(this);
        webView.setBackgroundColor(currentSurfaceColor);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        contentLayout.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        popupHost = new FrameLayout(this);
        popupHost.setVisibility(View.GONE);
        popupHost.setBackgroundColor(DEFAULT_DARK_BG);
        contentLayout.addView(popupHost, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgress(0);
        progressBar.setProgressTintList(ColorStateList.valueOf(ACCENT_BLUE));
        progressBar.setProgressBackgroundTintList(ColorStateList.valueOf(Color.TRANSPARENT));
        progressBar.setVisibility(View.GONE);
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(2));
        progressParams.gravity = Gravity.TOP;
        contentLayout.addView(progressBar, progressParams);

        errorOverlay = buildErrorOverlay();
        errorOverlay.setVisibility(View.GONE);
        contentLayout.addView(errorOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        splashOverlay = buildSplashOverlay();
        contentLayout.addView(splashOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(rootLayout);
        installWindowInsetsListener();
    }

    private LinearLayout buildSplashOverlay() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(DEFAULT_DARK_BG);
        layout.setClickable(true);
        layout.setFocusable(true);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.splash_logo);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(dp(76), dp(76));
        layout.addView(logo, logoParams);

        TextView title = new TextView(this);
        title.setText("Antigravity");
        title.setTextColor(0xFFE8EAED);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        title.setLetterSpacing(0.02f);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        titleParams.topMargin = dp(18);
        layout.addView(title, titleParams);

        return layout;
    }

    private LinearLayout buildErrorOverlay() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(DEFAULT_DARK_BG);
        layout.setPadding(dp(32), dp(32), dp(32), dp(32));
        layout.setClickable(true);
        layout.setFocusable(true);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.splash_logo);
        logo.setAlpha(0.88f);
        layout.addView(logo, new LinearLayout.LayoutParams(dp(56), dp(56)));

        TextView title = new TextView(this);
        title.setText("暂时无法连接 Antigravity");
        title.setTextColor(0xFFF1F3F4);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        titleParams.topMargin = dp(20);
        layout.addView(title, titleParams);

        errorDetailView = new TextView(this);
        errorDetailView.setText("请检查网络连接或代理状态后重试");
        errorDetailView.setTextColor(0xFF9AA0A6);
        errorDetailView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        errorDetailView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams detailParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        detailParams.topMargin = dp(10);
        layout.addView(errorDetailView, detailParams);

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams actionsParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        actionsParams.topMargin = dp(24);
        layout.addView(actions, actionsParams);

        TextView retryBtn = createPillButton("重试", ACCENT_BLUE, Color.WHITE);
        retryBtn.setOnClickListener(v -> {
            hideErrorOverlay();
            String url = lastFailedUrl != null ? lastFailedUrl : HOME_URL;
            applyUserAgentForUrl(webView, url);
            webView.loadUrl(url);
        });
        actions.addView(retryBtn);

        TextView homeBtn = createPillButton("回到首页", 0xFF303134, 0xFFE8EAED);
        LinearLayout.LayoutParams homeParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        homeParams.leftMargin = dp(12);
        homeBtn.setOnClickListener(v -> {
            hideErrorOverlay();
            applyUserAgentForUrl(webView, HOME_URL);
            webView.loadUrl(HOME_URL);
        });
        actions.addView(homeBtn, homeParams);

        return layout;
    }

    private TextView createPillButton(String text, int bgColor, int textColor) {
        TextView btn = new TextView(this);
        btn.setText(text);
        btn.setTextColor(textColor);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        btn.setPadding(dp(24), dp(11), dp(24), dp(11));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(bgColor);
        bg.setCornerRadius(dp(999));
        btn.setBackground(bg);
        btn.setClickable(true);
        btn.setFocusable(true);
        return btn;
    }

    private void installWindowInsetsListener() {
        rootLayout.setOnApplyWindowInsetsListener((view, insets) -> {
            int left;
            int top;
            int right;
            int bottom;
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars()
                                | WindowInsets.Type.displayCutout()
                                | WindowInsets.Type.ime());
                left = bars.left;
                top = bars.top;
                right = bars.right;
                bottom = bars.bottom;
            } else {
                left = insets.getSystemWindowInsetLeft();
                top = insets.getSystemWindowInsetTop();
                right = insets.getSystemWindowInsetRight();
                bottom = insets.getSystemWindowInsetBottom();
                if (Build.VERSION.SDK_INT >= 28 && insets.getDisplayCutout() != null) {
                    DisplayCutout cutout = insets.getDisplayCutout();
                    left = Math.max(left, cutout.getSafeInsetLeft());
                    top = Math.max(top, cutout.getSafeInsetTop());
                    right = Math.max(right, cutout.getSafeInsetRight());
                    bottom = Math.max(bottom, cutout.getSafeInsetBottom());
                }
            }
            contentLayout.setPadding(left, top, right, bottom);
            return insets;
        });
        rootLayout.requestApplyInsets();
    }

    private void configureWebView(WebView target, boolean isPopup) {
        WebSettings settings = target.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setTextZoom(100);
        settings.setLayoutAlgorithm(WebSettings.LayoutAlgorithm.NORMAL);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(!isPopup);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= 33) {
            settings.setAlgorithmicDarkeningAllowed(false);
        }

        if (defaultUserAgent == null) {
            defaultUserAgent = settings.getUserAgentString();
            desktopLayoutUserAgent = buildDesktopLayoutUserAgent(defaultUserAgent);
        }

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(target, true);

        if (!isPopup) {
            target.addJavascriptInterface(new NativeBridge(), "AntigravityNative");
        }

        target.setDownloadListener(createDownloadListener());
        target.setWebViewClient(createWebViewClient(isPopup));
        target.setWebChromeClient(createWebChromeClient(isPopup));
    }

    private final class NativeBridge {
        @JavascriptInterface
        public void onThemeChanged(final String cssColor, final boolean isLight) {
            mainHandler.post(() -> {
                if (webView == null || !isAntigravityWebUrl(webView.getUrl())) {
                    return;
                }
                Integer parsed = parseCssColor(cssColor);
                int color = parsed != null ? parsed : (isLight ? DEFAULT_LIGHT_BG : DEFAULT_DARK_BG);
                applySystemBarAppearance(color);
            });
        }
    }

    private WebViewClient createWebViewClient(boolean isPopup) {
        return new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                if (uri == null) {
                    return false;
                }
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "";
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    if (shouldStayInApp(uri)) {
                        if (isPopup && popupHost != null) {
                            popupHost.setVisibility(View.VISIBLE);
                        }
                        if (!isPopup && request.isForMainFrame()) {
                            String urlStr = uri.toString();
                            boolean changed = applyUserAgentForUrl(view, urlStr);
                            if (changed) {
                                view.loadUrl(urlStr);
                                return true;
                            }
                        }
                        return false;
                    }
                    if (isPopup) {
                        closePopupWebView();
                    }
                    openExternalUri(uri);
                    return true;
                }
                if ("about".equals(scheme) || "blob".equals(scheme) || "data".equals(scheme)) {
                    return false;
                }
                openExternalUri(uri);
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if (isPopup) {
                    if (popupHost != null && url != null && shouldStayInApp(Uri.parse(url))) {
                        popupHost.setVisibility(View.VISIBLE);
                    }
                } else {
                    mainFrameHasError = false;
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(12);
                    mainHandler.removeCallbacks(enhancerRecovery);
                    injectEnhancerIfApplicable(view, url);
                }
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                super.onPageCommitVisible(view, url);
                if (!isPopup && !mainFrameHasError) {
                    hideErrorOverlay();
                    dismissSplash();
                    injectEnhancerIfApplicable(view, url);
                    syncSystemThemeWithPage(view);
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                CookieManager.getInstance().flush();
                if (!isPopup) {
                    progressBar.setProgress(100);
                    progressBar.setVisibility(View.GONE);
                    if (!mainFrameHasError) {
                        hideErrorOverlay();
                        dismissSplash();
                        injectEnhancerIfApplicable(view, url);
                        syncSystemThemeWithPage(view);
                        scheduleEnhancerRecovery();
                    }
                }
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                super.doUpdateVisitedHistory(view, url, isReload);
                if (!isPopup && isAntigravityWebUrl(url)) {
                    injectEnhancerIfApplicable(view, url);
                    scheduleEnhancerRecovery();
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (isPopup || request == null || !request.isForMainFrame()) {
                    return;
                }
                mainFrameHasError = true;
                lastFailedUrl = request.getUrl() != null ? request.getUrl().toString() : HOME_URL;
                String desc = error != null && error.getDescription() != null
                        ? error.getDescription().toString()
                        : "网络请求失败";
                showErrorOverlay("请检查网络连接或代理设置（" + desc + "）");
                dismissSplash();
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                if (!isPopup) {
                    mainFrameHasError = true;
                    lastFailedUrl = error != null && error.getUrl() != null ? error.getUrl() : HOME_URL;
                    showErrorOverlay("安全证书校验未通过，已阻止不安全连接");
                    dismissSplash();
                }
            }
        };
    }

    private WebChromeClient createWebChromeClient(boolean isPopup) {
        return new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                super.onProgressChanged(view, newProgress);
                if (isPopup) {
                    return;
                }
                if (newProgress >= 100) {
                    progressBar.setProgress(100);
                    progressBar.setVisibility(View.GONE);
                } else {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(Math.max(newProgress, 8));
                }
                if (newProgress >= 75 && !mainFrameHasError) {
                    dismissSplash();
                }
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                if (isPopup || resultMsg == null) {
                    return false;
                }
                closePopupWebView();
                popupWebView = new WebView(MainActivity.this);
                popupWebView.setBackgroundColor(currentSurfaceColor);
                configureWebView(popupWebView, true);
                popupHost.removeAllViews();
                popupHost.addView(popupWebView, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT));
                popupHost.setVisibility(View.GONE);

                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(popupWebView);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public void onCloseWindow(WebView window) {
                super.onCloseWindow(window);
                if (window == popupWebView) {
                    closePopupWebView();
                }
            }

            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                clearPendingFileChooser();
                filePathCallback = callback;

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                String[] acceptTypes = params != null ? params.getAcceptTypes() : null;
                List<String> validTypes = new ArrayList<>();
                if (acceptTypes != null) {
                    for (String type : acceptTypes) {
                        if (type != null && !type.trim().isEmpty()) {
                            validTypes.add(type.trim());
                        }
                    }
                }
                if (validTypes.size() == 1) {
                    intent.setType(validTypes.get(0));
                } else {
                    intent.setType("*/*");
                    if (validTypes.size() > 1) {
                        intent.putExtra(Intent.EXTRA_MIME_TYPES, validTypes.toArray(new String[0]));
                    }
                }
                if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择文件"), REQUEST_FILE_CHOOSER);
                    return true;
                } catch (ActivityNotFoundException e) {
                    clearPendingFileChooser();
                    Toast.makeText(MainActivity.this, "未找到可用的文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (request == null) {
                    return;
                }
                Uri origin = request.getOrigin();
                if (origin == null || !shouldStayInApp(origin)) {
                    request.deny();
                    return;
                }
                List<String> needed = new ArrayList<>();
                for (String resource : request.getResources()) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                            needed.add(Manifest.permission.RECORD_AUDIO);
                        }
                    } else if (!PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(resource)) {
                        request.deny();
                        return;
                    }
                }
                if (needed.isEmpty()) {
                    request.grant(request.getResources());
                } else {
                    pendingWebPermission = request;
                    requestPermissions(needed.toArray(new String[0]), REQUEST_MEDIA_PERMISSIONS);
                }
            }
        };
    }

    private DownloadListener createDownloadListener() {
        return (url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) {
                Toast.makeText(this, "当前文件格式暂不支持直接下载", Toast.LENGTH_SHORT).show();
                return;
            }
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
                req.setMimeType(mimeType);
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null && !cookies.isEmpty()) {
                    req.addRequestHeader("Cookie", cookies);
                }
                if (userAgent != null && !userAgent.isEmpty()) {
                    req.addRequestHeader("User-Agent", userAgent);
                }
                req.setTitle(filename);
                req.setDescription("Antigravity 下载");
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
                DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                if (dm != null) {
                    dm.enqueue(req);
                    Toast.makeText(this, "开始下载：" + filename, Toast.LENGTH_SHORT).show();
                }
            } catch (Exception e) {
                openExternalUri(Uri.parse(url));
            }
        };
    }

    private boolean shouldStayInApp(Uri uri) {
        String host = uri.getHost();
        if (host == null) {
            return false;
        }
        String h = host.toLowerCase(Locale.US);
        if (h.equals("antigravity.google.com") || h.endsWith(".antigravity.google.com")) {
            return true;
        }
        if (h.equals("antigravity.google") || h.endsWith(".antigravity.google")) {
            return true;
        }
        if (h.equals("accounts.google.com")
                || h.equals("accounts.youtube.com")
                || h.equals("myaccount.google.com")
                || h.equals("gds.google.com")
                || h.equals("consent.google.com")
                || h.equals("ogs.google.com")
                || h.equals("apis.google.com")
                || h.equals("drive.google.com")
                || h.equals("docs.google.com")
                || h.equals("ssl.gstatic.com")
                || h.equals("www.gstatic.com")) {
            return true;
        }
        if (h.equals("github.com")) {
            String path = uri.getPath();
            return path != null && (path.startsWith("/login") || path.startsWith("/sessions"));
        }
        return false;
    }

    private void syncSystemThemeWithPage(WebView view) {
        if (view == null) {
            return;
        }
        String script = "(function(){"
                + "function opaque(c){if(!c)return '';var s=c.trim().toLowerCase();"
                + "if(s==='transparent'||s==='rgba(0, 0, 0, 0)'||s==='rgba(0,0,0,0)')return '';"
                + "var m=s.match(/^rgba\\([^,]+,[^,]+,[^,]+,\\s*([0-9.]+)\\)$/);if(m&&parseFloat(m[1])<=0.05)return '';"
                + "return c;}"
                + "var el=document.elementFromPoint(Math.floor(window.innerWidth/2), 2);"
                + "while(el){var bg=opaque(getComputedStyle(el).backgroundColor);if(bg)return bg;el=el.parentElement;}"
                + "var bodyBg=document.body?opaque(getComputedStyle(document.body).backgroundColor):'';"
                + "if(bodyBg)return bodyBg;"
                + "var htmlBg=document.documentElement?opaque(getComputedStyle(document.documentElement).backgroundColor):'';"
                + "if(htmlBg)return htmlBg;"
                + "var meta=document.querySelector('meta[name=\"theme-color\"]');"
                + "return (meta&&meta.content)?meta.content:'';"
                + "})();";
        view.evaluateJavascript(script, raw -> {
            Integer parsed = parseCssColor(raw);
            if (parsed != null) {
                applySystemBarAppearance(parsed);
            }
        });
    }

    private Integer parseCssColor(String jsResult) {
        if (jsResult == null) {
            return null;
        }
        String s = jsResult.trim();
        if (s.length() >= 2 && s.startsWith("\"") && s.endsWith("\"")) {
            s = s.substring(1, s.length() - 1).trim();
        }
        if (s.isEmpty() || "null".equalsIgnoreCase(s) || "transparent".equalsIgnoreCase(s)) {
            return null;
        }
        if (s.startsWith("#")) {
            try {
                if (s.length() == 4) {
                    char r = s.charAt(1), g = s.charAt(2), b = s.charAt(3);
                    s = "#" + r + r + g + g + b + b;
                }
                return Color.parseColor(s);
            } catch (IllegalArgumentException ignored) {
                return null;
            }
        }
        if (s.startsWith("rgb(") || s.startsWith("rgba(")) {
            int open = s.indexOf('(');
            int close = s.indexOf(')');
            if (open > 0 && close > open) {
                String[] parts = s.substring(open + 1, close).split(",");
                if (parts.length >= 3) {
                    try {
                        int r = Integer.parseInt(parts[0].trim());
                        int g = Integer.parseInt(parts[1].trim());
                        int b = Integer.parseInt(parts[2].trim());
                        if (parts.length >= 4 && Float.parseFloat(parts[3].trim()) <= 0.05f) {
                            return null;
                        }
                        return Color.rgb(r, g, b);
                    } catch (NumberFormatException ignored) {
                        return null;
                    }
                }
            }
        }
        return null;
    }

    private void applySystemBarAppearance(int color) {
        currentSurfaceColor = color;
        if (rootLayout != null) {
            rootLayout.setBackgroundColor(color);
        }
        if (contentLayout != null) {
            contentLayout.setBackgroundColor(color);
        }
        if (webView != null) {
            webView.setBackgroundColor(color);
        }
        Window window = getWindow();
        window.setStatusBarColor(color);
        window.setNavigationBarColor(color);

        double luminance = (0.299 * Color.red(color) + 0.587 * Color.green(color) + 0.114 * Color.blue(color)) / 255.0;
        boolean lightSurface = luminance > 0.62;

        if (Build.VERSION.SDK_INT >= 30) {
            View decor = window.getDecorView();
            WindowInsetsController controller = decor != null ? window.getInsetsController() : null;
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(lightSurface ? mask : 0, mask);
            }
        } else {
            View decor = window.getDecorView();
            int flags = decor.getSystemUiVisibility();
            if (lightSurface) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            } else {
                flags &= ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
            }
            decor.setSystemUiVisibility(flags);
        }
    }

    private void dismissSplash() {
        if (splashDismissed || splashOverlay == null) {
            return;
        }
        splashDismissed = true;
        mainHandler.removeCallbacks(splashFallback);
        splashOverlay.animate()
                .alpha(0f)
                .setDuration(200L)
                .withEndAction(() -> splashOverlay.setVisibility(View.GONE))
                .start();
    }

    private void showErrorOverlay(String detail) {
        if (errorDetailView != null) {
            errorDetailView.setText(detail);
        }
        if (errorOverlay != null) {
            errorOverlay.setVisibility(View.VISIBLE);
        }
        if (progressBar != null) {
            progressBar.setVisibility(View.GONE);
        }
    }

    private void hideErrorOverlay() {
        if (errorOverlay != null && errorOverlay.getVisibility() != View.GONE) {
            errorOverlay.setVisibility(View.GONE);
        }
    }

    private void closePopupWebView() {
        if (popupWebView != null) {
            popupHost.removeAllViews();
            popupHost.setVisibility(View.GONE);
            popupWebView.stopLoading();
            popupWebView.destroy();
            popupWebView = null;
        }
    }

    private void openExternalUri(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (ActivityNotFoundException ignored) {
            Toast.makeText(this, "没有找到可打开该链接的应用", Toast.LENGTH_SHORT).show();
        }
    }

    private void clearPendingFileChooser() {
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
    }

    private Uri[] extractSelectedUris(Intent data) {
        ClipData clip = data.getClipData();
        if (clip != null && clip.getItemCount() > 0) {
            List<Uri> uris = new ArrayList<>();
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri uri = clip.getItemAt(i).getUri();
                if (uri != null) {
                    uris.add(uri);
                }
            }
            return uris.isEmpty() ? null : uris.toArray(new Uri[0]);
        }
        Uri single = data.getData();
        return single != null ? new Uri[]{single} : null;
    }

    private String resolveIntentUrl(Intent intent) {
        if (intent == null) {
            return null;
        }
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
            Uri uri = intent.getData();
            if ("https".equalsIgnoreCase(uri.getScheme()) && shouldStayInApp(uri)) {
                return uri.toString();
            }
        }
        return null;
    }

    private String buildDesktopLayoutUserAgent(String mobileUa) {
        if (mobileUa == null || mobileUa.isEmpty()) {
            return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
        }
        String chromeToken = "Chrome/131.0.0.0";
        int idx = mobileUa.indexOf("Chrome/");
        if (idx >= 0) {
            int end = mobileUa.indexOf(' ', idx);
            chromeToken = end > idx ? mobileUa.substring(idx, end) : mobileUa.substring(idx);
        }
        return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) " + chromeToken + " Safari/537.36";
    }

    private boolean applyUserAgentForUrl(WebView view, String url) {
        if (view == null || defaultUserAgent == null) {
            return false;
        }
        // Standard "Request Desktop Site" layout mode on antigravity.google.com so the web app
        // renders its full responsive desktop sidebar (New Conversation, Projects, Conversations, Settings).
        // Always keep Android WebView's unmodified default UA for accounts.google.com sign-in.
        String desired = isAntigravityWebUrl(url) ? desktopLayoutUserAgent : defaultUserAgent;
        WebSettings settings = view.getSettings();
        String current = settings.getUserAgentString();
        if (!desired.equals(current)) {
            settings.setUserAgentString(desired);
            return true;
        }
        return false;
    }

    private boolean isAntigravityWebUrl(String url) {
        if (url == null) {
            return false;
        }
        Uri uri = Uri.parse(url);
        String host = uri.getHost();
        if (host == null) {
            return false;
        }
        String h = host.toLowerCase(Locale.US);
        return h.equals("antigravity.google.com") || h.endsWith(".antigravity.google.com");
    }

    private void refreshEnhancerInCurrentPage() {
        if (webView == null || mainFrameHasError) {
            return;
        }
        String url = webView.getUrl();
        if (isAntigravityWebUrl(url)) {
            injectEnhancerIfApplicable(webView, url);
            syncSystemThemeWithPage(webView);
        }
    }

    private void scheduleEnhancerRecovery() {
        mainHandler.removeCallbacks(enhancerRecovery);
        mainHandler.postDelayed(enhancerRecovery, 650L);
        mainHandler.postDelayed(enhancerRecovery, 2400L);
    }

    private void injectEnhancerIfApplicable(WebView view, String url) {
        if (view == null || enhancerScript == null || enhancerScript.isEmpty()) {
            return;
        }
        if (isAntigravityWebUrl(url) && isAntigravityWebUrl(view.getUrl())) {
            view.evaluateJavascript(enhancerScript, null);
        }
    }

    private String loadAssetText(String name) {
        try (InputStream in = getAssets().open(name);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int len;
            while ((len = in.read(buf)) != -1) {
                out.write(buf, 0, len);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception ignored) {
            return null;
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
