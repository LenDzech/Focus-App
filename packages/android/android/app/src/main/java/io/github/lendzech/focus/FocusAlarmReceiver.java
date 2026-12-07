package io.github.lendzech.focus;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Wakes for the next planned change (posting what is due), and after a restart, an update or a clock change (re-arming only). */
public class FocusAlarmReceiver extends BroadcastReceiver {
    static final String ACTION_DUE = "io.github.lendzech.focus.DUE";

    @Override
    public void onReceive(Context context, Intent intent) {
        boolean due = ACTION_DUE.equals(intent.getAction());
        if (!due) FocusNotifier.prefs(context).edit().putLong("posted", System.currentTimeMillis()).apply(); // nothing missed is sent late
        FocusNotifier.apply(context, System.currentTimeMillis(), due);
    }
}
