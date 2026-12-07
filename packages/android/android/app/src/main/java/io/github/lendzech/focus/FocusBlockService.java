package io.github.lendzech.focus;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Intent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Focus's site and app gate on the phone. It looks only at the apps in the rulebook and at Chrome and Brave, and in those browsers only at
 * the address bar. When a blocked app or site comes up, it opens Focus on the gate page for it (where a quiz can unlock it, as on the
 * computer). It keeps nothing and sends nothing. You can turn it off in Android settings at any time.
 */
public class FocusBlockService extends AccessibilityService {
    private static volatile FocusBlockService running;
    private String lastKey = ""; private long lastAt = 0, lastCheck = 0; private String lastPkg = "";
    private static final long REPEAT_MS = 2500;  // the same gate is not reopened within this time (avoids flicker while leaving)
    private static final long THROTTLE_MS = 300; // browser content changes are looked at this often at most

    static boolean isRunning() { return running != null; }

    /** Called when the rulebook changes: listen to the browsers and the listed apps only. */
    static void refresh() { FocusBlockService s = running; if (s != null) s.listen(); }

    private void listen() {
        AccessibilityServiceInfo info = getServiceInfo(); if (info == null) return;
        FocusBlockRules r = FocusBlockRules.get(this);
        Set<String> pk = new LinkedHashSet<>(r.browsers);
        java.util.Collections.addAll(pk, r.pkgs);
        info.packageNames = pk.isEmpty() ? new String[] { getPackageName() } : pk.toArray(new String[0]);
        setServiceInfo(info);
    }

    @Override protected void onServiceConnected() { running = this; listen(); }
    @Override public boolean onUnbind(Intent intent) { running = null; return super.onUnbind(intent); }
    @Override public void onDestroy() { running = null; super.onDestroy(); }
    @Override public void onInterrupt() { }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent e) {
        if (e == null || e.getPackageName() == null) return;
        String pkg = e.getPackageName().toString();
        if (pkg.equals(getPackageName())) return;
        long now = System.currentTimeMillis();
        FocusBlockRules r = FocusBlockRules.get(this);
        if (r.isListedApp(pkg)) {
            if (e.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && r.blockedApp(pkg, now)) gate("app:" + pkg, "https://app.focus.invalid/" + pkg);
            return;
        }
        if (!r.browsers.contains(pkg)) return;
        if (pkg.equals(lastPkg) && now - lastCheck < THROTTLE_MS && e.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return;
        lastPkg = pkg; lastCheck = now;
        AccessibilityNodeInfo root = getRootInActiveWindow(); if (root == null) return;
        try {
            List<AccessibilityNodeInfo> bars = root.findAccessibilityNodeInfosByViewId(pkg + ":id/url_bar");
            if (bars == null || bars.isEmpty()) return;
            AccessibilityNodeInfo bar = bars.get(0);
            if (bar.isFocused()) return; // being typed in: wait until a page loads
            CharSequence text = bar.getText();
            String host = FocusBlockRules.hostOfBar(text); if (host == null) return;
            String domain = r.blockedSite(host, now);
            if (domain != null) { String t = text.toString().trim(); gate(domain, t.matches("(?i)^https?://.*") ? t : "https://" + t); }
        } catch (Exception ignored) { /* the browser's screen changed under us; the next event looks again */ }
    }

    private void gate(String key, String url) {
        long now = System.currentTimeMillis();
        if (key.equals(lastKey) && now - lastAt < REPEAT_MS) return;
        lastKey = key; lastAt = now;
        Intent i = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(MainActivity.EXTRA_GATE_SITE, key).putExtra(MainActivity.EXTRA_GATE_URL, url);
        startActivity(i);
    }
}
