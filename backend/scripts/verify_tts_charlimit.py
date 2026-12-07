"""WB-Q1 真机听感验证脚本（一次性）。

确认 Qwen TTS 按【字符】而非字节接收长中文文本，并返回与全文相称的完整音频。
旧的 UTF-8 字节截断会把 ~450 字的中文砍到约 200 字（≈1/3），音频也随之短到 ~1/3。

用法（在 backend/ 下，需 .env 里有真实 QWEN_API_KEY，消耗一次短 TTS 调用）：
    .venv/bin/python scripts/verify_tts_charlimit.py
产物：backend/tts_verify_output.<ext>，请播放确认朗读到文本结尾、无「说一半没了」。
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings  # noqa: E402
from app.services import tts_service  # noqa: E402

# ~450 个中文字：远超旧的 600【字节】上限（≈200 字），落在 600【字符】上限内。
LONG_ZH_TEXT = (
    "欢迎收听这一期的知境伴读播客。今天我们想和你一起慢下来，聊聊深度阅读到底意味着什么。"
    "很多人以为读得越快就越好，但真正的理解，往往发生在你愿意停下来、反复琢磨某一句话的时候。"
    "碎片化的信息让我们越来越习惯滑动和跳读，可是知识的沉淀，需要的是专注、联想和耐心。"
    "所以我们做这档播客的初衷，就是希望把一篇文章里最关键的观点，用更自然的方式重新讲给你听。"
    "在接下来的几分钟里，我们会从文章的核心论点出发，补充一点背景，再聊聊它对日常生活的启发。"
    "如果你正在通勤、散步，或者做着家务，不妨把它当作一个安静的陪伴，让思考自然地流动起来。"
    "深度阅读并不意味着读得慢、读得苦，而是一种主动和文本对话的姿态。"
    "当你带着问题去读，每一段文字都会变成可以追问的对象，而不是被动接收的噪声。"
    "这也是我们一直相信的：好的阅读，最终会变成更清晰的思考，和更笃定的表达。"
    "准备好了吗？让我们正式开始今天的内容，一起走进这篇文章背后的世界。"
)


def _audio_duration_seconds(path: Path) -> float | None:
    if shutil.which("ffprobe"):
        try:
            out = subprocess.run(
                [
                    "ffprobe", "-v", "error", "-show_entries", "format=duration",
                    "-of", "default=nw=1:nk=1", str(path),
                ],
                capture_output=True, text=True, timeout=30,
            )
            return float(out.stdout.strip())
        except Exception:
            pass
    if path.suffix.lower() == ".wav":
        try:
            with wave.open(str(path), "rb") as w:
                return w.getnframes() / float(w.getframerate())
        except Exception:
            return None
    return None


def main() -> int:
    if not settings.qwen_api_key:
        print("FAIL: QWEN_API_KEY 未配置，无法做真机验证。")
        return 1

    chars = len(LONG_ZH_TEXT)
    units = tts_service._qwen_tts_length(LONG_ZH_TEXT)
    limit = settings.qwen_tts_max_input_length
    expected_chunks = -(-units // limit)  # ceil
    print(f"输入字符数        : {chars}")
    print(f"Qwen 计长(汉字×2) : {units}（单次上限 {limit}；修复前按字节截断只发 ~200 字）")
    print(f"预计分块数        : {expected_chunks}（{units}/{limit} 向上取整，分句后逐块合成再拼接）")
    print(f"TTS 模型          : {settings.qwen_tts_model}")
    print("正在调用真实 Qwen TTS ……")

    try:
        tmp_path, ext = tts_service._gen_audio_file_qwen(
            script_text=LONG_ZH_TEXT, speech_rate="normal",
        )
    except Exception as exc:
        print(f"FAIL: TTS 调用失败: {exc}")
        return 1

    out = Path(f"tts_verify_output.{ext}")
    shutil.copyfile(tmp_path, out)
    Path(tmp_path).unlink(missing_ok=True)

    size_kb = out.stat().st_size / 1024
    dur = _audio_duration_seconds(out)
    print(f"输出文件          : {out.resolve()}  ({size_kb:.1f} KB, .{ext})")
    if dur is not None:
        print(f"音频时长          : {dur:.1f} 秒")
        print("判断              : ~450 字正常语速朗读约 80-120 秒；")
        print("                    若只有 ~30-45 秒，说明仍被截断（修复未生效）。")
    else:
        print("音频时长          : 未能自动测（无 ffprobe 且非 wav），请手动播放判断。")
    print("\n下一步：播放上面的文件，确认朗读一直到文本结尾、没有「说一半没了」。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
