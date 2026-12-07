package io.github.lendzech.focus;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FocusLinkPlugin.class); // Wi-Fi link to the desktop app
        registerPlugin(FocusNotifyPlugin.class); // the timer and reminders in notifications
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
