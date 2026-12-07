package com.readverse.app.bluelm;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.vivo.llmsdk.LlmConfig;
import com.vivo.llmsdk.LlmManager;
import com.vivo.llmsdk.LlmStats;
import com.vivo.llmsdk.TokenCallback;

import java.io.File;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "BlueLm")
public class BlueLmPlugin extends Plugin {
    public static final String DEFAULT_MODEL_PATH = "/sdcard/1225/1.7.0.4_1225_mtk9500";

    private final Object runtimeLock = new Object();
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final CmsTextModerator textModerator = CmsTextModerator.getInstance();
    private LlmManager manager;
    private volatile boolean initialized;
    private volatile boolean initializing;
    private volatile boolean generating;
    private volatile String activeRequestId;
    private String activeModelPath = DEFAULT_MODEL_PATH;

    @Override
    public void load() {
        textModerator.initialize(getContext());
    }

    @PluginMethod
    public void status(PluginCall call) {
        String modelPath = resolveModelPath(call);
        File modelDir = new File(modelPath);
        File configFile = new File(modelDir, "bluelm_mtk_llm_config.json");
        JSObject result = new JSObject();
        result.put("available", modelDir.isDirectory() && configFile.isFile());
        result.put("initialized", initialized);
        result.put("initializing", initializing);
        result.put("generating", generating);
        result.put("moderationReady", textModerator.isReady());
        result.put("modelPath", modelPath);
        call.resolve(result);
    }

    @PluginMethod
    public void initialize(PluginCall call) {
        String modelPath = resolveModelPath(call);
        synchronized (runtimeLock) {
            if (initialized && modelPath.equals(activeModelPath)) {
                JSObject result = new JSObject();
                result.put("initialized", true);
                result.put("modelPath", activeModelPath);
                call.resolve(result);
                return;
            }
            if (initializing || generating) {
                call.reject("BlueLM 正在忙，请稍后重试", "BLUELM_BUSY");
                return;
            }
            File modelDir = new File(modelPath);
            File configFile = new File(modelDir, "bluelm_mtk_llm_config.json");
            if (!modelDir.isDirectory() || !configFile.isFile()) {
                call.reject("未找到 BlueLM 模型目录或配置文件: " + modelPath, "MODEL_NOT_FOUND");
                return;
            }
            initializing = true;
        }

        executor.execute(() -> {
            long startedAt = System.currentTimeMillis();
            try {
                LlmManager nextManager = new LlmManager();
                LlmConfig config = new LlmConfig();
                config.modelPath = modelPath;
                config.nPredict = 256;
                config.nCtx = 4096;
                config.nThreads = 4;
                config.npuPower = 100;
                config.temperature = 0.0f;
                config.topP = 1.0f;
                config.topK = 1;
                int code = nextManager.init(config);
                if (code != 0) {
                    nextManager.release();
                    call.reject("BlueLM 初始化失败，错误码 " + code, "INIT_FAILED");
                    return;
                }
                synchronized (runtimeLock) {
                    if (manager != null) {
                        manager.release();
                    }
                    manager = nextManager;
                    initialized = true;
                    activeModelPath = modelPath;
                }
                JSObject result = new JSObject();
                result.put("initialized", true);
                result.put("modelPath", modelPath);
                result.put("initializationMs", System.currentTimeMillis() - startedAt);
                call.resolve(result);
            } catch (Throwable error) {
                call.reject(
                    "BlueLM 原生运行时不可用: " + safeMessage(error),
                    "RUNTIME_UNAVAILABLE",
                    error instanceof Exception ? (Exception) error : new Exception(error)
                );
            } finally {
                initializing = false;
            }
        });
    }

    @PluginMethod
    public void generate(PluginCall call) {
        String prompt = call.getString("prompt", "").trim();
        String moderationText = call.getString("moderationText", "").trim();
        String requestId = call.getString("requestId", UUID.randomUUID().toString());
        if (prompt.isEmpty()) {
            call.reject("Prompt 不能为空", "EMPTY_PROMPT");
            return;
        }
        if (moderationText.isEmpty()) {
            call.reject("待审核文本不能为空", "EMPTY_MODERATION_TEXT");
            return;
        }
        synchronized (runtimeLock) {
            if (!initialized || manager == null) {
                call.reject("BlueLM 尚未初始化", "NOT_INITIALIZED");
                return;
            }
            if (generating || initializing) {
                call.reject("BlueLM 正在生成，请先等待或中断当前回答", "BLUELM_BUSY");
                return;
            }
            generating = true;
            activeRequestId = requestId;
        }

        long startedAt = System.currentTimeMillis();
        JSObject accepted = new JSObject();
        accepted.put("requestId", requestId);
        call.resolve(accepted);

        textModerator.moderate(getContext(), moderationText, moderationResult -> {
            if (!isActiveRequest(requestId)) {
                return;
            }
            if (!moderationResult.allowed) {
                generating = false;
                activeRequestId = null;
                notifyGenerationError(requestId, moderationResult, "input");
                return;
            }
            startGeneration(prompt, requestId, startedAt);
        });
    }

    private void startGeneration(String prompt, String requestId, long startedAt) {
        final StringBuilder answerBuffer = new StringBuilder();
        manager.generate(prompt, new TokenCallback() {
            @Override
            public void onToken(String token) {
                if (token == null || token.isEmpty() || isEndToken(token)) {
                    return;
                }
                answerBuffer.append(token);
            }

            @Override
            public void onComplete(LlmStats stats) {
                if (!isActiveRequest(requestId)) {
                    return;
                }
                String answer = answerBuffer.toString().trim();
                if (answer.isEmpty()) {
                    generating = false;
                    activeRequestId = null;
                    notifyGenerationError(
                        requestId,
                        CmsTextModerator.Result.error(110007, "端侧模型未返回有效内容"),
                        "generation"
                    );
                    return;
                }
                textModerator.moderate(getContext(), answer, moderationResult -> {
                    if (!isActiveRequest(requestId)) {
                        return;
                    }
                    if (!moderationResult.allowed) {
                        generating = false;
                        activeRequestId = null;
                        notifyGenerationError(requestId, moderationResult, "output");
                        return;
                    }
                    emitApprovedAnswer(requestId, answer, startedAt);
                    notifyGenerationComplete(requestId, startedAt, stats);
                    generating = false;
                    activeRequestId = null;
                });
            }

            @Override
            public void onError(int code, String message) {
                if (!isActiveRequest(requestId)) {
                    return;
                }
                generating = false;
                activeRequestId = null;
                JSObject event = new JSObject();
                event.put("requestId", requestId);
                event.put("code", code);
                event.put("message", message == null ? "BlueLM 生成失败" : message);
                notifyListeners("error", event);
            }
        });
    }

    private void emitApprovedAnswer(String requestId, String answer, long startedAt) {
        int chunkSize = 24;
        boolean firstChunk = true;
        for (int offset = 0; offset < answer.length(); offset += chunkSize) {
            JSObject event = new JSObject();
            event.put("requestId", requestId);
            event.put("token", answer.substring(offset, Math.min(offset + chunkSize, answer.length())));
            if (firstChunk) {
                firstChunk = false;
                event.put("firstTokenMs", System.currentTimeMillis() - startedAt);
            }
            notifyListeners("token", event);
        }
    }

    private void notifyGenerationComplete(String requestId, long startedAt, LlmStats stats) {
        JSObject event = new JSObject();
        event.put("requestId", requestId);
        event.put("durationMs", System.currentTimeMillis() - startedAt);
        event.put("moderated", true);
        if (stats != null) {
            event.put("inputTokensPerSecond", finiteOrZero(stats.inputTokensPerSecond));
            event.put("outputTokensPerSecond", finiteOrZero(stats.outputTokensPerSecond));
            event.put("firstTokenCostMs", finiteOrZero(stats.firstTokenCostMs));
            event.put("inputTokens", stats.inputTokens);
            event.put("outputTokens", stats.outputTokens);
        }
        notifyListeners("complete", event);
    }

    private void notifyGenerationError(
        String requestId,
        CmsTextModerator.Result result,
        String moderationStage
    ) {
        JSObject event = new JSObject();
        event.put("requestId", requestId);
        event.put("code", result.code);
        event.put("moderationResult", result.moderationResult);
        event.put("moderationStage", moderationStage);
        event.put("message", result.message);
        notifyListeners("error", event);
    }

    @PluginMethod
    public void interrupt(PluginCall call) {
        synchronized (runtimeLock) {
            if (manager != null && generating) {
                manager.interrupt();
            }
            generating = false;
            activeRequestId = null;
        }
        call.resolve();
    }

    @PluginMethod
    public void release(PluginCall call) {
        releaseRuntime();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        releaseRuntime();
        executor.shutdownNow();
    }

    private String resolveModelPath(PluginCall call) {
        String modelPath = call.getString("modelPath", DEFAULT_MODEL_PATH);
        return modelPath == null || modelPath.trim().isEmpty()
            ? DEFAULT_MODEL_PATH
            : modelPath.trim();
    }

    private void releaseRuntime() {
        synchronized (runtimeLock) {
            if (manager != null) {
                manager.interrupt();
                manager.release();
                manager = null;
            }
            initialized = false;
            initializing = false;
            generating = false;
            activeRequestId = null;
        }
    }

    private boolean isActiveRequest(String requestId) {
        return generating && requestId.equals(activeRequestId);
    }

    private static boolean isEndToken(String token) {
        String normalized = token.trim().toLowerCase();
        return normalized.equals("[end of text]")
            || normalized.equals("<|endoftext|>")
            || normalized.equals("<|end|>");
    }

    private static double finiteOrZero(float value) {
        return Float.isFinite(value) ? value : 0.0d;
    }

    private static String safeMessage(Throwable error) {
        String message = error.getMessage();
        return message == null || message.trim().isEmpty()
            ? error.getClass().getSimpleName()
            : message;
    }
}
