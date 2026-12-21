package app.vercel.gethealthfile.trial;

import android.content.Intent;
import android.os.Bundle;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

public final class MainActivity extends LauncherActivity {
    @Override
    protected void onCreate(Bundle state) {
        // This icon opens only our manifest URL. Ignore incoming data and extras.
        // Launch directly at the task root so the browser helper need not restart.
        setIntent(new Intent(Intent.ACTION_MAIN)
                .setClass(this, MainActivity.class)
                .addCategory(Intent.CATEGORY_LAUNCHER)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        super.onCreate(state);
    }
}
