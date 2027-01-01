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
| 0.2.0 | `Gideon-0.2.0-win-x64.zip` | `9388df58e697388787d80125ec49eca82a925db67611fcab1d24fd021684bae1` |
| 0.2.0 | `Gideon-Setup-0.2.0.exe` | `ec9c126ddd9af4650cf3121ffcf105651e612d5f594717fc781d50ce90c7cf70` |
