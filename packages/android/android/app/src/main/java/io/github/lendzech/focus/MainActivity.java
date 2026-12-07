package io.github.lendzech.focus;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    static final String EXTRA_GATE_SITE = "io.github.lendzech.focus.GATE_SITE";
    static final String EXTRA_GATE_URL = "io.github.lendzech.focus.GATE_URL";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FocusLinkPlugin.class); // Wi-Fi link to the desktop app
        registerPlugin(FocusNotifyPlugin.class); // the timer and reminders in notifications
        registerPlugin(FocusBlockPlugin.class); // the site and app gate
        super.onCreate(savedInstanceState);
        openGate(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openGate(intent);
    }

    /** Opened by the gate service for a blocked site or app: show its gate page (blocked.html, as in the browser extension). */
    private void openGate(Intent intent) {
        if (intent == null || getBridge() == null) return;
        String site = intent.getStringExtra(EXTRA_GATE_SITE), url = intent.getStringExtra(EXTRA_GATE_URL);
        if (site == null || !site.matches("^(app:[A-Za-z0-9_.]+|[a-z0-9.-]+)$")) return;
        intent.removeExtra(EXTRA_GATE_SITE);
        String path = "/blocked.html?site=" + Uri.encode(site) + "&url=" + (url == null ? "" : url.replace("#", "%23"));
        getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(getBridge().getLocalUrl() + path));
    }
}
