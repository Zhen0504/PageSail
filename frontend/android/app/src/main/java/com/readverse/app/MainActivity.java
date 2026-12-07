package com.readverse.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;

import com.getcapacitor.BridgeActivity;
import com.readverse.app.bluelm.BlueLmPlugin;

import java.io.File;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(BlueLmPlugin.class);
        super.onCreate(savedInstanceState);
        File modelConfig = new File(
            BlueLmPlugin.DEFAULT_MODEL_PATH,
            "bluelm_mtk_llm_config.json"
        );
        boolean isVivoDevice = Build.MANUFACTURER != null
            && Build.MANUFACTURER.equalsIgnoreCase("vivo");
        if ((isVivoDevice || modelConfig.isFile())
            && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
            && !Environment.isExternalStorageManager()) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                Uri.parse("package:" + getPackageName())
            );
            startActivity(intent);
        }
    }

    @Override
    public void onBackPressed() {
        if (getBridge() != null
            && getBridge().getWebView() != null
            && getBridge().getWebView().canGoBack()) {
            getBridge().getWebView().goBack();
            return;
        }
        super.onBackPressed();
    }
}
