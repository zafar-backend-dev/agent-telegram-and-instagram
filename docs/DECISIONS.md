# AGENT — Architectural Decisions

1. **Pure Three.js with Procedural PBR Textures**: Using the already-installed `three` (`^0.188.0`) with high-resolution `CanvasTexture` generators avoids external network asset failures and keeps memory footprint compatible with 8 GB RAM laptops (defaulting to 30 FPS with optional 60 FPS switch).
2. **Selective Voice Interrupt**: When a user calls a single employee name (e.g., `"Javlon!"`), only that employee's rig exits the autonomous activity loop to swivel chair, torso, and head toward the camera and display the blue aura ring + lip-sync mouth movement. The other employees continue uninterrupted.
3. **Server-Side AI & TTS Routing**: `POST /api/agent-chat` accepts an optional sanitized `customEmployee` object so each virtual employee responds strictly in character with awareness of live tasks and colleagues without exposing API keys in the browser.
4. **Full-Bleed Route Isolation**: Only `/agent-chat` routes render full-bleed inside `AppLayout`, preserving all existing Telegram/Instagram dashboard routes unchanged.
5. **Graceful Local Fallbacks**: Microphone recognition, TTS playback, and live weather gracefully degrade (typed command input, browser `speechSynthesis`, cached temperature) inside restricted iframe environments.
