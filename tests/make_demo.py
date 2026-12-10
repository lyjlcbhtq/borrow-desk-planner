"""Record real local Chrom(e|ium) interactions with English captions and offline Windows narration."""
import json
import subprocess
import tempfile
import time
import wave
from pathlib import Path

import imageio_ffmpeg
from playwright.sync_api import sync_playwright, expect
from browser_qa import ROOT, server

SCENES = [
    ("One request, two possible outcomes", "A visitor wants to capture a performance. Sound and photography receive similar scores. The desk asks what the visitor wants to make."),
    ("The borrower chooses sound", "I choose sound. The planner reads three catalog records and checks their calendar. It offers the Reed field recorder for January twelfth through the fourteenth."),
    ("Another loan changes the calendar", "Before I confirm, the library desk lends that recorder to someone else. This separate desk loan writes to the same local inventory."),
    ("The original proposal has gone stale", "When I confirm the old proposal, the planner checks again. The Reed is out, so it offers the Ash interview pair for the same dates. I can review the change."),
    ("A confirmed hold survives a reload", "I accept the replacement and reload. The saved hold still shows the Ash pair. The decision record keeps the failed availability check and the final successful write."),
    ("A later window needs approval too", "For a film screening, both projectors are out. The planner keeps the two-day duration and offers January fifteenth to seventeenth, three days later. I decide whether to accept.")
]
# Subtitles are shorter than the spoken wording so they remain legible at ordinary playback size.
CAPTIONS = [
    "“Capture a performance” could mean sound or photos. The local model asks.",
    "The borrower selects sound. Three records are checked and AUD-01 is offered.",
    "A separate desk loan takes AUD-01 before the borrower confirms.",
    "The planner detects the conflict and offers AUD-02. A new confirmation is required.",
    "After confirmation and a reload, the AUD-02 hold and decision record are still here.",
    "For a screening, both projectors are out. The agent offers the same duration three days later."
]
VOICE_SCRIPT = r"""
param([string]$Folder)
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SelectVoice('Microsoft Zira Desktop')
$synth.Rate = 1
$lines = Get-Content -LiteralPath (Join-Path $Folder 'lines.json') -Raw -Encoding UTF8 | ConvertFrom-Json
for ($k=0; $k -lt $lines.Length; $k++) {
  $synth.SetOutputToWaveFile((Join-Path $Folder ('voice'+$k+'.wav')))
  $synth.Speak($lines[$k])
  $synth.SetOutputToNull()
}
$synth.Dispose()
"""
CAPTION_SCRIPT = """([title,text,target]) => {
 document.querySelectorAll('[data-filming]').forEach(e=>e.removeAttribute('data-filming'));
 const section=document.querySelector(target);section.setAttribute('data-filming','');
 let cap=document.getElementById('filming-caption');
 if(!cap){cap=document.createElement('aside');cap.id='filming-caption';cap.setAttribute('aria-hidden','true');document.body.append(cap);}
 const head=document.createElement('strong');head.textContent=title;
 const line=document.createElement('span');line.textContent=text;cap.replaceChildren(head,line);
}"""
STYLE = """
[data-filming]{outline:3px solid #9b6636;outline-offset:3px}
#filming-caption{position:fixed;z-index:10;bottom:15px;left:50%;transform:translateX(-50%);width:min(1100px,91vw);padding:12px 20px 13px;border-radius:5px;background:#35252fee;color:#fff9e9;box-shadow:0 2px 12px #2118;pointer-events:none;font:18px/1.35 'Segoe UI',Arial,sans-serif}
#filming-caption strong{display:block;font:600 17px/1.3 'Segoe UI',Arial,sans-serif;color:#f0cf90;margin-bottom:2px}
#filming-caption span{display:block}
"""


def wav_length(path):
    with wave.open(str(path), "rb") as stream:
        return stream.getnframes() / stream.getframerate()


def merge_audio(temp, marks, end):
    with wave.open(str(temp / "voice0.wav"), "rb") as base:
        channels, width, rate, *_ = base.getparams()
    audio = bytearray()
    for i, at in enumerate(marks):
        start = round(at * rate) * channels * width
        if start > len(audio):
            audio.extend(bytes(start - len(audio)))
        with wave.open(str(temp / f"voice{i}.wav"), "rb") as frame:
            assert frame.getframerate() == rate and frame.getnchannels() == channels
            audio.extend(frame.readframes(frame.getnframes()))
    size = round(end * rate) * channels * width
    if size > len(audio):
        audio.extend(bytes(size - len(audio)))
    with wave.open(str(temp / "narration.wav"), "wb") as out:
        out.setnchannels(channels);out.setsampwidth(width);out.setframerate(rate);out.writeframes(audio)


def vtt(seconds):
    millis = round(seconds * 1000)
    return f"{millis//3600000:02d}:{millis//60000%60:02d}:{millis//1000%60:02d}.{millis%1000:03d}"


def main():
    artifacts = ROOT / "media"
    artifacts.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="borrow-desk-film-") as folder, server() as url:
        temp = Path(folder)
        (temp / "lines.json").write_text(json.dumps([line for _, line in SCENES]), encoding="utf-8")
        (temp / "voice.ps1").write_text(VOICE_SCRIPT, encoding="utf-8-sig")
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(temp / "voice.ps1"), str(temp)], check=True)
        lengths = [wav_length(temp / f"voice{i}.wav") for i in range(len(SCENES))]
        marks = []
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", headless=True)
            size = {"width": 1280, "height": 840}
            context = browser.new_context(viewport=size, record_video_dir=str(temp), record_video_size=size, locale="en-US", timezone_id="UTC")
            start = time.monotonic()
            page = context.new_page()
            video = page.video
            page.goto(url)
            expect(page.locator("#state-label")).to_have_text("Clarification needed")
            page.add_style_tag(content=STYLE)

            def scene(i, target):
                page.evaluate(CAPTION_SCRIPT, [SCENES[i][0], CAPTIONS[i], target])
                marks.append(time.monotonic()-start)
                page.wait_for_timeout(round((lengths[i] + 0.55) * 1000))

            scene(0, ".decision")
            page.get_by_role("button", name="Record sound", exact=True).click()
            expect(page.locator("#proposal")).to_contain_text("AUD-01")
            scene(1, "#proposal .proposal")
            page.locator("#operations summary").first.click()
            page.get_by_role("button", name="Record desk loan").click()
            expect(page.locator("#desk-status")).to_contain_text("AUD-01")
            page.evaluate("window.scrollTo(0,document.documentElement.scrollHeight)")
            scene(2, "#desk-form")
            page.locator("#operations summary").first.click()
            page.get_by_role("button", name="Confirm library hold").click()
            expect(page.locator("#state-label")).to_have_text("Conflict recovered")
            page.evaluate("window.scrollTo(0,0)")
            scene(3, ".decision")
            page.get_by_role("button", name="Confirm library hold").click()
            expect(page.locator("#state-label")).to_have_text("Hold recorded")
            page.reload()
            expect(page.locator("#state-label")).to_have_text("Hold recorded")
            page.add_style_tag(content=STYLE)
            page.evaluate("window.scrollTo(0,100)")
            scene(4, "#proposal .proposal")
            page.locator("#example").select_option("projection");page.locator("#start-button").click()
            expect(page.locator("#proposal")).to_contain_text("3 days later")
            page.evaluate("window.scrollTo(0,0)")
            scene(5, ".decision")
            end = time.monotonic()-start
            context.close();source = video.path();browser.close()
        merge_audio(temp, marks, end)
        path = artifacts / "walkthrough.mp4"
        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", str(source), "-i", str(temp / "narration.wav"),
                        "-map", "0:v:0", "-map", "1:a:0", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
                        "-vf", "tpad=stop_mode=clone:stop_duration=2", "-r", "25", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", "-t", str(round(end,2)), str(path)], check=True)
        cues = ["WEBVTT", ""]
        for i, at in enumerate(marks):
            cues.extend([str(i+1), vtt(at)+" --> "+vtt(at+lengths[i]), SCENES[i][1], ""])
        (artifacts / "walkthrough.en.vtt").write_text("\n".join(cues), encoding="utf-8")
        print(json.dumps({"durationSeconds":round(end,2),"bytes":path.stat().st_size,"marks":marks}))


if __name__ == "__main__":
    main()
