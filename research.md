# CueForge research notes

Snapshot date: 2026-12-30.

- [Subtitle Edit](https://github.com/SubtitleEdit/subtitleedit) is a large offline open-source subtitle editor with about 15.5k stars. Its README describes local core editing and conversion, so CueForge stays narrow instead of becoming another editor.
- [soplinger/subtimer](https://github.com/soplinger/subtimer) is a zero-dependency SRT/WebVTT linter with line-numbered timing, reading-speed, overlap and conversion checks. It currently shows 0 stars and focuses on one file at a time.
- [CK-Explorer/DuoSubs](https://github.com/CK-Explorer/DuoSubs) is a smaller bilingual alignment project with about 15 stars. It uses semantic models and warns that alignment accuracy varies by model and that fragments can misalign.

CueForge compares two subtitle tracks locally. It pairs cues in order using their midpoint times and overlap. Each finding identifies the relevant track and line number. Translation quality and final acceptance remain with the reviewer.
