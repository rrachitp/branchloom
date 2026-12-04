# Security policy

## Reporting a vulnerability
Please open a private advisory via **Security → Report a vulnerability** on the GitHub repository instead of a public issue. Include steps to reproduce and the version (Settings → Updates).

## Design summary
- Story files are treated as untrusted: validated on load, rendered as escaped text, and their conditions/effects are interpreted, never executed as code.
- API keys are stored in the operating system's credential store (Windows Credential Manager), never in settings files.
- The desktop app can only read and write its own data folder; files you import or export are handled in Rust through native dialogs.
- Requests to AI providers go only to the addresses you configure. Plain `http://` is limited to your own computer and private networks.
- The update check only reads the public release list on GitHub.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#security-model) for details.
