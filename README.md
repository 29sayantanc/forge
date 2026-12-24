# Forge

A studio for code-made Instagram reels, 1080 × 1920. You pick an idea (or bring one), a crew of agents writes, voices, draws, scores and reviews it, and you edit the result live before exporting. You upload it yourself.

Everything runs on this computer. The agents use the Claude Code login you already have.

## Start

Double-click `start.cmd`. It opens http://127.0.0.1:4680 in your browser. Leave its window open while you work.

Forge needs:

| What | For | If it is missing |
|---|---|---|
| Node.js 24 or newer | running Forge | it does not start |
| Claude Code, signed in | every agent | nothing can be written or drawn |
| Chrome or Edge | drawing frames for the Reviewer and the export | no review, no export |
| ffmpeg | the finished video file | no export |
| Voice service on http://127.0.0.1:8010 (Qwen3-TTS for English, Maya 2 for Hindi) | voiceover | reels stay silent; the timing is estimated |
| Python with Whisper (see below) | captions timed to each word, and checking the recording | captions use estimated timing |
| ComfyUI on http://127.0.0.1:8188 | new music and songs | everything else still works |

To set up Whisper, use a Python that already has PyTorch and NumPy, and run this in the Forge folder:

```powershell
python -m pip install --no-deps --target python/lib -r python/requirements.txt
```

Forge uses the `small` or `base` model already in `~/.cache/whisper`. Whisper puts one there the first time you use it.

Settings shows which of these Forge can see, and lets you change addresses and paths.

## Profiles

Forge opens on your profiles. Make as many as you like, each for a different Instagram account. Every profile keeps its own look, tone, voice, ideas, reels, results, playbook and Instagram connection, and the agents only ever see the one they are working for.

A new profile starts with what it is about and what kind of reels it makes (teach, tell stories, make people laugh, show a product, set a mood, or a mix). The Brand designer then draws three looks for it, unlike any of your other profiles. You can also start from a ready-made look, match another profile, or change every colour and font yourself on the Brand page. That page is also where you delete a profile.

## Models and effort

Settings lists every agent with its model (Opus, Fable, Sonnet, Haiku) and its effort (low to max). Change one, or set them all with Recommended, Highest quality or Lighter on limits. Open any task in the crew panel to see which model did it.

## Claude usage

Settings shows how much of your 5-hour and weekly Claude limits is used, as Claude Code reports it. Forge starts no new task past the line you set (80% and 90% to begin with), and stops running ones 10% later. Press the reel's button to continue after the reset; finished shots are kept.

Drawing uses most of it. "How much the crew rechecks its own work" sets how many pictures a Producer may take of each shot and what later rounds fix. It changes no model and no effort.

## How a reel is made

1. **Plan.** The Scout researches your topic and profile, and the Reviewer keeps the best five ideas. Or type your own.
2. **Script.** The Writer writes one reel or plans a series. The Reviewer scores it and sends it back until it passes.
3. **Make.** Choose the order: voice first, so the shots are timed to real speech, or "Video first, sound later". You can also skip the voice while it is being recorded, and add voice and music in the edit with one button; the shots move to fit. The Voice director records and checks the voiceover, the Composer picks music and effects, the lead Producer sets the look, and other Producers draw the shots. The Reviewer watches the frames and asks for fixes.
4. **Edit.** The reel plays live, with no export. Move faders, captions, effects and music on the timeline. Drag on the ruler to mark a part, write a note, and choose what it is about: a note on the voice changes only the voice, a note on the picture only the picture. Every change can be undone, and every version is kept.
5. **Post.** Three captions, hashtags, a cover, when to post, and the export.
6. **Playbook.** Add your numbers (type them, drop Insights screenshots, or connect Instagram). Forge works out what helps and what hurts for your profile, and every agent reads that before starting the next reel.

## Where things are

| Folder | What it holds |
|---|---|
| `agents/` | Each agent's instructions, in plain text. Edit them to change how it works. |
| `runtime/` | The stage that draws reels. The preview, the review and the export all use it, so they match. |
| `server/` | The local server, the agents, voice, music, captions, export and learning. |
| `web/` | The app. After changing it, run `npm run build`. |
| `workflows/` | The ComfyUI music workflow. |
| `data/` | Your profiles, reels and exports. Back this up. |

`npm test` runs the checks.

## Safety

- The server only listens on this computer, and only the app's own page can use it.
- Drawing code written by agents runs on a separate address, with no access to the app, your files or the internet.
- An Instagram token is stored in `data/`, never sent to the page again, and never shown to an agent. Forge can only read; it cannot post.
- The Voice director can record with your saved voices and design new ones. It cannot delete, rename or clone them.
- Voiceovers are in English or Hindi. A reel whose script is in Hindi goes to Maya 2 and its ready-made Hindi voices, whatever the profile's language is. Hindi scripts are written in Devanagari.

## License

Copyright 2026 29sayantanc. Forge is licensed under the [Apache License 2.0](LICENSE).

The libraries, icons and fonts in `runtime/vendor` and `runtime/fonts` belong to their authors and keep their own licenses.
