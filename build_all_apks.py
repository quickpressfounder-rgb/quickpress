#!/usr/bin/env python3
import os
import shutil
import subprocess
import sys

ROOT_DIR = os.path.abspath(os.path.dirname(__file__))

ARTIFACT_DIR = "/Users/himanshupal/.gemini/antigravity/brain/05c3991a-4437-4fdf-9278-c9fe73a12ca7"
OLD_ARTIFACT_DIRS = [
    "/Users/himanshupal/.gemini/antigravity-ide/brain/17c1b311-1a3b-46d8-8900-f8a81280aa57",
    "/Users/himanshupal/.gemini/antigravity-ide/brain/a52b7436-8efd-4bee-8065-5cb031bc4852",
    "/Users/himanshupal/.gemini/antigravity-ide/brain/2be060e2-3255-4260-8969-7501366a1753",
    "/Users/himanshupal/.gemini/antigravity-ide/brain/77318238-9621-42dc-99c7-efff7401c879",
    "/Users/himanshupal/.gemini/antigravity-ide/brain/bf9cca5c-94b7-4a2d-9ac5-b3a72ec05c29",
    "/Users/himanshupal/.gemini/antigravity-ide/brain/4d042ff9-b5fb-466e-9fd8-619baf1d44e8",
    "/Users/himanshupal/.gemini/antigravity-ide/brain/d9a17d27-557a-4305-95cf-5af07e62d93b",
    "/Users/himanshupal/.gemini/antigravity-ide/brain/5704e1e6-724e-4d52-b79d-6a75a3604744",
    "/Users/himanshupal/.gemini/antigravity-ide/brain/9ae7c0d2-c173-49e5-8148-83bbec7e4565",
    "/Users/himanshupal/.gemini/antigravity-ide/brain/3ab9df93-0c34-4b9b-8fdb-99d5f33cf43f",
]

def read_env_secret(key, candidate_files=None):
    val = (os.environ.get(key) or "").strip()
    if val:
        return val
    for rel in (candidate_files or [".env.production", "customer-frontend/.env.production", ".env"]):
        fpath = os.path.join(ROOT_DIR, rel)
        if not os.path.exists(fpath):
            continue
        with open(fpath, "r", encoding="utf-8", errors="ignore") as fh:
            for line in fh:
                s = line.strip()
                if not s or s.startswith("#") or "=" not in s:
                    continue
                k, v = s.split("=", 1)
                if k.strip() == key:
                    cleaned = v.strip().strip('"').strip("'")
                    if cleaned:
                        return cleaned
    return ""


def resolve_razorpay_key_id():
    key = read_env_secret(
        "VITE_RAZORPAY_KEY_ID",
        ["customer-frontend/.env.production", ".env.production", ".env"],
    ) or read_env_secret("RAZORPAY_KEY_ID", [".env", "backend-python/.env"])
    if not key:
        raise RuntimeError(
            "VITE_RAZORPAY_KEY_ID (or RAZORPAY_KEY_ID) must be set in environment or .env.production before building release APKs."
        )
    return key


def get_extended_env():
    env = os.environ.copy()
    env.setdefault("VITE_RAZORPAY_KEY_ID", resolve_razorpay_key_id())
    maps_key = read_env_secret(
        "VITE_GOOGLE_MAPS_API_KEY",
        ["rider-frontend/.env.production", "customer-frontend/.env.production", ".env"],
    )
    if maps_key:
        env.setdefault("VITE_GOOGLE_MAPS_API_KEY", maps_key)
    node_bins = [
        "/Users/himanshupal/.nvm/versions/node/v22.23.4/bin",
        "/Users/himanshupal/.nvm/versions/node/v22.23.2/bin",
        "/Users/himanshupal/.nvm/versions/node/v20.20.2/bin",
    ]
    node_path_prefix = ":".join(b for b in node_bins if os.path.exists(b))
    env["PATH"] = f"{node_path_prefix}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:{env.get('PATH', '')}"
    if "ANDROID_HOME" not in env or not env["ANDROID_HOME"]:
        sdk = os.path.expanduser("~/Library/Android/sdk")
        if os.path.exists(sdk):
            env["ANDROID_HOME"] = sdk
            env["PATH"] = f"{sdk}/platform-tools:{sdk}/cmdline-tools/latest/bin:{env['PATH']}"
    return env

def run_cmd(cmd, cwd=ROOT_DIR):
    print(f"\n===> Executing: {cmd} (in {cwd})")
    env = get_extended_env()
    res = subprocess.run(cmd, shell=True, cwd=cwd, env=env)
    if res.returncode != 0:
        raise RuntimeError(f"Command failed with code {res.returncode}: {cmd}")

def patch_ssr_bundle(app_dir):
    ssr_dir = os.path.join(app_dir, ".output", "server", "_ssr")
    if not os.path.exists(ssr_dir):
        return
    for fname in os.listdir(ssr_dir):
        if fname.endswith(".mjs"):
            fpath = os.path.join(ssr_dir, fname)
            try:
                with open(fpath, "r", encoding="utf-8") as f:
                    content = f.read()
                modified = False
                if "var __exportAll = (all, no_symbols) => {" in content:
                    content = content.replace("var __exportAll = (all, no_symbols) => {", "function __exportAll(all, no_symbols) {")
                    modified = True
                if "__defProp(target" in content:
                    content = content.replace("__defProp(target", "Object.defineProperty(target")
                    modified = True
                if modified:
                    with open(fpath, "w", encoding="utf-8") as f:
                        f.write(content)
                    print(f"✓ Patched SSR runtime hoisting in {fname}")
            except Exception as e:
                print(f"Warning patching {fname}: {e}")

def generate_index_html(app_dir, port):
    print(f"Generating static index.html via SSR server on port {port}...")
    server_script = os.path.join(app_dir, ".output", "server", "index.mjs")
    if not os.path.exists(server_script):
        raise RuntimeError(f"Server script not found: {server_script}")

    env = get_extended_env()
    env["PORT"] = str(port)
    env["NODE_ENV"] = "production"
    env["VITE_API_BASE_URL"] = "https://api.withquickpress.com"
    env["VITE_SOCKET_URL"] = "https://api.withquickpress.com"
    env["VITE_APP_ENV"] = "production"
    node_bin = shutil.which("node", path=env["PATH"]) or "/usr/local/bin/node"
    proc = subprocess.Popen([node_bin, server_script], cwd=app_dir, env=env)
    
    html = None
    try:
        import time
        for _ in range(30):
            time.sleep(0.4)
            res = subprocess.run(f"curl -s http://127.0.0.1:{port}/", shell=True, capture_output=True, text=True)
            if res.returncode == 0 and "<html" in res.stdout and "This page didn't load" not in res.stdout:
                html = res.stdout
                break
    finally:
        try:
            proc.terminate()
            proc.wait(timeout=3)
        except Exception:
            proc.kill()

    if not html:
        raise RuntimeError(f"Failed to fetch valid rendered HTML from http://127.0.0.1:{port}/ (server error or crashed)")

    if "<base " not in html and "<head>" in html:
        html = html.replace("<head>", '<head><base href="/" />', 1)

    target_index = os.path.join(app_dir, ".output", "public", "index.html")
    with open(target_index, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"✓ Generated index.html ({len(html)} chars) at {target_index}")

def sync_assets(src_dir, dst_dir):
    print(f"Syncing web assets from {src_dir} -> {dst_dir}")
    if os.path.exists(dst_dir):
        shutil.rmtree(dst_dir)
    shutil.copytree(src_dir, dst_dir)

def clean_ds_store(root_path):
    """Remove macOS .DS_Store files that interfere with Gradle :app:clean."""
    for dirpath, _, filenames in os.walk(root_path):
        if ".DS_Store" in filenames:
            try:
                os.remove(os.path.join(dirpath, ".DS_Store"))
            except OSError:
                pass

def copy_to_artifacts(src_apk, apk_name, apks_dir):
    target = os.path.join(apks_dir, apk_name)
    shutil.copy2(src_apk, target)
    print(f"✓ Saved to {target} ({os.path.getsize(src_apk)} bytes)")

    # Mirror APK to website public/dist assets so withquickpress.com serves updated APKs
    for web_sub in ("public", "dist"):
        website_apk_dir = os.path.join(ROOT_DIR, "website", web_sub, "apks")
        if os.path.exists(os.path.join(ROOT_DIR, "website", web_sub)) and apk_name.endswith(".apk"):
            os.makedirs(website_apk_dir, exist_ok=True)
            shutil.copy2(src_apk, os.path.join(website_apk_dir, apk_name))
            print(f"✓ Mirrored to website/{web_sub}/apks: {apk_name}")

    # Immediately upload to EC2 production server so live download links serve the fresh APK
    if apk_name.endswith(".apk"):
        try:
            print(f"Uploading {apk_name} to EC2 server (/var/www/quickpress/website/apks/)...")
            res = subprocess.run(
                f'COPYFILE_DISABLE=1 scp -o ConnectTimeout=10 "{src_apk}" ubuntu@65.0.127.43:/home/ubuntu/{apk_name} && ssh -o ConnectTimeout=10 ubuntu@65.0.127.43 "sudo mkdir -p /var/www/quickpress/website/apks && sudo rm -f /var/www/quickpress/website/apks/._* && sudo mv -f /home/ubuntu/{apk_name} /var/www/quickpress/website/apks/{apk_name} && sudo chown www-data:www-data /var/www/quickpress/website/apks/{apk_name} && sudo chmod 644 /var/www/quickpress/website/apks/{apk_name}"',
                shell=True,
                capture_output=True,
                text=True,
                timeout=180,
            )
            if res.returncode == 0:
                print(f"✓ Uploaded {apk_name} directly to EC2 (/var/www/quickpress/website/apks/{apk_name})")
            else:
                print(f"⚠️ EC2 upload note: {res.stderr}")
        except Exception as e:
            print(f"⚠️ EC2 upload skipped: {e}")

    if os.path.exists(ARTIFACT_DIR):
        artifact_target = os.path.join(ARTIFACT_DIR, apk_name)
        shutil.copy2(src_apk, artifact_target)
        print(f"✓ Copied to artifact dir: {artifact_target}")

    for old_dir in OLD_ARTIFACT_DIRS:
        if os.path.exists(old_dir):
            try:
                shutil.copy2(src_apk, os.path.join(old_dir, apk_name))
            except Exception:
                pass

PROD_BUILD_ENV = (
    "NITRO_PRESET=node-server NODE_ENV=production "
    "VITE_API_BASE_URL=https://api.withquickpress.com "
    "VITE_SOCKET_URL=https://api.withquickpress.com "
    "VITE_APP_ENV=production"
)


def build_customer(apks_dir):
    print("\n--- [Customer App] Building Customer App ---")
    run_cmd(f"{PROD_BUILD_ENV} npm run build:customer", ROOT_DIR)
    cust_frontend_dir = os.path.join(ROOT_DIR, "customer-frontend")
    patch_ssr_bundle(cust_frontend_dir)
    generate_index_html(cust_frontend_dir, 8091)

    cust_web_dist = os.path.join(cust_frontend_dir, ".output", "public")
    cust_android_assets = os.path.join(cust_frontend_dir, "android", "app", "src", "main", "assets", "public")
    sync_assets(cust_web_dist, cust_android_assets)

    # Ensure Capacitor config in Android assets does not load an external URL (pure native offline-ready assets)
    cust_cap_json = os.path.join(cust_frontend_dir, "android", "app", "src", "main", "assets", "capacitor.config.json")
    if os.path.exists(cust_cap_json):
        import json
        with open(cust_cap_json, "r") as f:
            cfg = json.load(f)
        if isinstance(cfg.get("server"), dict):
            cfg["server"].pop("url", None)
        else:
            cfg["server"] = {"androidScheme": "https"}
        with open(cust_cap_json, "w") as f:
            json.dump(cfg, f, indent=2)

    cust_android_dir = os.path.join(ROOT_DIR, "customer-frontend", "android")
    clean_ds_store(cust_android_dir)
    run_cmd("./gradlew clean assembleRelease", cust_android_dir)

    cust_apk_src = os.path.join(cust_android_dir, "app", "build", "outputs", "apk", "release", "app-release.apk")
    if os.path.exists(cust_apk_src):
        copy_to_artifacts(cust_apk_src, "QuickPress-Customer.apk", apks_dir)
    else:
        raise RuntimeError("Signed Customer release APK artifact not found!")

    # Build Signed Release AAB for Play Store
    run_cmd("./gradlew bundleRelease", cust_android_dir)
    cust_aab_src = os.path.join(cust_android_dir, "app", "build", "outputs", "bundle", "release", "app-release.aab")
    if os.path.exists(cust_aab_src):
        copy_to_artifacts(cust_aab_src, "QuickPress-Customer.aab", apks_dir)

    # Sync iOS (Optional)
    cust_ios_dir = os.path.join(ROOT_DIR, "customer-frontend", "ios")
    if os.path.exists(cust_ios_dir):
        print("Syncing Customer iOS project...")
        try:
            run_cmd("npx cap sync ios", os.path.join(ROOT_DIR, "customer-frontend"))
        except Exception as e:
            print(f"⚠️ iOS sync skipped or failed (non-blocking for APK): {e}")

def build_partner(apks_dir):
    print("\n--- [Partner App] Building Partner App ---")
    run_cmd(f"{PROD_BUILD_ENV} npm run build:partner", ROOT_DIR)
    part_frontend_dir = os.path.join(ROOT_DIR, "partner-frontend")
    patch_ssr_bundle(part_frontend_dir)
    generate_index_html(part_frontend_dir, 8093)

    part_web_dist = os.path.join(part_frontend_dir, ".output", "public")
    part_android_assets = os.path.join(part_frontend_dir, "android", "app", "src", "main", "assets", "public")
    sync_assets(part_web_dist, part_android_assets)

    # Ensure Capacitor config in Android assets does not load an external URL
    part_cap_json = os.path.join(part_frontend_dir, "android", "app", "src", "main", "assets", "capacitor.config.json")
    if os.path.exists(part_cap_json):
        import json
        with open(part_cap_json, "r") as f:
            cfg = json.load(f)
        if isinstance(cfg.get("server"), dict):
            cfg["server"].pop("url", None)
        else:
            cfg["server"] = {"androidScheme": "https"}
        with open(part_cap_json, "w") as f:
            json.dump(cfg, f, indent=2)

    part_android_dir = os.path.join(ROOT_DIR, "partner-frontend", "android")
    clean_ds_store(part_android_dir)
    run_cmd("./gradlew clean assembleRelease", part_android_dir)

    part_apk_src = os.path.join(part_android_dir, "app", "build", "outputs", "apk", "release", "app-release.apk")
    if os.path.exists(part_apk_src):
        copy_to_artifacts(part_apk_src, "QuickPress-Partner.apk", apks_dir)
    else:
        raise RuntimeError("Signed Partner release APK artifact not found!")

    # Build Signed Release AAB for Play Store
    print("\n--- [Partner App] Building Google Play Store Signed Release AAB Bundle ---")
    run_cmd("./gradlew bundleRelease", part_android_dir)
    part_aab_src = os.path.join(part_android_dir, "app", "build", "outputs", "bundle", "release", "app-release.aab")
    if os.path.exists(part_aab_src):
        copy_to_artifacts(part_aab_src, "QuickPress-Partner.aab", apks_dir)

def build_rider(apks_dir):
    print("\n--- [Rider App] Building Rider / Captain App (APK + Play Store AAB) ---")
    run_cmd(f"{PROD_BUILD_ENV} npm run build:rider", ROOT_DIR)
    rdr_frontend_dir = os.path.join(ROOT_DIR, "rider-frontend")
    patch_ssr_bundle(rdr_frontend_dir)
    generate_index_html(rdr_frontend_dir, 8092)

    rdr_web_dist = os.path.join(rdr_frontend_dir, ".output", "public")
    rdr_android_assets = os.path.join(rdr_frontend_dir, "android", "app", "src", "main", "assets", "public")
    sync_assets(rdr_web_dist, rdr_android_assets)

    # Ensure Capacitor config in Android assets does not load Partner Portal or external URL
    rdr_cap_json = os.path.join(rdr_frontend_dir, "android", "app", "src", "main", "assets", "capacitor.config.json")
    if os.path.exists(rdr_cap_json):
        import json
        with open(rdr_cap_json, "r") as f:
            cfg = json.load(f)
        if isinstance(cfg.get("server"), dict):
            cfg["server"].pop("url", None)
        else:
            cfg["server"] = {"androidScheme": "https"}
        with open(rdr_cap_json, "w") as f:
            json.dump(cfg, f, indent=2)

    rdr_android_dir = os.path.join(ROOT_DIR, "rider-frontend", "android")
    clean_ds_store(rdr_android_dir)
    # 1. Build Signed Release APK (for direct device installation)
    run_cmd("./gradlew clean assembleRelease", rdr_android_dir)
    rdr_apk_src = os.path.join(rdr_android_dir, "app", "build", "outputs", "apk", "release", "app-release.apk")
    if os.path.exists(rdr_apk_src):
        copy_to_artifacts(rdr_apk_src, "QuickPress-Captain.apk", apks_dir)
    else:
        raise RuntimeError("Signed Rider release APK build artifact not found!")

    # 2. Build Signed Release AAB (for Google Play Console)
    print("\n--- [Rider App] Building Google Play Store Signed Release AAB Bundle ---")
    run_cmd("./gradlew bundleRelease", rdr_android_dir)
    rdr_aab_src = os.path.join(rdr_android_dir, "app", "build", "outputs", "bundle", "release", "app-release.aab")
    if os.path.exists(rdr_aab_src):
        copy_to_artifacts(rdr_aab_src, "QuickPress-Captain.aab", apks_dir)

    # 3. Sync iOS (Optional)
    rdr_ios_dir = os.path.join(ROOT_DIR, "rider-frontend", "ios")
    if os.path.exists(rdr_ios_dir):
        print("Syncing Rider iOS project...")
        try:
            run_cmd("npx cap sync ios", os.path.join(ROOT_DIR, "rider-frontend"))
        except Exception as e:
            print(f"⚠️ iOS sync skipped or failed (non-blocking for APK): {e}")

def main():
    target = sys.argv[1].lower() if len(sys.argv) > 1 else "all"

    print("============================================================")
    print(f"  QUICKPRESS APK BUILD AUTOMATION PROCESS (Target: {target.upper()})")
    print("============================================================")

    apks_dir = os.path.join(ROOT_DIR, "apks")
    os.makedirs(apks_dir, exist_ok=True)
    if os.path.exists(ARTIFACT_DIR):
        os.makedirs(ARTIFACT_DIR, exist_ok=True)

    if target in ("rider", "captain"):
        build_rider(apks_dir)
    elif target == "customer":
        build_customer(apks_dir)
    elif target == "partner":
        build_partner(apks_dir)
    else:
        build_customer(apks_dir)
        build_partner(apks_dir)
        build_rider(apks_dir)

    print("\n============================================================")
    print(f"  BUILD FINISHED SUCCESSFULLY FOR: {target.upper()}")
    print("============================================================")

if __name__ == "__main__":
    main()

