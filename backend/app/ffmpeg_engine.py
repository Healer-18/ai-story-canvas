import subprocess
import sys
import uuid
from pathlib import Path
from typing import Any, List, Optional, Tuple

from .config import CJK_FONT_PATH, FFMPEG_PATH, FFPROBE_PATH, STORAGE_DIR, safe_media_path
from .providers import get_media_duration, render_demo_image


def _rel_to_abs(rel_url: str) -> Optional[Path]:
    if not rel_url:
        return None
    try:
        return safe_media_path(rel_url)
    except ValueError:
        return None


def _has_audio_stream(file_path: Path) -> bool:
    """检测视频文件自身是否包含有效音轨（避免误将带原声的视频覆盖为静音）。"""
    try:
        res = subprocess.run(
            [
                FFPROBE_PATH,
                "-v",
                "error",
                "-select_streams",
                "a",
                "-show_entries",
                "stream=codec_type",
                "-of",
                "csv=p=0",
                str(file_path),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=15,
        )
        return res.returncode == 0 and bool(res.stdout.strip())
    except Exception:
        return False


def _fmt_srt_time(seconds: float) -> str:
    ms = int(round(max(0.0, seconds) * 1000))
    hh = ms // 3600000
    ms %= 3600000
    mm = ms // 60000
    ms %= 60000
    ss = ms // 1000
    ms %= 1000
    return f"{hh:02d}:{mm:02d}:{ss:02d},{ms:03d}"


def _escape_sub_path(path: Path) -> str:
    # FFmpeg subtitles 滤镜在 Windows 下需要转义反斜杠和盘符冒号
    p = str(path.resolve()).replace("\\", "/")
    p = p.replace(":", r"\:")
    p = p.replace("'", r"\'")
    return p


def _parse_resolution(resolution: str) -> Tuple[int, int]:
    try:
        w, h = resolution.lower().split("x")
        return max(320, int(w)), max(320, int(h))
    except Exception:
        return 1080, 1920


def _mix_bgm_only(merged_path: Path, bgm_path: Path, bgm_volume: float, out_path: Path) -> bool:
    vol = max(0.02, min(1.0, float(bgm_volume)))
    cmd = [
        FFMPEG_PATH, "-y",
        "-i", str(merged_path),
        "-stream_loop", "-1", "-i", str(bgm_path),
        "-filter_complex", f"[1:a]volume={vol:.2f}[bgm];[0:a][bgm]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]",
        "-map", "0:v", "-map", "[aout]",
        "-c:v", "copy",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart",
        str(out_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
    return proc.returncode == 0


def extract_last_frame(video_rel_url: str) -> str:
    """使用 FFmpeg 精准提取视频最后一帧并保存为 PNG，供下一镜首尾帧无缝衔接。"""
    src = _rel_to_abs(video_rel_url)
    if not src or not src.exists():
        raise FileNotFoundError("找不到上一镜的视频文件，无法提取尾帧")
    filename = f"tail_{uuid.uuid4().hex[:12]}.png"
    out_path = STORAGE_DIR / "images" / filename
    cmd = [
        FFMPEG_PATH,
        "-y",
        "-sseof",
        "-0.15",
        "-i",
        str(src),
        "-update",
        "1",
        "-frames:v",
        "1",
        str(out_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=45)
    if proc.returncode != 0 or not out_path.exists():
        # 部分极短视频先按总时长定位到结尾，再回退到倒序抽第 1 帧（即真实尾帧）
        dur = get_media_duration(src)
        fallback_cmds = []
        if dur > 0.2:
            fallback_cmds.append(
                [FFMPEG_PATH, "-y", "-ss", f"{max(0.0, dur - 0.15):.2f}", "-i", str(src), "-update", "1", "-frames:v", "1", str(out_path)]
            )
        fallback_cmds.append(
            [FFMPEG_PATH, "-y", "-i", str(src), "-vf", "reverse", "-update", "1", "-frames:v", "1", str(out_path)]
        )
        last_err = proc.stderr or ""
        for fb in fallback_cmds:
            proc2 = subprocess.run(fb, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=45)
            if proc2.returncode == 0 and out_path.exists():
                break
            last_err = proc2.stderr or last_err
        else:
            raise RuntimeError(f"提取视频尾帧失败：{last_err[-260:]}")
    return f"/media/images/{filename}"


def _build_subtitle_style(
    font_name: str,
    subtitle_style: str,
    subtitle_position: str,
    font_size: int,
    h: int,
    w: int,
) -> str:
    # 竖屏画幅默认自适应更克制的字号与安全边距，避免字幕过大压住主体
    is_portrait = h > w
    default_sz = 16 if is_portrait else 20
    sz = max(12, min(32, int(font_size or default_sz)))
    pos = (subtitle_position or "bottom").lower()
    if pos == "top":
        align, margin_v = 6, 56 if is_portrait else 42
    elif pos == "middle":
        align, margin_v = 2, 160 if is_portrait else 96
    else:
        align, margin_v = 2, 96 if is_portrait else 42
    margins = f"MarginL=48,MarginR=48,MarginV={margin_v},WrapStyle=2"

    st = (subtitle_style or "classic_white").lower()
    if st == "drama_yellow":
        return (
            f"FontName={font_name},FontSize={sz},Bold=1,PrimaryColour=&H0000E5FF,"
            f"OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=1,Alignment={align},{margins}"
        )
    if st == "cinema_box":
        return (
            f"FontName={font_name},FontSize={sz},PrimaryColour=&H00FFFFFF,"
            f"BackColour=&H88000000,OutlineColour=&H88000000,BorderStyle=3,Outline=5,Shadow=0,Alignment={align},{margins}"
        )
    if st == "clean_minimal":
        return (
            f"FontName={font_name},FontSize={sz},PrimaryColour=&H00F4F6FB,"
            f"OutlineColour=&H0012151E,BorderStyle=1,Outline=1,Shadow=0,Alignment={align},{margins}"
        )
    return (
        f"FontName={font_name},FontSize={sz},PrimaryColour=&H00FFFFFF,"
        f"OutlineColour=&H00000000,BorderStyle=1,Outline=1.8,Shadow=1,Alignment={align},{margins}"
    )


def build_final_mp4(
    project: Any,
    shots: List[Any],
    resolution: str = "1080x1920",
    burn_subtitles: bool = True,
    transition: str = "none",
    bgm_volume: float = 0.18,
    subtitle_style: str = "classic_white",
    subtitle_position: str = "bottom",
    subtitle_font_size: int = 22,
    keep_original_audio: bool = False,
    original_audio_volume: float = 0.25,
) -> Tuple[str, str, float, str]:
    """使用 FFmpeg 按分镜顺序一键剪辑合成完整 MP4（视频/图转视频 + 配音/原声 + 字幕 + BGM）。"""
    if not shots:
        raise ValueError("当前项目还没有分镜，请先上传提词器文案并拆解资产。")

    w, h = _parse_resolution(resolution)
    job_id = uuid.uuid4().hex[:10]
    work_dir = STORAGE_DIR / "exports" / f"tmp_{job_id}"
    work_dir.mkdir(parents=True, exist_ok=True)
    logs: List[str] = []
    seg_files: List[Path] = []
    srt_entries: List[str] = []
    cur_time = 0.0

    try:
        for idx, shot in enumerate(shots, start=1):
            audio_path = _rel_to_abs(shot.audio_url) if shot.audio_url else None
            has_audio = bool(audio_path and audio_path.exists())
            audio_dur = get_media_duration(audio_path) if has_audio else 0.0

            video_path = _rel_to_abs(shot.video_url) if shot.video_url else None
            has_video = bool(video_path and video_path.exists())
            image_path = _rel_to_abs(shot.image_url) if shot.image_url else None
            video_has_sound = bool(has_video and not has_audio and _has_audio_stream(video_path))
            video_dur = get_media_duration(video_path) if has_video else 0.0

            if has_audio and audio_dur > 0.4:
                clip_dur = max(2.0, audio_dur)
            elif video_has_sound and video_dur > 0.4:
                clip_dur = max(2.0, video_dur)
            else:
                clip_dur = max(2.0, float(shot.duration_sec or 4.0))

            if not has_video and not (image_path and image_path.exists()):
                rel = render_demo_image(
                    title=shot.title or f"分镜 {idx:02d}",
                    subtitle=shot.dialogue or shot.visual_prompt,
                    badge=shot.shot_type or "分镜",
                    style_name=project.selected_style or "默认画风",
                    aspect_ratio=project.aspect_ratio or "9:16",
                )
                image_path = _rel_to_abs(rel)
                logs.append(f"分镜 {idx} 暂无画面，已自动生成占位分镜图")

            seg_path = work_dir / f"seg_{idx:03d}.mp4"
            vf_parts = [
                f"scale={w}:{h}:force_original_aspect_ratio=decrease",
                f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=#0b0c0e",
                "setsar=1",
                "fps=25",
                "format=yuv420p",
            ]
            if transition == "fade" and clip_dur > 1.2:
                fade_out_st = max(0.2, clip_dur - 0.35)
                vf_parts.append("fade=t=in:st=0:d=0.35")
                vf_parts.append(f"fade=t=out:st={fade_out_st:.2f}:d=0.35")
            vf = ",".join(vf_parts)

            if has_video:
                cmd = [FFMPEG_PATH, "-y", "-stream_loop", "-1", "-i", str(video_path)]
            else:
                cmd = [FFMPEG_PATH, "-y", "-loop", "1", "-i", str(image_path)]

            if has_audio:
                orig_has_audio = bool(has_video and keep_original_audio and _has_audio_stream(video_path))
                if orig_has_audio:
                    orig_vol = max(0.05, min(0.80, float(original_audio_volume or 0.25)))
                    cmd += [
                        "-i", str(audio_path),
                        "-t", f"{clip_dur:.2f}",
                        "-filter_complex",
                        f"[0:v:0]{vf}[vout];[0:a:0]aresample=44100,aformat=channel_layouts=stereo,volume={orig_vol:.2f}[orig];[1:a:0]aresample=44100,aformat=channel_layouts=stereo,volume=1.0[dub];[orig][dub]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]",
                        "-map", "[vout]",
                        "-map", "[aout]",
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
                        "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
                        str(seg_path),
                    ]
                    logs.append(f"分镜 {idx} 已保留原环境音（音量 {int(orig_vol * 100)}%）并叠加配音")
                else:
                    cmd += [
                        "-i", str(audio_path),
                        "-t", f"{clip_dur:.2f}",
                        "-vf", vf,
                        "-map", "0:v:0",
                        "-map", "1:a:0",
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
                        "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
                        "-shortest",
                        str(seg_path),
                    ]
            elif video_has_sound:
                # 保留视频自带原声（例如对口型视频或带音效的 AI 视频）
                cmd += [
                    "-t", f"{clip_dur:.2f}",
                    "-vf", vf,
                    "-map", "0:v:0",
                    "-map", "0:a:0",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
                    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
                    str(seg_path),
                ]
                logs.append(f"分镜 {idx} 已保留视频原声")
            else:
                cmd += [
                    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
                    "-t", f"{clip_dur:.2f}",
                    "-vf", vf,
                    "-map", "0:v:0",
                    "-map", "1:a:0",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
                    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
                    str(seg_path),
                ]

            proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
            if proc.returncode != 0:
                raise RuntimeError(f"处理分镜 {idx} 失败：{proc.stderr[-400:]}")

            real_dur = get_media_duration(seg_path) or clip_dur
            seg_files.append(seg_path)

            dialogue = (shot.dialogue or "").strip()
            if dialogue:
                srt_entries.append(
                    f"{len(srt_entries) + 1}\n"
                    f"{_fmt_srt_time(cur_time)} --> {_fmt_srt_time(cur_time + real_dur)}\n"
                    f"{dialogue}\n"
                )
            cur_time += real_dur
            logs.append(f"已处理分镜 {idx}（时长 {real_dur:.1f}s）")

        concat_txt = work_dir / "concat.txt"
        concat_txt.write_text(
            "\n".join(f"file '{p.resolve().as_posix()}'" for p in seg_files),
            encoding="utf-8",
        )
        merged_path = work_dir / "merged.mp4"
        proc = subprocess.run(
            [
                FFMPEG_PATH, "-y", "-f", "concat", "-safe", "0",
                "-i", str(concat_txt),
                "-c", "copy",
                str(merged_path),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"拼接片段失败：{proc.stderr[-400:]}")

        srt_filename = f"sub_{job_id}.srt"
        srt_out_path = STORAGE_DIR / "exports" / srt_filename
        srt_out_path.write_text("\n".join(srt_entries), encoding="utf-8")

        out_filename = f"final_{job_id}.mp4"
        final_out_path = STORAGE_DIR / "exports" / out_filename

        bgm_path = _rel_to_abs(project.bgm_url) if project.bgm_url else None
        has_bgm = bool(bgm_path and bgm_path.exists() and bgm_volume > 0.001)
        need_sub = bool(burn_subtitles and srt_entries)

        if not need_sub and not has_bgm:
            merged_path.replace(final_out_path)
            logs.append("已完成快速直出合成")
        elif has_bgm and not need_sub and bgm_path and _mix_bgm_only(merged_path, bgm_path, bgm_volume, final_out_path):
            logs.append(f"已无损拷贝画面并混入背景音乐（音量 {int(max(0.02, min(1.0, float(bgm_volume))) * 100)}%）")
        else:
            cmd = [FFMPEG_PATH, "-y", "-i", str(merged_path)]
            filter_complex_parts = []
            v_map = "0:v"
            a_map = "0:a"

            if need_sub:
                fp_low = (CJK_FONT_PATH or "").lower()
                if "pingfang" in fp_low:
                    font_name = "PingFang SC"
                elif "hiragino" in fp_low:
                    font_name = "Hiragino Sans GB"
                elif "noto" in fp_low:
                    font_name = "Noto Sans CJK SC"
                elif "wqy" in fp_low or "zenhei" in fp_low:
                    font_name = "WenQuanYi Zen Hei"
                elif "simhei" in fp_low:
                    font_name = "SimHei"
                elif "msyh" in fp_low:
                    font_name = "Microsoft YaHei"
                else:
                    font_name = "PingFang SC" if sys.platform == "darwin" else "Microsoft YaHei"
                esc_srt = _escape_sub_path(srt_out_path)
                style_str = _build_subtitle_style(
                    font_name=font_name,
                    subtitle_style=subtitle_style,
                    subtitle_position=subtitle_position,
                    font_size=subtitle_font_size,
                    h=h,
                    w=w,
                )
                filter_complex_parts.append(f"[0:v]subtitles='{esc_srt}':force_style='{style_str}'[vout]")
                v_map = "[vout]"
                logs.append(f"已开启字幕烧录（样式：{subtitle_style}，位置：{subtitle_position}，字号：{subtitle_font_size}，字体：{font_name}）")

            if has_bgm:
                cmd += ["-stream_loop", "-1", "-i", str(bgm_path)]
                vol = max(0.02, min(1.0, float(bgm_volume)))
                filter_complex_parts.append(f"[1:a]volume={vol:.2f}[bgm]")
                filter_complex_parts.append("[0:a][bgm]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]")
                a_map = "[aout]"
                logs.append(f"已混入背景音乐（音量 {int(vol * 100)}%）")

            if filter_complex_parts:
                cmd += ["-filter_complex", ";".join(filter_complex_parts)]
            cmd += [
                "-map", v_map,
                "-map", a_map,
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
                "-c:a", "aac", "-b:a", "128k",
                "-movflags", "+faststart",
                str(final_out_path),
            ]
            proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
            if proc.returncode != 0:
                # 若同时开启了字幕与背景音乐，优先保留背景音乐并仅去掉烧录字幕
                recovered = False
                if need_sub and has_bgm and bgm_path:
                    logs.append(f"字幕烧录遇到兼容性问题，已改用无烧录字幕但保留背景音乐合成：{proc.stderr[-180:]}")
                    recovered = _mix_bgm_only(merged_path, bgm_path, bgm_volume, final_out_path)
                if not recovered:
                    reason = "字幕烧录或背景音乐混音" if (need_sub and has_bgm) else ("字幕烧录" if need_sub else "背景音乐混音")
                    logs.append(f"{reason}失败，已回退纯拼接合成：{proc.stderr[-180:]}")
                    fallback_cmd = [
                        FFMPEG_PATH, "-y", "-i", str(merged_path),
                        "-c", "copy", "-movflags", "+faststart", str(final_out_path),
                    ]
                    subprocess.run(fallback_cmd, check=True, capture_output=True, timeout=120)

        total_dur = get_media_duration(final_out_path) or cur_time
        logs.append(f"成片导出成功：总时长 {total_dur:.1f}s，分辨率 {w}x{h}")
        return f"/media/exports/{out_filename}", f"/media/exports/{srt_filename}", total_dur, "\n".join(logs)
    finally:
        for p in work_dir.glob("*"):
            try:
                p.unlink()
            except Exception:
                pass
        try:
            work_dir.rmdir()
        except Exception:
            pass


def get_video_info(file_path: Path) -> dict:
    """获取视频基础元数据（时长、宽、高）。失败时返回默认值。"""
    info = {"duration_sec": 0.0, "width": 0, "height": 0}
    try:
        info["duration_sec"] = round(float(get_media_duration(file_path) or 0.0), 2)
    except Exception:
        pass
    try:
        res = subprocess.run(
            [
                FFPROBE_PATH,
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height",
                "-of",
                "csv=p=0:s=x",
                str(file_path),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=15,
        )
        if res.returncode == 0 and "x" in res.stdout.strip():
            w_s, h_s = res.stdout.strip().splitlines()[0].split("x")[:2]
            info["width"] = int(w_s)
            info["height"] = int(h_s)
    except Exception:
        pass
    return info


def extract_video_keyframes(video_rel_url: str, max_frames: int = 5) -> List[dict]:
    """按均匀时间点使用 FFmpeg 抽取视频关键帧 JPEG，供爆款复刻与提示词反推使用。"""
    src = _rel_to_abs(video_rel_url)
    if not src or not src.is_file():
        return []
    dur = float(get_media_duration(src) or 0.0)
    if dur <= 0.1:
        dur = 12.0
    count = max(2, min(6, int(max_frames)))
    frames: List[dict] = []
    for i in range(count):
        t = round(dur * (i + 0.5) / count, 2)
        mm = int(t) // 60
        ss = int(t) % 60
        filename = f"kf_{uuid.uuid4().hex[:10]}.jpg"
        out_path = STORAGE_DIR / "images" / filename
        cmd = [
            FFMPEG_PATH,
            "-y",
            "-ss",
            f"{t:.2f}",
            "-i",
            str(src),
            "-frames:v",
            "1",
            "-vf",
            "scale='min(768,iw)':-2",
            "-q:v",
            "4",
            str(out_path),
        ]
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=25)
            if proc.returncode == 0 and out_path.is_file() and out_path.stat().st_size > 200:
                frames.append({"time_sec": t, "time_label": f"{mm:02d}:{ss:02d}", "url": f"/media/images/{filename}"})
        except Exception:
            continue
    return frames
