# Notch Prompto

![Platform](https://img.shields.io/badge/platform-Windows-0078D6)
![Electron](https://img.shields.io/badge/Electron-33-47848F)
![License](https://img.shields.io/badge/license-MIT-green)

**Notch Prompto** is an AI-assisted, privacy-friendly Windows teleprompter that keeps a script at the top of your screen and advances it from your voice. Speech recognition runs locally with Vosk, and the finished app does not upload your script or microphone audio.

## Features

- Offline voice tracking with Vosk and WebAssembly
- Script-locked recognition for names, jargon, and technical terms
- Open-vocabulary recognition and a combined high-accuracy mode
- Fixed-pace mode without a microphone
- Draggable position, configurable width/height/font, and display selection
- Screen-share and recording exclusion on supported Windows versions
- Keyboard shortcuts that do not interfere with presentation slide keys
- Click-to-jump and mouse-wheel position adjustments

## Requirements

- Windows 10 or later
- Node.js 18 or later for development
- A microphone for voice-tracking mode
- Internet access only for the one-time speech-model download

## Run from source

```powershell
npm install
npm start
```

On first launch:

1. Select **Download (41 MB)** in the Speech model panel.
2. Alternatively, import the official `vosk-model-small-en-us-0.15.zip` from [Alpha Cephei Vosk Models](https://alphacephei.com/vosk/models).
3. Paste or type a script.
4. Select **Start reading**.

The speech model is stored in Electron's per-user application-data directory. Once downloaded or imported, recognition does not require internet access.

## Build a portable app

```powershell
npm install
npm run dist
```

The Windows portable executable is written to the `dist/` directory.

## Recognition modes

| Mode | Behavior |
| --- | --- |
| Script-locked | Restricts recognition to the words in the script for better names and jargon |
| Script-locked + open vocabulary | Runs both engines for added robustness at a higher CPU cost |
| Open vocabulary | Uses general English recognition |

Numbers are expanded for matching, such as `2026` to `twenty twenty six`, and bracketed stage directions are excluded from spoken-text alignment.

The tracker uses fuzzy and phonetic matching. It advances only on confident matches, does not jump over real words on a weak match, and requires consecutive confirmations after skipping ahead. Unrelated speech does not move the script.

## Controls

| Shortcut | Action |
| --- | --- |
| `Ctrl+Alt+Space` | Pause or resume |
| `Ctrl+Alt+M` | Toggle microphone |
| `Ctrl+Alt+Right` | Skip ahead 8 words |
| `Ctrl+Alt+Left` | Reset to the beginning |
| `Ctrl+Alt+Up` | Increase pace |
| `Ctrl+Alt+Down` | Decrease pace |
| `Ctrl+Alt+Q` | Close the teleprompter |

Click a word in the overlay to jump to it. Use the mouse wheel to nudge the position by three words.

## Presentation use

- Enable **Invisible to screen share / recording** for PowerPoint, Teams, Zoom, and OBS.
- The overlay does not take keyboard focus, so slide-advance keys continue to reach PowerPoint.
- Select **Show on** when presenting with more than one monitor.
- Windows 10 2004 or newer is required for display capture exclusion.

## Testing

```powershell
npm test
```

The test suite uses recorded recognizer fixtures to replay lag, skipping, repetition, ad-lib, and unrelated-speech scenarios.

## Privacy

Microphone audio is processed locally in the app. The application downloads the Vosk speech model once; script text and recognition results remain on the local computer.

## License

This project is licensed under the [MIT License](LICENSE).

The bundled `vosk-browser` library and WebAssembly build are distributed under the Apache License 2.0. Third-party notices are in [vendor/NOTICE.txt](vendor/NOTICE.txt).
