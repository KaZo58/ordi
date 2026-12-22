package io.github.kazo58.ordi;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppThemePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Paint the web view in the app background (light or dark, following the system)
        // so there is no white flash before the page has loaded.
        getBridge().getWebView().setBackgroundColor(ContextCompat.getColor(this, R.color.app_background));

        // Back goes one step back in the page (closes the editor, returns to the last page)
        // and leaves the app only from the first page.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge().getWebView();
                if (webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }
}
