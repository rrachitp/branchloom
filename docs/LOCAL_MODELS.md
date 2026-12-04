# Running free local models

Local models are private, free and have no rate limits. Branchloom talks to any server with an OpenAI-compatible API.

## Quick start with Ollama (Windows)
1. `winget install Ollama.Ollama`
2. Pull a model, for example `ollama pull llama3.1` (pick any model from the Ollama library that fits your GPU, see below).
3. In Branchloom: **Settings → AI providers → Ollama → Load models**, choose the model, press **Test**.

KoboldCpp and LM Studio work the same way; their presets already have the right address.

## Which size fits which GPU (rules of thumb)
Model files are usually 4-bit or 5-bit "quantized" (Q4/Q5). Roughly, the model must fit in video memory with some room left for context.

| GPU memory | Comfortable model sizes | Notes |
|---|---|---|
| 8 GB (e.g. RTX 4060 laptop) | 7–8B at Q4/Q5; 12B at Q4 with a short context | Fast enough for interactive writing |
| 16 GB (e.g. RTX 4070 Ti Super) | 12–14B at Q5/Q6; 20–24B at Q4 | Noticeably better prose and consistency |

If a model is too big, Ollama falls back to the CPU and becomes slow. Lower **Context budget** in Settings if replies get slow or cut off.

## Use the desktop GPU from your laptop (same Wi-Fi/LAN)
1. On the desktop, set the environment variable `OLLAMA_HOST=0.0.0.0:11434` (System Properties → Environment Variables), then restart Ollama.
2. Allow Ollama through Windows Firewall for **Private** networks only.
3. Find the desktop's address: `ipconfig` → IPv4 Address, e.g. `192.168.1.20`.
4. On the laptop in Branchloom: add an **Ollama** provider with address `http://192.168.1.20:11434/v1`.

Plain `http://` is only accepted for local and private network addresses; internet servers must use `https://`.

## Free cloud tiers as a fallback
Put a cloud provider **below** your local one in the list. When the local server is off or busy, Branchloom moves on to the next provider automatically. Free tiers have per-minute and per-day limits that change over time, and they may use prompts under their own terms; check each provider's page (the **Get a key** button opens it).
