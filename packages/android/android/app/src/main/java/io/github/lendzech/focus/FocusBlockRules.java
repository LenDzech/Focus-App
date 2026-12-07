package io.github.lendzech.focus;

import android.content.Context;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The rulebook the app hands over (src/blockRules.ts buildRulebook), and the same checks as blockedSite / blockedApp there:
 * a listed site or app is blocked unless its own unlock runs, or the moment falls in an "everything open" stretch.
 */
final class FocusBlockRules {
    static final String PREFS = "focus_block";
    private static volatile FocusBlockRules cached;
    private static volatile String cachedJson = "";

    final String[] domains; final boolean[] subs; final long[] siteOpen;
    final String[] pkgs; final String[] labels; final long[] appOpen;
    final long[][] open; final Set<String> browsers = new HashSet<>();

    private FocusBlockRules(JSONObject j) {
        JSONArray s = j.optJSONArray("sites"), a = j.optJSONArray("apps"), o = j.optJSONArray("open"), b = j.optJSONArray("browsers");
        int ns = s == null ? 0 : s.length(), na = a == null ? 0 : a.length(), no = o == null ? 0 : o.length();
        domains = new String[ns]; subs = new boolean[ns]; siteOpen = new long[ns];
        for (int i = 0; i < ns; i++) { JSONObject x = s.optJSONObject(i); domains[i] = x.optString("domain").toLowerCase(Locale.ROOT); subs[i] = x.optBoolean("sub"); siteOpen[i] = x.optLong("openUntil"); }
        pkgs = new String[na]; labels = new String[na]; appOpen = new long[na];
        for (int i = 0; i < na; i++) { JSONObject x = a.optJSONObject(i); pkgs[i] = x.optString("pkg"); labels[i] = x.optString("label"); appOpen[i] = x.optLong("openUntil"); }
        open = new long[no][2];
        for (int i = 0; i < no; i++) { JSONArray w = o.optJSONArray(i); open[i][0] = w.optLong(0); open[i][1] = w.optLong(1); }
        if (b != null) for (int i = 0; i < b.length(); i++) browsers.add(b.optString(i));
    }

    static synchronized void store(Context c, String json) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("rules", json).apply();
        cached = null;
    }

    static FocusBlockRules get(Context c) {
        String json = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("rules", "{}");
        FocusBlockRules r = cached;
        if (r != null && json.equals(cachedJson)) return r;
        try { r = new FocusBlockRules(new JSONObject(json)); } catch (Exception e) { r = new FocusBlockRules(new JSONObject()); }
        cached = r; cachedJson = json; return r;
    }

    private boolean inOpen(long t) { for (long[] w : open) if (w[0] <= t && t < w[1]) return true; return false; }

    /** The listed domain blocking this host at time t, or null. */
    String blockedSite(String host, long t) {
        String h = host.toLowerCase(Locale.ROOT);
        for (int i = 0; i < domains.length; i++) {
            if (h.equals(domains[i]) || (subs[i] && h.endsWith("." + domains[i]))) return siteOpen[i] > t || inOpen(t) ? null : domains[i];
        }
        return null;
    }

    boolean isListedApp(String pkg) { for (String p : pkgs) if (p.equals(pkg)) return true; return false; }

    boolean blockedApp(String pkg, long t) {
        for (int i = 0; i < pkgs.length; i++) if (pkgs[i].equals(pkg)) return !(appOpen[i] > t) && !inOpen(t);
        return false;
    }

    /** The host in a browser's address bar, or null for a search or an empty bar (same as hostOfBar in blockRules.ts). */
    static String hostOfBar(CharSequence text) {
        if (text == null) return null;
        String t = text.toString().trim().toLowerCase(Locale.ROOT);
        if (t.isEmpty() || t.matches(".*\\s.*")) return null;
        t = t.replaceFirst("^[a-z][a-z0-9+.-]*://", "");
        String h = t.split("[/?#]", 2)[0].replaceFirst("^[^@]*@", "").replaceFirst(":\\d+$", "").replaceFirst("\\.$", "");
        return h.matches("[a-z0-9-]+(\\.[a-z0-9-]+)+") ? h : null;
    }
}
