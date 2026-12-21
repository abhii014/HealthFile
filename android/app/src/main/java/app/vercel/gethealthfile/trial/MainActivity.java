package app.vercel.gethealthfile.trial;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

public final class MainActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // Always launch the fixed production origin. Never forward arbitrary URLs or extras.
        startActivity(new Intent(this, LauncherActivity.class));
        finish();
    }
}
