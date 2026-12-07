package io.github.lendzech.focus;

import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.provider.Settings;
import android.text.TextUtils;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Blocking on the phone, for the app's pages: hands over the rulebook, reports the gate's state, lists apps, opens settings and links. */
@CapacitorPlugin(name = "FocusBlock")
public class FocusBlockPlugin extends Plugin {
    @PluginMethod
    public void setRules(PluginCall call) {
        FocusBlockRules.store(getContext(), call.getString("rules", "{}"));
        FocusBlockService.refresh();
        call.resolve();
    }

    /** Whether the gate is turned on in Android's accessibility settings (and running). */
    @PluginMethod
    public void status(PluginCall call) {
        String on = Settings.Secure.getString(getContext().getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        String me = new ComponentName(getContext(), FocusBlockService.class).flattenToString();
        boolean enabled = false;
        if (on != null) { TextUtils.SimpleStringSplitter sp = new TextUtils.SimpleStringSplitter(':'); sp.setString(on); for (String s : sp) if (s.equalsIgnoreCase(me)) enabled = true; }
        JSObject r = new JSObject();
        r.put("enabled", enabled);
        r.put("running", FocusBlockService.isRunning());
        call.resolve(r);
    }

    @PluginMethod
    public void openAccessibility(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    /** App info, where "Allow restricted settings" is (in the ⋮ menu) for apps installed outside a store. */
    @PluginMethod
    public void openAppInfo(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    /** The apps on the home screen (name and package), for choosing which to gate. */
    @PluginMethod
    public void listApps(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> found = pm.queryIntentActivities(main, 0);
        List<String[]> out = new ArrayList<>();
        for (ResolveInfo ri : found) {
            String pkg = ri.activityInfo.packageName;
            if (pkg.equals(getContext().getPackageName())) continue;
            out.add(new String[] { pkg, String.valueOf(ri.loadLabel(pm)) });
        }
        Collections.sort(out, (a, b) -> a[1].compareToIgnoreCase(b[1]));
        JSArray arr = new JSArray(); String prev = "";
        for (String[] a : out) { if (a[0].equals(prev)) continue; prev = a[0]; JSObject o = new JSObject(); o.put("pkg", a[0]); o.put("label", a[1]); arr.put(o); }
        JSObject r = new JSObject(); r.put("apps", arr); call.resolve(r);
    }

    @PluginMethod
    public void launchApp(PluginCall call) {
        Intent i = getContext().getPackageManager().getLaunchIntentForPackage(call.getString("pkg", ""));
        if (i == null) { call.reject("That app is not installed.", "NOT_FOUND"); return; }
        getContext().startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        call.resolve();
    }

    /** Opens a web address in the browser (not inside Focus). */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.matches("(?i)^https?://.*")) { call.reject("Only web addresses can be opened.", "BAD_URL"); return; }
        try { getContext().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); call.resolve(); }
        catch (Exception e) { call.reject("No browser could open it.", "NO_BROWSER"); }
    }
}
