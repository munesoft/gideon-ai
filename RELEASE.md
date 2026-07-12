# Release checklist

- Run lint, type checking, unit tests and integration tests.
- Build the production renderer, preload and main process.
- Run the packaged application smoke test on supported Windows versions.
- Confirm renderer isolation and Content Security Policy.
- Confirm logs and traces contain no secrets.
- Verify code signing and update manifest signatures.
- Review dependency and Electron security advisories.
- Confirm the version, release notes and rollback artifact.
