# Database approach

Gideon will use SQLite in the application's user-data directory, with numbered forward migrations and foreign-key enforcement.

The database stores durable product state, not secrets. Provider configurations contain provider name, model preferences and an opaque credential reference. Electron `safeStorage` encrypts the corresponding secret using operating-system facilities.

Repositories hide SQL from IPC handlers and return domain entities validated against shared schemas. Migration, foreign-key enforcement, conversation ordering and credential-reference separation are covered by automated tests.
