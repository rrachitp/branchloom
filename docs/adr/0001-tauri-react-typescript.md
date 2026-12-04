# ADR 0001: Tauri 2 + React + TypeScript instead of PySide6

**Status:** accepted (v0.1.0)

## Context
The playbook's default stack is Python + PySide6. Branchloom needs a graph editor for branching stories, should later run on Android (Galaxy S25), and exports stories as web pages.

## Decision
Use Tauri 2 (Rust shell, system WebView2 on Windows) with a React + TypeScript frontend built by Vite.

## Consequences
- React Flow gives a production-grade story map; in Qt this would be a large custom widget.
- One codebase can target Windows now and Android/iOS later (Tauri 2 mobile). Electron cannot do mobile.
- Installers are small (system webview) compared with Electron.
- The exported HTML player reuses the same TypeScript runtime as the app, so they cannot drift.
- Cost: contributors need Rust and the MSVC build tools on Windows (setup.bat checks and explains). `run_web.bat` works without Rust.
- The Material You kit from ragdesk (Python) was ported to TypeScript (`src/ui/theme/color.ts`) rather than copied.
