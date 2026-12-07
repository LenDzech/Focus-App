package io.github.lendzech.focus;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.text.DateFormat;
import java.util.Date;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Follows the plan the app made (src/notifyPlan.ts) while the app is closed: the live countdown in the notification shade for the
 * current phase, and the alerts and reminders at their times. One exact alarm is kept for the next thing due; when it fires,
 * FocusAlarmReceiver posts what is due, updates the countdown and sets the next alarm. Alerts missed while the phone was off are
 * not sent late.
 */
final class FocusNotifier {
    static final String PREFS = "focus_notify";
    static final int TIMER_ID = 1001;
    static final String CH_TIMER = "timer", CH_ALERTS = "alerts", CH_REMINDERS = "reminders";
    private static final long STALE_MS = 10 * 60_000L; // an alert more than 10 minutes late is dropped, not sent

    private FocusNotifier() {}

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel timer = new NotificationChannel(CH_TIMER, "Timer", NotificationManager.IMPORTANCE_LOW);
        timer.setDescription("The countdown of a running focus session or break.");
        timer.setShowBadge(false);
        timer.setSound(null, null);
        NotificationChannel alerts = new NotificationChannel(CH_ALERTS, "Session and break alerts", NotificationManager.IMPORTANCE_HIGH);
        alerts.setDescription("When a focus session or break ends, and when a scheduled session is due.");
        NotificationChannel reminders = new NotificationChannel(CH_REMINDERS, "Reminders", NotificationManager.IMPORTANCE_DEFAULT);
        reminders.setDescription("Focus reminders and reminders about unfinished material.");
        nm.createNotificationChannel(timer);
        nm.createNotificationChannel(alerts);
        nm.createNotificationChannel(reminders);
    }

    static boolean canNotify(Context c) {
        return Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    /** Stores a new plan and applies it at once (from the app). */
    static void setPlan(Context c, String json) {
        prefs(c).edit().putString("plan", json).putLong("posted", System.currentTimeMillis()).apply();
        apply(c, System.currentTimeMillis(), false);
    }

    static JSONObject plan(Context c) {
        try { return new JSONObject(prefs(c).getString("plan", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    private static PendingIntent openApp(Context c, int code) {
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Shows the countdown for the phase running now (or the paused one), posts the alerts that are due, and sets the next alarm. */
    static void apply(Context c, long now, boolean postDue) {
        channels(c);
        JSONObject p = plan(c);
        NotificationManagerCompat nm = NotificationManagerCompat.from(c);
        boolean can = canNotify(c);
        // alerts that came due since the last time we looked
        long posted = prefs(c).getLong("posted", now);
        JSONArray alerts = p.optJSONArray("alerts");
        if (postDue && alerts != null && can) {
            for (int i = 0; i < alerts.length(); i++) {
                JSONObject a = alerts.optJSONObject(i);
                if (a == null) continue;
                long at = a.optLong("at");
                if (at <= posted || at > now || now - at > STALE_MS) continue;
                NotificationCompat.Builder b = new NotificationCompat.Builder(c, a.optString("channel", CH_ALERTS))
                    .setSmallIcon(R.drawable.ic_stat_focus)
                    .setContentTitle(a.optString("title"))
                    .setContentText(a.optString("body"))
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(a.optString("body")))
                    .setAutoCancel(true)
                    .setWhen(at)
                    .setShowWhen(true)
                    .setCategory(CH_REMINDERS.equals(a.optString("channel")) ? NotificationCompat.CATEGORY_REMINDER : NotificationCompat.CATEGORY_ALARM)
                    .setPriority(CH_ALERTS.equals(a.optString("channel")) ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT)
                    .setContentIntent(openApp(c, 2));
                try { nm.notify(a.optString("id").hashCode(), b.build()); } catch (SecurityException ignored) { /* permission withdrawn */ }
            }
        }
        prefs(c).edit().putLong("posted", Math.max(posted, now)).apply();

        // the countdown
        JSONObject cur = null;
        JSONArray phases = p.optJSONArray("phases");
        long nextChange = Long.MAX_VALUE;
        if (phases != null) {
            for (int i = 0; i < phases.length(); i++) {
                JSONObject ph = phases.optJSONObject(i);
                if (ph == null) continue;
                long s = ph.optLong("start"), e = ph.optLong("end");
                if (s <= now && now < e && cur == null) cur = ph;
                if (s > now) nextChange = Math.min(nextChange, s);
                if (e > now) nextChange = Math.min(nextChange, e);
            }
        }
        JSONObject paused = p.optJSONObject("paused");
        if (can && cur != null) {
            long end = cur.optLong("end");
            String kind = "focus".equals(cur.optString("kind")) ? "Focus session" : "Break";
            String ends = DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(end));
            NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_TIMER)
                .setSmallIcon(R.drawable.ic_stat_focus)
                .setContentTitle(cur.optString("title", kind))
                .setContentText(kind + " · ends at " + ends + (cur.optBoolean("auto") ? " · Auto-Pomodoro" : ""))
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setWhen(end)
                .setShowWhen(true)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(openApp(c, 1));
            try { nm.notify(TIMER_ID, b.build()); } catch (SecurityException ignored) { /* permission withdrawn */ }
        } else if (can && paused != null) {
            long left = paused.optLong("remainingMs");
            String txt = String.format(java.util.Locale.getDefault(), "%d:%02d left. Open Focus to resume.", left / 60_000, (left / 1000) % 60);
            NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_TIMER)
                .setSmallIcon(R.drawable.ic_stat_focus)
                .setContentTitle(paused.optString("title", "Paused"))
                .setContentText(txt)
                .setShowWhen(false)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(openApp(c, 1));
            try { nm.notify(TIMER_ID, b.build()); } catch (SecurityException ignored) { /* permission withdrawn */ }
        } else {
            nm.cancel(TIMER_ID);
        }

        // the next alarm: the next phase change or alert, whichever comes first
        if (alerts != null) for (int i = 0; i < alerts.length(); i++) { JSONObject a = alerts.optJSONObject(i); if (a != null && a.optLong("at") > now) nextChange = Math.min(nextChange, a.optLong("at")); }
        arm(c, nextChange == Long.MAX_VALUE ? -1 : nextChange);
    }

    private static void arm(Context c, long at) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        Intent i = new Intent(c, FocusAlarmReceiver.class).setAction(FocusAlarmReceiver.ACTION_DUE);
        PendingIntent pi = PendingIntent.getBroadcast(c, 7, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        am.cancel(pi);
        if (at < 0) return;
        boolean exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
        if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi); // within a few minutes when exact alarms are not allowed
    }
}
