package com.quickpress.partner;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;
import java.io.File;
import java.util.Map;

/**
 * Hardware Keystore-backed EncryptedSharedPreferences wrapper for sensitive Partner secrets
 * (auth_token, fcm_token, partner_id, user_id, phone) with automatic one-time migration
 * from legacy plaintext SharedPreferences ("qp_partner_prefs").
 */
public final class SecurePrefsHelper {
    private static final String TAG = "SecurePrefsHelper";
    public static final String LEGACY_PREF_NAME = "qp_partner_prefs";
    public static final String SECURE_PREF_NAME = "qp_partner_prefs_enc";
    private static final String KEY_MIGRATED = "__migrated_v1";

    private static volatile SharedPreferences cachedPrefs = null;
    private static final Object LOCK = new Object();

    private SecurePrefsHelper() {}

    public static SharedPreferences get(Context context) {
        SharedPreferences existing = cachedPrefs;
        if (existing != null) {
            return existing;
        }
        synchronized (LOCK) {
            if (cachedPrefs != null) {
                return cachedPrefs;
            }
            Context appCtx = context.getApplicationContext();
            SharedPreferences created = createEncryptedPrefs(appCtx);
            if (created != null) {
                migrateFromLegacy(appCtx, created);
                cachedPrefs = created;
                return created;
            }
            // Retry once after clearing potentially corrupted MasterKey store file on OEM devices
            try {
                File prefFile = new File(appCtx.getApplicationInfo().dataDir + "/shared_prefs/" + SECURE_PREF_NAME + ".xml");
                if (prefFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    prefFile.delete();
                }
            } catch (Throwable ignored) {}
            created = createEncryptedPrefs(appCtx);
            if (created != null) {
                migrateFromLegacy(appCtx, created);
                cachedPrefs = created;
                return created;
            }
            Log.e(TAG, "Falling back to non-persisted MODE_PRIVATE prefs due to Keystore failure.");
            cachedPrefs = appCtx.getSharedPreferences(SECURE_PREF_NAME, Context.MODE_PRIVATE);
            return cachedPrefs;
        }
    }

    private static SharedPreferences createEncryptedPrefs(Context appCtx) {
        try {
            MasterKey masterKey = new MasterKey.Builder(appCtx)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                    .build();
            return EncryptedSharedPreferences.create(
                    appCtx,
                    SECURE_PREF_NAME,
                    masterKey,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
        } catch (Throwable t) {
            Log.w(TAG, "EncryptedSharedPreferences init warning: " + t.getMessage());
            return null;
        }
    }

    private static void migrateFromLegacy(Context appCtx, SharedPreferences encPrefs) {
        try {
            if (encPrefs.getBoolean(KEY_MIGRATED, false)) {
                return;
            }
            SharedPreferences legacy = appCtx.getSharedPreferences(LEGACY_PREF_NAME, Context.MODE_PRIVATE);
            Map<String, ?> all = legacy.getAll();
            if (all != null && !all.isEmpty()) {
                SharedPreferences.Editor encEditor = encPrefs.edit();
                SharedPreferences.Editor legacyEditor = legacy.edit();
                for (Map.Entry<String, ?> entry : all.entrySet()) {
                    String k = entry.getKey();
                    Object v = entry.getValue();
                    if (v instanceof String) {
                        if (!encPrefs.contains(k)) {
                            encEditor.putString(k, (String) v);
                        }
                    } else if (v instanceof Long) {
                        if (!encPrefs.contains(k)) {
                            encEditor.putLong(k, (Long) v);
                        }
                    } else if (v instanceof Boolean) {
                        if (!encPrefs.contains(k)) {
                            encEditor.putBoolean(k, (Boolean) v);
                        }
                    } else if (v instanceof Integer) {
                        if (!encPrefs.contains(k)) {
                            encEditor.putInt(k, (Integer) v);
                        }
                    }
                    legacyEditor.remove(k);
                }
                encEditor.putBoolean(KEY_MIGRATED, true).apply();
                legacyEditor.apply();
            } else {
                encPrefs.edit().putBoolean(KEY_MIGRATED, true).apply();
            }
        } catch (Throwable t) {
            Log.w(TAG, "Legacy pref migration warning: " + t.getMessage());
        }
    }
}

