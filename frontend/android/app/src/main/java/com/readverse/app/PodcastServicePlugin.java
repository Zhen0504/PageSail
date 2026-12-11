package com.readverse.app;

import android.content.pm.ApplicationInfo;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.OffsetDateTime;
import org.json.JSONObject;

@CapacitorPlugin(name = "PodcastService")
public class PodcastServicePlugin extends Plugin {
    private static final class Failure extends Exception {
        Failure(String message) { super(message); }
    }

    private byte[] request(URL url, JSONObject body, int limit, String stage, String token) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        try {
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(body == null ? 30000 : 180000);
            connection.setInstanceFollowRedirects(false);
            if (!token.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = connection.getResponseCode();
            if (status == 401 || status == 403) throw new Failure(stage + "未获授权，请检查访问码或有效期。");
            if (status == 429) throw new Failure("服务请求已达限额，请稍后重试。");
            if (status != 200) throw new Failure(stage + "失败（HTTP " + status + "），请重试。");
            try (InputStream in = connection.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int n;
                while ((n = in.read(buffer)) != -1) {
                    if (out.size() + n > limit) throw new Failure(stage + "返回内容过大。");
                    out.write(buffer, 0, n);
                }
                return out.toByteArray();
            }
        } finally {
            connection.disconnect();
        }
    }

    @PluginMethod
    public void fetch(PluginCall call) {
        new Thread(() -> {
            try {
                URL base = new URL(call.getString("base", ""));
                boolean localDebug = (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0
                    && ("localhost".equals(base.getHost()) || "127.0.0.1".equals(base.getHost()));
                if (!"https".equals(base.getProtocol()) && !("http".equals(base.getProtocol()) && localDebug))
                    throw new Failure("临时服务需要 HTTPS，USB 调试允许本机 HTTP。");
                if (base.getUserInfo() != null || base.getQuery() != null || base.getRef() != null || !base.getPath().endsWith("/"))
                    throw new Failure("服务地址格式无效。");
                android.content.SharedPreferences codes = getContext().getSharedPreferences("podcast-access", 0);
                String supplied = call.getString("code", "");
                String token = supplied.isEmpty() ? codes.getString(base.toString(), "") : supplied;
                String mode = call.getString("mode");
                String voice = call.getString("voice");
                JSObject result = new JSObject();
                if (voice == null) {
                    JSONObject health = new JSONObject(new String(request(new URL(base, "health"), null, 8192, "连接服务", ""), StandardCharsets.UTF_8));
                    String actualMode = health.optString("mode");
                    if (health.optInt("podcast_version") != 1 || !("cloud".equals(actualMode) || "mock".equals(actualMode))
                        || (!"auto".equals(mode) && !mode.equals(actualMode)))
                        throw new Failure("服务模式或版本不符，请启动对应的双音色服务。");
                    if (health.optBoolean("requires_access")) {
                        request(new URL(base, "access"), null, 8192, "访问验证", token);
                    } else if (!localDebug) {
                        throw new Failure("远程服务尚未启用访问授权。");
                    }
                    if (call.getBoolean("saveCode", false) && !supplied.isEmpty()
                            && !codes.edit().putString(base.toString(), supplied).commit()) throw new Failure("保存访问码失败。");
                    result.put("mode", actualMode);
                    result.put("instance", health.optString("instance", "PageSail"));
                } else {
                    JSONObject body = new JSONObject().put("text", call.getString("text")).put("voice", voice).put("rate", call.getString("rate"));
                    JSONObject reply = new JSONObject(new String(request(new URL(base, "tts"), body, 32768, "语音合成", token), StandardCharsets.UTF_8));
                    if (!voice.equals(reply.optString("voice")) || !mode.equals(reply.optString("mode")))
                        throw new Failure("合成服务未确认请求音色，请检查服务版本。");
                    if (!OffsetDateTime.parse(reply.getString("expires_at")).toInstant().isAfter(Instant.now()))
                        throw new Failure("音频链接已过期，请重新生成。");
                    URL audio = new URL(reply.getString("playback_url"));
                    boolean sameMock = "mock".equals(mode) && localDebug && base.getHost().equals(audio.getHost())
                        && base.getPort() == audio.getPort() && "http".equals(audio.getProtocol());
                    if (!"https".equals(audio.getProtocol()) && !sameMock) throw new Failure("音频地址协议无效。");
                    result.put("file", Base64.encodeToString(request(audio, null, 16 * 1024 * 1024, "下载音频", ""), Base64.NO_WRAP));
                }
                call.resolve(result);
            } catch (Failure error) {
                call.reject(error.getMessage());
            } catch (Exception error) {
                call.reject("无法完成播客请求（" + error.getClass().getSimpleName() + "），请检查电脑服务、USB 连接及音频下载网络。");
            }
        }, "PageSail-PodcastService").start();
    }
}
