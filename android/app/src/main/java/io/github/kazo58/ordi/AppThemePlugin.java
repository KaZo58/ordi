package io.github.kazo58.ordi;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Colours the area behind the system bars like the theme chosen in the app, which can differ from
 * the system setting. The colour goes into the activity theme, because Capacitor's SystemBars
 * repaints the window from there. Called from src/lib/platform.ts.
 */
@CapacitorPlugin(name = "AppTheme")
public class AppThemePlugin extends Plugin {

    @PluginMethod
    public void setTheme(PluginCall call) {
        String theme = call.getString("theme", "light");
        int style;
        int color;
        switch (theme) {
            case "black":
                style = R.style.AppBackground_Black;
                color = R.color.background_black;
                break;
            case "dark":
                style = R.style.AppBackground_Dark;
                color = R.color.background_dark;
                break;
            default:
                style = R.style.AppBackground_Light;
                color = R.color.background_light;
        }
        getBridge().executeOnMainThread(() -> {
            getActivity().getTheme().applyStyle(style, true);
            int background = getContext().getColor(color);
            getActivity().getWindow().getDecorView().setBackgroundColor(background);
            getBridge().getWebView().setBackgroundColor(background);
            call.resolve();
        });
    }
}
