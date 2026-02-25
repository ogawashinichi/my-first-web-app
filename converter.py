"""
YouTube Shorts → SNS 変換ロジック
yt-dlp でダウンロード → ffmpeg で各プラットフォーム向けに変換
"""

import subprocess
import shutil
import re
from pathlib import Path
from dataclasses import dataclass


# ──────────────────────────────────────────────
# プラットフォーム仕様
# ──────────────────────────────────────────────

@dataclass
class PlatformSpec:
    name: str
    width: int
    height: int
    fps: int
    video_bitrate: str   # e.g. "2500k"
    audio_bitrate: str   # e.g. "128k"
    max_size_mb: float   # ファイルサイズ上限
    suffix: str          # 出力ファイル名サフィックス


PLATFORMS: dict[str, PlatformSpec] = {
    "tiktok": PlatformSpec(
        name="TikTok",
        width=1080, height=1920,
        fps=30,
        video_bitrate="2500k",
        audio_bitrate="128k",
        max_size_mb=287.0,
        suffix="_tiktok",
    ),
    "instagram": PlatformSpec(
        name="Instagram",
        width=1080, height=1920,
        fps=30,
        video_bitrate="3500k",
        audio_bitrate="128k",
        max_size_mb=650.0,
        suffix="_instagram",
    ),
    "x": PlatformSpec(
        name="X (Twitter)",
        width=1080, height=1920,
        fps=30,
        video_bitrate="2000k",
        audio_bitrate="128k",
        max_size_mb=512.0,
        suffix="_x",
    ),
}


# ──────────────────────────────────────────────
# ユーティリティ
# ──────────────────────────────────────────────

def check_dependencies() -> list[str]:
    """不足しているコマンドのリストを返す（空リストなら全 OK）"""
    missing = []
    for cmd in ["ffmpeg", "ffprobe", "yt-dlp"]:
        if not shutil.which(cmd):
            missing.append(cmd)
    return missing


def _sanitize_filename(name: str) -> str:
    """ファイル名に使えない文字を除去する"""
    return re.sub(r'[\\/*?:"<>|]', "_", name).strip()


# ──────────────────────────────────────────────
# ダウンロード
# ──────────────────────────────────────────────

def download_youtube(url: str, output_dir: str = "downloads") -> str | None:
    """
    yt-dlp で YouTube Shorts をダウンロードし、
    保存されたファイルのパスを返す。失敗時は None。
    """
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    cmd = [
        "yt-dlp",
        "--format", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
        "--merge-output-format", "mp4",
        "--output", str(out_dir / "%(id)s.%(ext)s"),
        "--no-playlist",
        "--quiet",
        "--print", "after_move:filepath",
        url,
    ]

    try:
        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=300,
        )
        if result.returncode != 0:
            return None

        # yt-dlp --print filepath が出力したパスを取得
        filepath = result.stdout.strip().splitlines()[-1] if result.stdout.strip() else None
        if filepath and Path(filepath).exists():
            return filepath

        # フォールバック：出力ディレクトリを走査
        files = sorted(out_dir.glob("*.mp4"), key=lambda p: p.stat().st_mtime, reverse=True)
        return str(files[0]) if files else None

    except (subprocess.TimeoutExpired, Exception):
        return None


# ──────────────────────────────────────────────
# 変換
# ──────────────────────────────────────────────

def _get_video_duration(path: str) -> float | None:
    """ffprobe で動画の長さ（秒）を取得する"""
    cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        path,
    ]
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        return float(result.stdout.strip())
    except Exception:
        return None


def convert_for_platform(
    input_path: str,
    spec: PlatformSpec,
    output_dir: str = "output",
    temp_dir: str = "temp",
) -> str | None:
    """
    input_path の動画を spec に従って変換し、
    出力ファイルのパスを返す。失敗時は None。

    2-pass エンコードでファイルサイズを確実に制御する。
    """
    out_dir = Path(output_dir)
    tmp_dir = Path(temp_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    tmp_dir.mkdir(parents=True, exist_ok=True)

    stem = _sanitize_filename(Path(input_path).stem)
    output_path = out_dir / f"{stem}{spec.suffix}.mp4"

    # ビットレートの数値部分を取得（kbps）
    vbr_k = int(spec.video_bitrate.rstrip("k"))
    abr_k = int(spec.audio_bitrate.rstrip("k"))

    # ファイルサイズ上限チェック用ビットレート計算
    duration = _get_video_duration(input_path)
    if duration and duration > 0:
        max_total_kbps = (spec.max_size_mb * 8 * 1024) / duration
        max_video_kbps = int(max_total_kbps - abr_k - 100)  # マージン
        if max_video_kbps < vbr_k:
            vbr_k = max(max_video_kbps, 500)

    video_bitrate = f"{vbr_k}k"

    # --- Pass 1 ---
    log_prefix = str(tmp_dir / f"ffmpeg2pass_{stem}")
    pass1_cmd = [
        "ffmpeg", "-y",
        "-i", input_path,
        "-vf", (
            f"scale={spec.width}:{spec.height}:force_original_aspect_ratio=decrease,"
            f"pad={spec.width}:{spec.height}:(ow-iw)/2:(oh-ih)/2:black,"
            f"fps={spec.fps}"
        ),
        "-c:v", "libx264",
        "-b:v", video_bitrate,
        "-pass", "1",
        "-passlogfile", log_prefix,
        "-an",
        "-f", "null", "/dev/null",
    ]

    # --- Pass 2 ---
    pass2_cmd = [
        "ffmpeg", "-y",
        "-i", input_path,
        "-vf", (
            f"scale={spec.width}:{spec.height}:force_original_aspect_ratio=decrease,"
            f"pad={spec.width}:{spec.height}:(ow-iw)/2:(oh-ih)/2:black,"
            f"fps={spec.fps}"
        ),
        "-c:v", "libx264",
        "-b:v", video_bitrate,
        "-pass", "2",
        "-passlogfile", log_prefix,
        "-c:a", "aac",
        "-b:a", spec.audio_bitrate,
        "-movflags", "+faststart",
        str(output_path),
    ]

    try:
        r1 = subprocess.run(pass1_cmd, capture_output=True, timeout=600)
        if r1.returncode != 0:
            # Pass 1 失敗 → シングルパスにフォールバック
            return _convert_single_pass(input_path, spec, output_path, video_bitrate)

        r2 = subprocess.run(pass2_cmd, capture_output=True, timeout=600)
        if r2.returncode != 0:
            return None

        return str(output_path) if output_path.exists() else None

    except subprocess.TimeoutExpired:
        return None
    except Exception:
        return None
    finally:
        # 2-pass ログファイルを削除
        for f in tmp_dir.glob(f"ffmpeg2pass_{stem}*"):
            try:
                f.unlink()
            except OSError:
                pass


def _convert_single_pass(
    input_path: str,
    spec: PlatformSpec,
    output_path: Path,
    video_bitrate: str,
) -> str | None:
    """シングルパスエンコードのフォールバック"""
    cmd = [
        "ffmpeg", "-y",
        "-i", input_path,
        "-vf", (
            f"scale={spec.width}:{spec.height}:force_original_aspect_ratio=decrease,"
            f"pad={spec.width}:{spec.height}:(ow-iw)/2:(oh-ih)/2:black,"
            f"fps={spec.fps}"
        ),
        "-c:v", "libx264",
        "-b:v", video_bitrate,
        "-c:a", "aac",
        "-b:a", spec.audio_bitrate,
        "-movflags", "+faststart",
        str(output_path),
    ]
    try:
        result = subprocess.run(cmd, capture_output=True, timeout=600)
        return str(output_path) if result.returncode == 0 and output_path.exists() else None
    except Exception:
        return None
