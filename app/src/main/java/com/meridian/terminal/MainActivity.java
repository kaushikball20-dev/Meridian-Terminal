package com.meridian.terminal;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private static final String APP_URL =
        "https://ais-pre-upolwstjcrvk5eoeydkvya-128362817739.asia-east1.run.app";

    private WebView webView;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF0B111A);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.addJavascriptInterface(new CsvBridge(), "AndroidCsvBridge");

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                injectBlobCsvHook(view);
            }

            @Override
            public void onReceivedError(
                WebView view,
                WebResourceRequest request,
                WebResourceError error
            ) {
                if (request != null && request.isForMainFrame()) {
                    view.loadUrl("file:///android_asset/offline.html");
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request == null || request.getUrl() == null) return false;
                Uri uri = request.getUrl();
                String host = uri.getHost();
                if (host != null && (
                    host.endsWith("run.app") ||
                    host.endsWith("firebaseapp.com") ||
                    host.endsWith("google.com") ||
                    host.endsWith("googleusercontent.com")
                )) {
                    return false;
                }
                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                startActivity(intent);
                return true;
            }
        });

        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(
                String url,
                String userAgent,
                String contentDisposition,
                String mimetype,
                long contentLength
            ) {
                if (url != null && url.startsWith("blob:")) {
                    String js =
                        "fetch('" + url + "').then(r=>r.text()).then(t=>window.AndroidCsvBridge.saveCsv('meridian-export.csv', t));";
                    webView.evaluateJavascript(js, null);
                }
            }
        });

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(APP_URL);
        }
    }

    private void injectBlobCsvHook(WebView view) {
        String script =
            "(function(){" +
            "if(window.__androidCsvHooked)return;" +
            "window.__androidCsvHooked=true;" +
            "var origClick=HTMLAnchorElement.prototype.click;" +
            "HTMLAnchorElement.prototype.click=function(){" +
            "if(this.href&&this.href.indexOf('blob:')===0&&this.download){" +
            "var fname=this.download||'meridian-export.csv';" +
            "fetch(this.href).then(function(r){return r.text();}).then(function(txt){" +
            "window.AndroidCsvBridge.saveCsv(fname, txt);" +
            "});return;}" +
            "return origClick.apply(this,arguments);};" +
            "})();";
        view.evaluateJavascript(script, null);
    }

    private class CsvBridge {
        @JavascriptInterface
        public void saveCsv(String filename, String content) {
            runOnUiThread(() -> writeCsvToDownloads(filename, content));
        }
    }

    private void writeCsvToDownloads(String filename, String content) {
        try {
            String safeName = (filename == null || filename.isEmpty()) ? "meridian-export.csv" : filename;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, "text/csv");
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri != null) {
                    try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                        if (os != null) {
                            os.write(content.getBytes(StandardCharsets.UTF_8));
                        }
                    }
                    Toast.makeText(this, "Saved " + safeName + " to Downloads", Toast.LENGTH_SHORT).show();
                }
            } else {
                Toast.makeText(this, "CSV export ready (" + safeName + ")", Toast.LENGTH_SHORT).show();
            }
        } catch (Exception e) {
            Toast.makeText(this, "Unable to save CSV: " + e.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
