package com.readverse.app.bluelm;

import android.app.Application;

public final class ReadVerseApplication extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        CmsTextModerator.getInstance().initialize(this);
    }
}
