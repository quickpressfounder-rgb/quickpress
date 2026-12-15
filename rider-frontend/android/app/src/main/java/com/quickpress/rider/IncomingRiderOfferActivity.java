package com.quickpress.rider;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.CountDownTimer;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.content.ContextCompat;

/**
 * Lockscreen & Over-Apps Incoming Trip Offer Activity for QuickPress Captain.
 * Launches automatically when a wave trip offer arrives while screen is off
 * or Captain is in another app.
 */
public class IncomingRiderOfferActivity extends Activity {
    private CountDownTimer timer;
    private BroadcastReceiver closeReceiver;
    private String orderCode = "OFFER";
    private String orderId = "";
    private String offerId = "";

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()
        ));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            );
        }

        renderOfferIntent(getIntent());
        registerCloseReceiver();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        renderOfferIntent(intent);
    }

    private void registerCloseReceiver() {
        closeReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                finish();
            }
        };
        IntentFilter filter = new IntentFilter(RiderOrderRingService.ACTION_CLOSE_OVERLAY);
        ContextCompat.registerReceiver(this, closeReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    private void renderOfferIntent(Intent intent) {
        if (timer != null) timer.cancel();

        orderCode = intent != null && intent.getStringExtra("order_code") != null
            ? intent.getStringExtra("order_code")
            : "OFFER";
        orderId = intent != null && intent.getStringExtra("order_id") != null
            ? intent.getStringExtra("order_id")
            : "";
        offerId = intent != null && intent.getStringExtra("offer_id") != null
            ? intent.getStringExtra("offer_id")
            : "";
        String rawAmount = intent != null && intent.getStringExtra("amount") != null
            ? intent.getStringExtra("amount").replace("₹", "").trim()
            : "50";
        String customerName = intent != null && intent.getStringExtra("customer_name") != null
            ? intent.getStringExtra("customer_name")
            : "Customer";
        String pickupAddress = intent != null && intent.getStringExtra("pickup_address") != null
            ? intent.getStringExtra("pickup_address")
            : "Pickup Hub";

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.BOTTOM);
        root.setBackgroundColor(Color.parseColor("#CC0F172A"));
        root.setPadding(dp(16), dp(24), dp(16), dp(24));

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(20), dp(20), dp(20), dp(20));
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.WHITE);
        cardBg.setCornerRadius(dp(22));
        card.setBackground(cardBg);

        TextView label = new TextView(this);
        label.setText("NEW TRIP OFFER");
        label.setTextColor(Color.parseColor("#047857"));
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        label.setTypeface(null, Typeface.BOLD);
        card.addView(label);

        TextView title = new TextView(this);
        title.setText("₹" + rawAmount + " · Order #" + orderCode);
        title.setTextColor(Color.parseColor("#0F172A"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        title.setTypeface(null, Typeface.BOLD);
        title.setPadding(0, dp(4), 0, dp(4));
        card.addView(title);

        final TextView timerView = new TextView(this);
        timerView.setText("Accept within 01:00");
        timerView.setTextColor(Color.parseColor("#475569"));
        timerView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        timerView.setPadding(0, 0, 0, dp(14));
        card.addView(timerView);

        timer = new CountDownTimer(60_000L, 1000L) {
            @Override
            public void onTick(long millisUntilFinished) {
                long secs = millisUntilFinished / 1000L;
                long mins = secs / 60L;
                long rem = secs % 60L;
                timerView.setText(String.format("Accept within %02d:%02d", mins, rem));
            }
            @Override
            public void onFinish() {
                MainActivity.stopBackgroundOrderRingDirectly(IncomingRiderOfferActivity.this);
                finish();
            }
        }.start();

        View dividerTop = new View(this);
        dividerTop.setBackgroundColor(Color.parseColor("#E5E7EB"));
        dividerTop.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1)));
        card.addView(dividerTop);

        addKvRow(card, "Customer", customerName);
        addKvRow(card, "Trip Earning", "₹" + rawAmount);
        addKvRow(card, "Pickup Location", pickupAddress);

        LinearLayout spacer = new LinearLayout(this);
        spacer.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(16)));
        card.addView(spacer);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);

        Button muteBtn = new Button(this);
        muteBtn.setText("Mute / Open");
        muteBtn.setTextColor(Color.parseColor("#0F172A"));
        muteBtn.setAllCaps(false);
        GradientDrawable muteBg = new GradientDrawable();
        muteBg.setColor(Color.parseColor("#F1F5F9"));
        muteBg.setCornerRadius(dp(12));
        muteBtn.setBackground(muteBg);
        LinearLayout.LayoutParams muteLp = new LinearLayout.LayoutParams(0, dp(48), 1f);
        muteLp.setMarginEnd(dp(10));
        muteBtn.setLayoutParams(muteLp);
        muteBtn.setOnClickListener(v -> {
            MainActivity.stopBackgroundOrderRingDirectly(this);
            openMainApp("view_offer");
        });

        Button acceptBtn = new Button(this);
        acceptBtn.setText("Accept Ride");
        acceptBtn.setTextColor(Color.WHITE);
        acceptBtn.setTypeface(null, Typeface.BOLD);
        acceptBtn.setAllCaps(false);
        GradientDrawable acceptBg = new GradientDrawable();
        acceptBg.setColor(Color.parseColor("#059669"));
        acceptBg.setCornerRadius(dp(12));
        acceptBtn.setBackground(acceptBg);
        LinearLayout.LayoutParams acceptLp = new LinearLayout.LayoutParams(0, dp(48), 1.6f);
        acceptBtn.setLayoutParams(acceptLp);
        acceptBtn.setOnClickListener(v -> {
            MainActivity.stopBackgroundOrderRingDirectly(this);
            openMainApp("accept_offer");
        });

        btnRow.addView(muteBtn);
        btnRow.addView(acceptBtn);
        card.addView(btnRow);
        root.addView(card);
        setContentView(root);
    }

    private void addKvRow(LinearLayout parent, String k, String v) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(0, dp(8), 0, dp(8));

        TextView kView = new TextView(this);
        kView.setText(k);
        kView.setTextColor(Color.parseColor("#64748B"));
        kView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        kView.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        TextView vView = new TextView(this);
        vView.setText(v);
        vView.setTextColor(Color.parseColor("#0F172A"));
        vView.setTypeface(null, Typeface.BOLD);
        vView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        vView.setGravity(Gravity.END);
        vView.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.3f));

        row.addView(kView);
        row.addView(vView);
        parent.addView(row);
    }

    private void openMainApp(String qpAction) {
        Intent mainIntent = new Intent(this, MainActivity.class);
        mainIntent.setAction("accept_offer".equals(qpAction)
            ? "com.quickpress.rider.ACTION_ACCEPT_OFFER"
            : "com.quickpress.rider.ACTION_VIEW_OFFER");
        mainIntent.putExtra("qp_action", qpAction);
        mainIntent.putExtra("route", "/orders");
        mainIntent.putExtra("order_code", orderCode);
        mainIntent.putExtra("order_id", orderId);
        mainIntent.putExtra("offer_id", offerId);
        mainIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                if (km != null && km.isKeyguardLocked()) {
                    km.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                        @Override
                        public void onDismissSucceeded() {
                            startActivity(mainIntent);
                            finish();
                        }

                        @Override
                        public void onDismissCancelled() {
                            startActivity(mainIntent);
                            finish();
                        }

                        @Override
                        public void onDismissError() {
                            startActivity(mainIntent);
                            finish();
                        }
                    });
                    return;
                }
            } catch (Exception ignored) {}
        }
        startActivity(mainIntent);
        finish();
    }

    @Override
    protected void onDestroy() {
        if (timer != null) timer.cancel();
        if (closeReceiver != null) {
            try { unregisterReceiver(closeReceiver); } catch (Exception ignored) {}
        }
        super.onDestroy();
    }
}

