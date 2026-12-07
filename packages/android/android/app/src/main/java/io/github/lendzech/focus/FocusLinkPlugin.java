package io.github.lendzech.focus;

import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The phone's network access for syncing with the Focus desktop app over Wi-Fi (the encryption and the protocol live in the web layer:
 * phoneTunnel.ts and @focus/core pairing.ts; this class only moves bytes).
 * - discover: sends a small UDP datagram as a broadcast on the local network (and to known addresses) and collects the answers;
 * - open / send / close: one TCP connection per link, newline-separated text both ways; lines arrive as "line" events, the end as "closed".
 * Only local-network addresses are contacted. On Android 17 and newer this needs the local network permission, asked for at pairing.
 */
@CapacitorPlugin(
    name = "FocusLink",
    permissions = { @Permission(strings = { FocusLinkPlugin.LOCAL_NETWORK }, alias = "localNetwork") }
)
public class FocusLinkPlugin extends Plugin {
    static final String LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK";
    private static final int API_LOCAL_NETWORK = 37; // Android 17: local network access becomes a runtime permission
    private static final int MAX_LINE = 8_000_000;
    private final ExecutorService io = Executors.newCachedThreadPool();
    private final ExecutorService writer = Executors.newSingleThreadExecutor(); // one thread, so lines leave in the order they were sent
    private final Map<String, Socket> links = new ConcurrentHashMap<>();

    private boolean needsPermission() { return Build.VERSION.SDK_INT >= API_LOCAL_NETWORK && getPermissionState("localNetwork") != PermissionState.GRANTED; }

    @PluginMethod
    public void localNetworkStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("needed", Build.VERSION.SDK_INT >= API_LOCAL_NETWORK);
        r.put("granted", !needsPermission());
        call.resolve(r);
    }

    @PluginMethod
    public void requestLocalNetwork(PluginCall call) {
        if (!needsPermission()) { JSObject r = new JSObject(); r.put("granted", true); call.resolve(r); return; }
        requestPermissionForAlias("localNetwork", call, "onLocalNetwork");
    }

    @PermissionCallback
    private void onLocalNetwork(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", !needsPermission());
        call.resolve(r);
    }

    /** True for private IPv4, link-local, loopback and IPv6 unique-local or link-local addresses. */
    static boolean isLocal(InetAddress a) {
        if (a.isLoopbackAddress() || a.isLinkLocalAddress() || a.isSiteLocalAddress()) return true;
        byte[] b = a.getAddress();
        return b.length == 16 && (b[0] & 0xfe) == 0xfc; // fc00::/7
    }

    @PluginMethod
    public void discover(PluginCall call) {
        if (needsPermission()) { call.reject("Focus needs the local network permission to find your computer.", "LOCAL_NETWORK"); return; }
        final int port = call.getInt("port", 47616), timeoutMs = Math.max(200, Math.min(call.getInt("timeoutMs", 1500), 5000));
        final String payload = call.getString("payload", "");
        final JSArray also = call.getArray("alsoTo", new JSArray());
        io.execute(() -> {
            JSArray replies = new JSArray();
            try (DatagramSocket s = new DatagramSocket()) {
                s.setBroadcast(true);
                byte[] data = payload.getBytes(StandardCharsets.UTF_8);
                Set<InetAddress> targets = new LinkedHashSet<>();
                targets.add(InetAddress.getByName("255.255.255.255"));
                for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    if (!ni.isUp() || ni.isLoopback()) continue;
                    for (InterfaceAddress ia : ni.getInterfaceAddresses()) if (ia.getBroadcast() != null) targets.add(ia.getBroadcast());
                }
                for (int i = 0; i < also.length(); i++) {
                    try { InetAddress a = InetAddress.getByName(also.getString(i)); if (isLocal(a)) targets.add(a); } catch (Exception ignored) { /* skip a bad address */ }
                }
                for (InetAddress t : targets) {
                    try { s.send(new DatagramPacket(data, data.length, t, port)); } catch (Exception ignored) { /* one network may refuse broadcasts */ }
                }
                long end = System.currentTimeMillis() + timeoutMs;
                byte[] buf = new byte[4096];
                while (true) {
                    long left = end - System.currentTimeMillis();
                    if (left <= 0) break;
                    s.setSoTimeout((int) left);
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    try { s.receive(p); } catch (SocketTimeoutException e) { break; }
                    if (!isLocal(p.getAddress())) continue;
                    JSObject r = new JSObject();
                    r.put("address", p.getAddress().getHostAddress());
                    r.put("data", new String(p.getData(), p.getOffset(), p.getLength(), StandardCharsets.UTF_8));
                    replies.put(r);
                }
            } catch (Exception e) {
                call.reject("Could not search the local network: " + e.getMessage(), "NETWORK");
                return;
            }
            JSObject out = new JSObject();
            out.put("replies", replies);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        if (needsPermission()) { call.reject("Focus needs the local network permission to reach your computer.", "LOCAL_NETWORK"); return; }
        final String host = call.getString("host", "");
        final int port = call.getInt("port", 47615), timeoutMs = Math.max(500, Math.min(call.getInt("timeoutMs", 4000), 15000));
        io.execute(() -> {
            final Socket s = new Socket();
            final String id = UUID.randomUUID().toString();
            try {
                InetAddress a = InetAddress.getByName(host);
                if (!isLocal(a)) { call.reject("Only addresses on your local network are allowed.", "NOT_LOCAL"); return; }
                s.setTcpNoDelay(true);
                s.setKeepAlive(true);
                s.connect(new InetSocketAddress(a, port), timeoutMs);
            } catch (Exception e) {
                try { s.close(); } catch (Exception ignored) { /* closing */ }
                call.reject("Could not connect: " + e.getMessage(), "CONNECT");
                return;
            }
            links.put(id, s);
            JSObject r = new JSObject();
            r.put("id", id);
            call.resolve(r);
            String why = "closed";
            try (BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8))) {
                StringBuilder line = new StringBuilder();
                int ch;
                while ((ch = in.read()) != -1) {
                    if (ch == '\n') {
                        JSObject ev = new JSObject();
                        ev.put("id", id);
                        ev.put("line", line.toString());
                        notifyListeners("line", ev);
                        line.setLength(0);
                    } else if (line.length() < MAX_LINE) {
                        line.append((char) ch);
                    } else {
                        why = "message too large";
                        break;
                    }
                }
            } catch (Exception e) {
                why = e.getMessage() == null ? "connection lost" : e.getMessage();
            } finally {
                links.remove(id);
                try { s.close(); } catch (Exception ignored) { /* closing */ }
                JSObject ev = new JSObject();
                ev.put("id", id);
                ev.put("reason", why);
                notifyListeners("closed", ev);
            }
        });
    }

    @PluginMethod
    public void send(PluginCall call) {
        final Socket s = links.get(call.getString("id", ""));
        final String line = call.getString("line", "");
        if (s == null) { call.reject("That connection is closed.", "CLOSED"); return; }
        writer.execute(() -> {
            try {
                {
                    OutputStream out = s.getOutputStream();
                    out.write((line + "\n").getBytes(StandardCharsets.UTF_8));
                    out.flush();
                }
                call.resolve();
            } catch (Exception e) {
                try { s.close(); } catch (Exception ignored) { /* closing */ }
                call.reject("Could not send: " + e.getMessage(), "SEND");
            }
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        Socket s = links.remove(call.getString("id", ""));
        if (s != null) try { s.close(); } catch (Exception ignored) { /* closing */ }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        for (Socket s : new ArrayList<>(links.values())) try { s.close(); } catch (Exception ignored) { /* closing */ }
        links.clear();
        io.shutdownNow();
        writer.shutdownNow();
        super.handleOnDestroy();
    }
}
