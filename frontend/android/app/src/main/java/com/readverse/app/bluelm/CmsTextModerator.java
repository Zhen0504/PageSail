package com.readverse.app.bluelm;

import android.content.Context;
import android.util.Log;

import com.vivo.aisdk.cms.local.CmsLocalFrame;
import com.vivo.aisdk.cms.local.IInitializeListener;
import com.vivo.aisdk.cms.local.internal.CommApiCallBack;
import com.vivo.aisdk.cms.local.internal.ResponseResult;
import com.vivo.aisdk.cms.local.utils.CMSLocalConstants;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public final class CmsTextModerator {
    private static final String TAG = "ReadVerseCms";
    private static final int MODERATION_TIMEOUT_MS = 5_000;
    private static final CmsTextModerator INSTANCE = new CmsTextModerator();

    public static CmsTextModerator getInstance() {
        return INSTANCE;
    }

    interface Callback {
        void onResult(Result result);
    }

    static final class Result {
        final boolean allowed;
        final int moderationResult;
        final int code;
        final String message;

        private Result(boolean allowed, int moderationResult, int code, String message) {
            this.allowed = allowed;
            this.moderationResult = moderationResult;
            this.code = code;
            this.message = message;
        }

        static Result allowed() {
            return new Result(true, 0, 0, "");
        }

        static Result blocked(int moderationResult) {
            String message = moderationResult == 1
                ? "文本审核结果为嫌疑，已停止端侧生成"
                : "文本未通过安全审核，已停止端侧生成";
            return new Result(false, moderationResult, 0, message);
        }

        static Result error(int code, String message) {
            return new Result(
                false,
                -1,
                code,
                message == null || message.trim().isEmpty()
                    ? "端侧文本审核服务不可用"
                    : message
            );
        }
    }

    private enum State {
        NOT_STARTED,
        INITIALIZING,
        READY,
        FAILED
    }

    private static final class PendingRequest {
        final String text;
        final Callback callback;

        PendingRequest(String text, Callback callback) {
            this.text = text;
            this.callback = callback;
        }
    }

    private final Object lock = new Object();
    private final List<PendingRequest> pendingRequests = new ArrayList<>();
    private State state = State.NOT_STARTED;
    private int initErrorCode;
    private String initErrorMessage = "";

    private CmsTextModerator() {}

    public void initialize(Context context) {
        synchronized (lock) {
            if (state == State.READY || state == State.INITIALIZING) {
                return;
            }
            state = State.INITIALIZING;
        }

        try {
            CmsLocalFrame.getInstance().init(
                context.getApplicationContext(),
                new IInitializeListener() {
                    @Override
                    public void onInitSuccess() {
                        Log.i(TAG, "CMS SDK initialized");
                        List<PendingRequest> requests;
                        synchronized (lock) {
                            state = State.READY;
                            initErrorCode = 0;
                            initErrorMessage = "";
                            requests = new ArrayList<>(pendingRequests);
                            pendingRequests.clear();
                        }
                        for (PendingRequest request : requests) {
                            moderateReady(request.text, request.callback);
                        }
                    }

                    @Override
                    public void onInitFailed(int code, String message) {
                        Log.e(TAG, "CMS SDK initialization failed: code=" + code + ", message=" + message);
                        List<PendingRequest> requests;
                        synchronized (lock) {
                            state = State.FAILED;
                            initErrorCode = code;
                            initErrorMessage = message;
                            requests = new ArrayList<>(pendingRequests);
                            pendingRequests.clear();
                        }
                        Result error = Result.error(
                            code,
                            "端侧文本审核初始化失败: " + safeMessage(message)
                        );
                        for (PendingRequest request : requests) {
                            request.callback.onResult(error);
                        }
                    }
                }
            );
        } catch (Throwable error) {
            failInitialization(error);
        }
    }

    void moderate(Context context, String text, Callback callback) {
        if (text == null || text.trim().isEmpty()) {
            callback.onResult(Result.allowed());
            return;
        }

        State currentState;
        synchronized (lock) {
            currentState = state;
            if (currentState == State.NOT_STARTED || currentState == State.INITIALIZING) {
                pendingRequests.add(new PendingRequest(text, callback));
            }
        }

        if (currentState == State.READY) {
            moderateReady(text, callback);
        } else if (currentState == State.NOT_STARTED) {
            initialize(context);
        } else if (currentState == State.FAILED) {
            callback.onResult(
                Result.error(
                    initErrorCode,
                    "端侧文本审核尚未就绪: " + safeMessage(initErrorMessage)
                )
            );
        }
    }

    boolean isReady() {
        synchronized (lock) {
            return state == State.READY;
        }
    }

    private void moderateReady(String text, Callback callback) {
        try {
            CmsLocalFrame.getInstance().TextModeration(
                text,
                new CommApiCallBack<ResponseResult>() {
                    @Override
                    public void onCallBack(ResponseResult response) {
                        if (response == null) {
                            Log.e(TAG, "TextModeration returned null response");
                            callback.onResult(Result.error(110007, "文本审核返回结果为空"));
                            return;
                        }
                        Log.i(
                            TAG,
                            "TextModeration response: code=" + response.getCode()
                                + ", data=" + response.getData()
                                + ", message=" + response.getMsg()
                        );
                        if (response.getCode() != CMSLocalConstants.ResultCode.SUCCESS) {
                            callback.onResult(
                                Result.error(response.getCode(), safeMessage(response.getMsg()))
                            );
                            return;
                        }
                        try {
                            JSONObject data = new JSONObject(response.getData());
                            int result = data.getInt("result");
                            Log.i(TAG, "TextModeration parsed result=" + result);
                            callback.onResult(
                                result == 0 ? Result.allowed() : Result.blocked(result)
                            );
                        } catch (Exception error) {
                            callback.onResult(
                                Result.error(110002, "文本审核结果解析失败: " + error.getMessage())
                            );
                        }
                    }
                },
                MODERATION_TIMEOUT_MS
            );
        } catch (Throwable error) {
            callback.onResult(
                Result.error(110001, "文本审核调用失败: " + error.getMessage())
            );
        }
    }

    private void failInitialization(Throwable error) {
        List<PendingRequest> requests;
        synchronized (lock) {
            state = State.FAILED;
            initErrorCode = 110001;
            initErrorMessage = error.getMessage();
            requests = new ArrayList<>(pendingRequests);
            pendingRequests.clear();
        }
        Log.e(TAG, "CMS SDK initialization exception", error);
        Result result = Result.error(
            initErrorCode,
            "端侧文本审核初始化异常: " + safeMessage(initErrorMessage)
        );
        for (PendingRequest request : requests) {
            request.callback.onResult(result);
        }
    }

    private static String safeMessage(String message) {
        return message == null || message.trim().isEmpty() ? "未知错误" : message;
    }
}
