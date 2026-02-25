"""
YouTube Shorts → SNS 変換ツール Web UI
Flask サーバー：ブラウザから URL を入力するだけで変換できる
"""

import threading
import uuid
import shutil
from pathlib import Path
from flask import Flask, render_template_string, request, jsonify

from converter import (
    check_dependencies, download_youtube,
    convert_for_platform, PLATFORMS,
)

app = Flask(__name__)

# ジョブ管理（メモリ内）
jobs: dict[str, dict] = {}


# ──────────────────────────────────────────────
# HTML テンプレート
# ──────────────────────────────────────────────

HTML = r"""<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Shorts → SNS 変換ツール</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;700;800&family=DM+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
  :root {
    --bg: #0a0a0f;
    --surface: #111118;
    --border: #1e1e2e;
    --accent: #e8ff47;
    --accent2: #47c8ff;
    --accent3: #ff6b6b;
    --text: #e8e8f0;
    --muted: #5a5a7a;
    --success: #47ff9a;
    --warn: #ffb347;
  }

  * { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    background: var(--bg);
    color: var(--text);
    font-family: 'Syne', sans-serif;
    min-height: 100vh;
    overflow-x: hidden;
  }

  /* 背景グリッド */
  body::before {
    content: '';
    position: fixed;
    inset: 0;
    background-image:
      linear-gradient(var(--border) 1px, transparent 1px),
      linear-gradient(90deg, var(--border) 1px, transparent 1px);
    background-size: 48px 48px;
    opacity: 0.4;
    pointer-events: none;
  }

  .container {
    max-width: 720px;
    margin: 0 auto;
    padding: 60px 24px 120px;
    position: relative;
  }

  /* ヘッダー */
  header { margin-bottom: 56px; }

  .badge {
    display: inline-block;
    font-family: 'DM Mono', monospace;
    font-size: 11px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--accent);
    border: 1px solid var(--accent);
    padding: 4px 10px;
    margin-bottom: 20px;
  }

  h1 {
    font-size: clamp(32px, 6vw, 52px);
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: -0.02em;
  }

  h1 span { color: var(--accent); }

  .subtitle {
    margin-top: 12px;
    color: var(--muted);
    font-size: 15px;
    font-weight: 400;
    font-family: 'DM Mono', monospace;
  }

  /* フォームパネル */
  .panel {
    background: var(--surface);
    border: 1px solid var(--border);
    padding: 32px;
    margin-bottom: 24px;
    position: relative;
  }

  .panel::before {
    content: '';
    position: absolute;
    top: 0; left: 0; right: 0;
    height: 2px;
    background: linear-gradient(90deg, var(--accent), var(--accent2), transparent);
  }

  .field-label {
    font-family: 'DM Mono', monospace;
    font-size: 11px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--muted);
    margin-bottom: 10px;
    display: block;
  }

  .url-row {
    display: flex;
    gap: 12px;
  }

  .url-input {
    flex: 1;
    background: var(--bg);
    border: 1px solid var(--border);
    color: var(--text);
    font-family: 'DM Mono', monospace;
    font-size: 14px;
    padding: 14px 18px;
    outline: none;
    transition: border-color 0.2s;
  }

  .url-input:focus { border-color: var(--accent); }
  .url-input::placeholder { color: var(--muted); }

  .btn-convert {
    background: var(--accent);
    color: #0a0a0f;
    border: none;
    font-family: 'Syne', sans-serif;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.05em;
    padding: 14px 28px;
    cursor: pointer;
    white-space: nowrap;
    transition: opacity 0.15s, transform 0.1s;
  }

  .btn-convert:hover { opacity: 0.85; }
  .btn-convert:active { transform: scale(0.97); }
  .btn-convert:disabled { opacity: 0.4; cursor: not-allowed; }

  /* プラットフォーム選択 */
  .platforms {
    display: flex;
    gap: 12px;
    margin-top: 20px;
    flex-wrap: wrap;
  }

  .platform-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    padding: 8px 16px;
    border: 1px solid var(--border);
    transition: all 0.15s;
    user-select: none;
  }

  .platform-toggle input { display: none; }

  .platform-toggle.checked {
    border-color: var(--accent);
    background: rgba(232, 255, 71, 0.06);
  }

  .platform-toggle .dot {
    width: 8px; height: 8px;
    border: 1.5px solid var(--muted);
    border-radius: 50%;
    flex-shrink: 0;
    transition: all 0.15s;
  }

  .platform-toggle.checked .dot {
    background: var(--accent);
    border-color: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }

  .platform-toggle span {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.05em;
  }

  /* 進捗エリア */
  #progress-area { display: none; }

  .log-panel {
    background: #07070c;
    border: 1px solid var(--border);
    padding: 20px 24px;
    font-family: 'DM Mono', monospace;
    font-size: 12.5px;
    line-height: 1.8;
    max-height: 280px;
    overflow-y: auto;
  }

  .log-line { color: var(--muted); }
  .log-line.info { color: var(--text); }
  .log-line.success { color: var(--success); }
  .log-line.error { color: var(--accent3); }
  .log-line.warn { color: var(--warn); }

  /* 結果カード */
  .results-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 12px;
    margin-top: 20px;
  }

  .result-card {
    background: var(--surface);
    border: 1px solid var(--border);
    padding: 16px 20px;
    position: relative;
    overflow: hidden;
  }

  .result-card.success { border-color: rgba(71, 255, 154, 0.3); }
  .result-card.failed  { border-color: rgba(255, 107, 107, 0.3); }

  .result-card .platform-name {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--muted);
    margin-bottom: 6px;
    font-family: 'DM Mono', monospace;
  }

  .result-card .status {
    font-size: 15px;
    font-weight: 700;
  }

  .result-card.success .status { color: var(--success); }
  .result-card.failed  .status { color: var(--accent3); }

  .result-card .file-size {
    font-family: 'DM Mono', monospace;
    font-size: 11px;
    color: var(--muted);
    margin-top: 4px;
  }

  /* プログレスバー */
  .progress-bar-wrap {
    background: var(--border);
    height: 3px;
    margin: 20px 0;
    overflow: hidden;
  }

  .progress-bar-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--accent), var(--accent2));
    width: 0%;
    transition: width 0.4s ease;
  }

  /* セクション区切り */
  .section-title {
    font-family: 'DM Mono', monospace;
    font-size: 11px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--muted);
    margin-bottom: 12px;
  }

  /* 出力フォルダ表示 */
  .output-path {
    font-family: 'DM Mono', monospace;
    font-size: 12px;
    color: var(--accent2);
    background: var(--bg);
    border: 1px solid var(--border);
    padding: 10px 14px;
    margin-top: 16px;
    word-break: break-all;
  }
</style>
</head>
<body>
<div class="container">

  <header>
    <div class="badge">v1.0 · Local Tool</div>
    <h1>YouTube Shorts<br><span>→ SNS 変換</span></h1>
    <p class="subtitle">URL を貼るだけで TikTok / Instagram / X 向けに自動変換</p>
  </header>

  <!-- 入力フォーム -->
  <div class="panel">
    <label class="field-label">YouTube Shorts URL</label>
    <div class="url-row">
      <input
        type="text"
        id="url-input"
        class="url-input"
        placeholder="https://youtube.com/shorts/xxxxxxxxxxxx"
        autocomplete="off"
      >
      <button class="btn-convert" id="btn-start" onclick="startConvert()">変換開始</button>
    </div>

    <div class="platforms" id="platforms">
      <label class="platform-toggle checked" onclick="togglePlatform(this)">
        <input type="checkbox" value="tiktok" checked>
        <span class="dot"></span>
        <span>TikTok</span>
      </label>
      <label class="platform-toggle checked" onclick="togglePlatform(this)">
        <input type="checkbox" value="instagram" checked>
        <span class="dot"></span>
        <span>Instagram</span>
      </label>
      <label class="platform-toggle checked" onclick="togglePlatform(this)">
        <input type="checkbox" value="x" checked>
        <span class="dot"></span>
        <span>X (Twitter)</span>
      </label>
    </div>
  </div>

  <!-- 進捗エリア -->
  <div id="progress-area">
    <p class="section-title" id="progress-status">処理中...</p>
    <div class="progress-bar-wrap">
      <div class="progress-bar-fill" id="progress-bar"></div>
    </div>
    <div class="log-panel" id="log-panel"></div>
    <div class="results-grid" id="results-grid"></div>
    <div class="output-path" id="output-path" style="display:none"></div>
  </div>

</div>

<script>
let pollTimer = null;

function togglePlatform(el) {
  el.classList.toggle('checked');
  el.querySelector('input').checked = el.classList.contains('checked');
}

function getSelectedPlatforms() {
  return [...document.querySelectorAll('#platforms input:checked')].map(el => el.value);
}

function log(msg, type = 'info') {
  const panel = document.getElementById('log-panel');
  const line = document.createElement('div');
  line.className = `log-line ${type}`;
  line.textContent = msg;
  panel.appendChild(line);
  panel.scrollTop = panel.scrollHeight;
}

function clearLog() {
  document.getElementById('log-panel').innerHTML = '';
  document.getElementById('results-grid').innerHTML = '';
  document.getElementById('output-path').style.display = 'none';
}

async function startConvert() {
  const url = document.getElementById('url-input').value.trim();
  const platforms = getSelectedPlatforms();

  if (!url) { alert('URLを入力してください'); return; }
  if (!url.includes('youtube.com/shorts') && !url.includes('youtu.be')) {
    alert('YouTube ShortsのURLを入力してください');
    return;
  }
  if (platforms.length === 0) { alert('変換先を1つ以上選択してください'); return; }

  document.getElementById('btn-start').disabled = true;
  document.getElementById('progress-area').style.display = 'block';
  document.getElementById('progress-status').textContent = '処理中...';
  document.getElementById('progress-bar').style.width = '5%';
  clearLog();

  log('▶ 変換を開始します...', 'info');
  log(`  URL: ${url}`, 'info');
  log(`  変換先: ${platforms.join(', ')}`, 'info');

  const res = await fetch('/api/convert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, platforms }),
  });
  const { job_id } = await res.json();

  pollTimer = setInterval(() => pollJob(job_id), 1500);
}

async function pollJob(jobId) {
  const res = await fetch(`/api/job/${jobId}`);
  const job = await res.json();

  const panel = document.getElementById('log-panel');
  const rendered = panel.children.length;
  const allLogs = job.logs || [];
  for (let i = rendered; i < allLogs.length; i++) {
    const [msg, type] = allLogs[i];
    log(msg, type);
  }

  document.getElementById('progress-bar').style.width = job.progress + '%';

  if (job.status === 'done') {
    clearInterval(pollTimer);
    document.getElementById('btn-start').disabled = false;
    document.getElementById('progress-status').textContent = '完了！';
    document.getElementById('progress-bar').style.width = '100%';
    renderResults(job.results, job.output_dir);
  } else if (job.status === 'error') {
    clearInterval(pollTimer);
    document.getElementById('btn-start').disabled = false;
    document.getElementById('progress-status').textContent = 'エラーが発生しました';
    log('❌ ' + (job.error || '不明なエラー'), 'error');
  }
}

function renderResults(results, outputDir) {
  const grid = document.getElementById('results-grid');
  grid.innerHTML = '';

  const platformNames = { tiktok: 'TikTok', instagram: 'Instagram', x: 'X (Twitter)' };

  for (const [platform, info] of Object.entries(results)) {
    const card = document.createElement('div');
    card.className = `result-card ${info.success ? 'success' : 'failed'}`;
    card.innerHTML = `
      <div class="platform-name">${platformNames[platform] || platform}</div>
      <div class="status">${info.success ? '✅ 完了' : '❌ 失敗'}</div>
      ${info.size_mb ? `<div class="file-size">${info.size_mb.toFixed(1)} MB</div>` : ''}
      ${info.filename ? `<div class="file-size">${info.filename}</div>` : ''}
    `;
    grid.appendChild(card);
  }

  if (outputDir) {
    const p = document.getElementById('output-path');
    p.textContent = '📁 出力先: ' + outputDir;
    p.style.display = 'block';
  }
}
</script>
</body>
</html>"""


# ──────────────────────────────────────────────
# API エンドポイント
# ──────────────────────────────────────────────

@app.route("/")
def index():
    return render_template_string(HTML)


@app.route("/api/convert", methods=["POST"])
def api_convert():
    """変換ジョブを非同期で開始する"""
    data = request.json
    url = data.get("url", "").strip()
    platforms = data.get("platforms", list(PLATFORMS.keys()))

    job_id = str(uuid.uuid4())[:8]
    jobs[job_id] = {
        "status": "running",
        "progress": 5,
        "logs": [],
        "results": {},
        "output_dir": str(Path("output").resolve()),
        "error": "",
    }

    thread = threading.Thread(
        target=run_conversion,
        args=(job_id, url, platforms),
        daemon=True,
    )
    thread.start()

    return jsonify({"job_id": job_id})


@app.route("/api/job/<job_id>")
def api_job(job_id):
    """ジョブの状態を返す"""
    job = jobs.get(job_id)
    if not job:
        return jsonify({"status": "not_found"}), 404
    return jsonify(job)


# ──────────────────────────────────────────────
# 変換ワーカー（バックグラウンドスレッド）
# ──────────────────────────────────────────────

def job_log(job_id: str, msg: str, kind: str = "info"):
    jobs[job_id]["logs"].append([msg, kind])


def run_conversion(job_id: str, url: str, platforms: list[str]):
    """実際の変換処理（バックグラウンド）"""
    job = jobs[job_id]

    try:
        # --- 環境チェック ---
        job_log(job_id, "[環境チェック]")
        for cmd in ["ffmpeg", "ffprobe", "yt-dlp"]:
            if shutil.which(cmd):
                job_log(job_id, f"  ✅ {cmd} OK")
            else:
                job_log(job_id, f"  ❌ {cmd} が見つかりません", "error")
                job["status"] = "error"
                job["error"] = f"{cmd} がインストールされていません"
                return

        job["progress"] = 10

        # --- ダウンロード ---
        job_log(job_id, f"⬇ ダウンロード中: {url}")
        input_path = download_youtube(url, output_dir="downloads")
        if not input_path:
            job_log(job_id, "❌ ダウンロード失敗", "error")
            job["status"] = "error"
            job["error"] = "ダウンロードに失敗しました"
            return

        size_mb = Path(input_path).stat().st_size / (1024 * 1024)
        job_log(job_id, f"  ✅ 完了: {Path(input_path).name} ({size_mb:.1f} MB)", "success")
        job["progress"] = 25

        # --- 各プラットフォームに変換 ---
        total = len(platforms)
        results = {}

        for idx, platform in enumerate(platforms):
            if platform not in PLATFORMS:
                job_log(job_id, f"  ⚠ 未対応: {platform}", "warn")
                results[platform] = {"success": False}
                continue

            spec = PLATFORMS[platform]
            job_log(job_id, f"🔄 {spec.name} に変換中... (Pass 1/2)")

            output_path = convert_for_platform(
                input_path, spec,
                output_dir="output",
                temp_dir="temp",
            )

            if output_path:
                out_size = Path(output_path).stat().st_size / (1024 * 1024)
                job_log(job_id, f"  ✅ {spec.name} 完了 ({out_size:.1f} MB)", "success")
                results[platform] = {
                    "success": True,
                    "size_mb": out_size,
                    "filename": Path(output_path).name,
                }
            else:
                job_log(job_id, f"  ❌ {spec.name} 失敗", "error")
                results[platform] = {"success": False}

            job["progress"] = 25 + int(70 * (idx + 1) / total)
            job["results"] = results

        job["status"] = "done"
        job["progress"] = 100
        job["results"] = results
        job_log(job_id, "🎉 すべての変換が完了しました！", "success")

    except Exception as e:
        job["status"] = "error"
        job["error"] = str(e)
        job_log(job_id, f"❌ エラー: {e}", "error")


# ──────────────────────────────────────────────
# 起動
# ──────────────────────────────────────────────

if __name__ == "__main__":
    import webbrowser
    import time

    print("=" * 50)
    print("YouTube Shorts → SNS 変換ツール")
    print("=" * 50)
    print("\n  ブラウザが自動で開きます...")
    print("  手動で開く場合: http://localhost:5000")
    print("\n  終了するには Ctrl+C を押してください\n")

    def open_browser():
        time.sleep(1.2)
        webbrowser.open("http://localhost:5000")

    threading.Thread(target=open_browser, daemon=True).start()
    app.run(host="127.0.0.1", port=5000, debug=False)
