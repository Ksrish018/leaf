# Leaf

AI meeting and lecture notes you can trust, study from and connect. No bot joins your call.

Leaf records your microphone and call audio on your computer, transcribes it locally, and uses Google Gemini to turn the transcript and your own rough notes into notes where **every line links back to the moment it was said**.

> Leaf is built on [Yogurt](https://github.com/FrigadeHQ/yogurt) by Frigade (MIT). See [LICENSE](LICENSE) and [docs/YOGURT-README.md](docs/YOGURT-README.md).

## Download

**[Leaf for Windows (64-bit)](https://github.com/Ksrish018/leaf/releases/latest/download/Leaf-windows-x64-setup.exe)** · [all releases](https://github.com/Ksrish018/leaf/releases)

Windows may say *"Windows protected your PC"* because the installer isn't code-signed yet: click **More info → Run anyway**. Leaf updates itself from this page. Mac and Linux builds come later.

## What Leaf adds

| Feature | What it does |
|---|---|
| **Sources on every line** | Each summary point, quote, task and flashcard shows its timestamp; click it to open the transcript there. Quotes the AI can't back up from the transcript are dropped. |
| **Summary zoom** | One line → key points → full summary, from the same meeting. |
| **Focus lens** | Type a person, topic or word and get everything said about it, with quotes. |
| **Diagrams** | Flowchart, mind map, timeline, who-did-what or decision tree from the meeting. Save as SVG. |
| **Study mode** | Flashcards (copy to Anki), a scored quiz, or a study guide from any lecture. |
| **Action items** | Tasks with owners and dates only when they were actually said, plus a follow-up draft you copy (Leaf never sends anything). |
| **Carry-over** | Unfinished tasks reappear on your next meeting with the same people. |
| **Map** | Drag notes onto a canvas, link them (or accept Leaf's suggestions), and ask "Make sense of these" for a cited story of how they connect. |
| **Consent notice** | A one-line message to paste into the meeting chat so others know you're taking notes. |
| **Audio health** | An alert if the microphone or call audio goes silent while recording. |
| **Languages** | Notes in English, हिन्दी (Hindi) or Hinglish. |

## Privacy

- Audio and transcription stay on your computer (whisper.cpp / Parakeet).
- Only transcript text and the notes you typed go to Gemini, with your own key or Leaf's shared AI.
- Your key is stored encrypted by your operating system and sent only to Google.

## AI

- Notes model: `gemini-3.8-flash` (change in Settings → AI).
- **Your own key:** get one free at [aistudio.google.com](https://aistudio.google.com) and paste it in Settings → AI.
- **Leaf shared AI:** sign in and use Leaf's key with a daily limit (coming with cloud accounts).

## Build and run

See [docs/building.md](docs/building.md). On Windows you need Node 24, pnpm 10.7.0, Rust, CMake, the Vulkan SDK and Visual Studio C++ Build Tools.

```sh
pnpm install --frozen-lockfile
pnpm -C app native
cp app/.env.example app/.env.local   # add GEMINI_API_KEY for development
pnpm dev                              # or YOGURT_FAKE=1 pnpm dev: no models, no network, no keys
```

Tests: `pnpm -C app test` (unit) and `pnpm -C app exec playwright test e2e/leaf.spec.ts` (end to end, fake mode).

## How it was built

Leaf follows a product requirements document, [PRD.md](PRD.md), written with the MESA *AI Build Playbook*: outcome first, nine checks, an evidence map, rules (R1–R16) and kill criteria (K1–K10) that the tests enforce.

## License

MIT. Leaf © 2026 Srish Kulkarni. Based on Yogurt © 2026 Frigade.
