# Release checklist

- Run lint, type checking, unit tests and integration tests.
- Build the production renderer, preload and main process.
- Run the packaged application smoke test on supported Windows versions.
- Confirm renderer isolation and Content Security Policy.
- Confirm logs and traces contain no secrets.
- Verify code signing and update manifest signatures.
- Review dependency and Electron security advisories.
- Confirm the version, release notes and rollback artifact.

## Published builds

Assets are attached to the [GitHub release](https://github.com/munesoft/gideon-ai/releases), together with `SHA256SUMS.txt` and a CycloneDX bill of materials. None are code-signed.

| Version | File | SHA-256 |
|---|---|---|
| 0.2.1 | `Gideon-0.2.1-win-x64.zip` | `d34e50094081b1e488e33e2ebfea5ed0f10d84139345a1ab062299b5bf7cb235` |
| 0.2.1 | `Gideon-Setup-0.2.1.exe` | `2f522afbf0719a58fbc06a667325c193d9e446ba69d32636ed859c8cc766d76d` |
| 0.2.0 | `Gideon-0.2.0-win-x64.zip` | `9388df58e697388787d80125ec49eca82a925db67611fcab1d24fd021684bae1` |
| 0.2.0 | `Gideon-Setup-0.2.0.exe` | `ec9c126ddd9af4650cf3121ffcf105651e612d5f594717fc781d50ce90c7cf70` |
