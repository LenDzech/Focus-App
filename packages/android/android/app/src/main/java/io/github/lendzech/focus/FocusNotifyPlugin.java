package io.github.lendzech.focus;

import android.app.AlarmManager;
import android.content.Context;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Notifications for the phone app: the app hands over its plan (src/notifyPlan.ts) and FocusNotifier follows it. */
@CapacitorPlugin(name = "FocusNotify", permissions = { @Permission(strings = { "android.permission.POST_NOTIFICATIONS" }, alias = "notifications") })
public class FocusNotifyPlugin extends Plugin {
    @Override
    public void load() { FocusNotifier.channels(getContext()); }

    @PluginMethod
    public void setPlan(PluginCall call) {
        FocusNotifier.setPlan(getContext(), call.getString("plan", "{}"));
        call.resolve();
    }

    private JSObject status() {
        JSObject r = new JSObject();
        r.put("granted", FocusNotifier.canNotify(getContext()));
        AlarmManager am = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
        r.put("exact", Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms());
        return r;
    }

    @PluginMethod
    public void status(PluginCall call) { call.resolve(status()); }

    @PluginMethod
    public void request(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) { call.resolve(status()); return; }
        requestPermissionForAlias("notifications", call, "onAsked");
    }

    @PermissionCallback
    private void onAsked(PluginCall call) {
        FocusNotifier.apply(getContext(), System.currentTimeMillis(), false); // show the countdown at once if one is running
        call.resolve(status());
    }
}
