/**
 * McpTrust — Main-process trust authority for local Stdio MCP commands.
 * Computes canonical command fingerprints and requires explicit user confirmation
 * (via native OS dialog) before spawning any previously unapproved local command.
 *
 * CALLING SPEC:
 *   commandFingerprint(server: { command: string, args?: string[] }) -> string
 *   createMcpTrustRegistry({ database, confirm }) -> {
 *     authorize(server) -> Promise<boolean>,
 *     revokeAll() -> void,
 *   }
 *   Side effects: Persists approved SHA-256 command hashes in SQLite.
 */
import crypto from 'node:crypto';

export function commandFingerprint(server) {
  const command = String(server?.command ?? '').trim();
  const args = Array.isArray(server?.args) ? server.args.map(String) : [];
  return crypto.createHash('sha256').update(JSON.stringify([command, args])).digest('hex');
}

export function createMcpTrustRegistry({ database, confirm }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS trusted_stdio_mcp (
      fingerprint TEXT PRIMARY KEY,
      command TEXT NOT NULL,
      approved_at INTEGER NOT NULL
    );
  `);
  const has = database.prepare('SELECT 1 FROM trusted_stdio_mcp WHERE fingerprint = ?');
  const save = database.prepare('INSERT OR REPLACE INTO trusted_stdio_mcp (fingerprint, command, approved_at) VALUES (?, ?, ?)');
  const clear = database.prepare('DELETE FROM trusted_stdio_mcp');
  const inFlight = new Map();

  return {
    async authorize(server) {
      const command = String(server?.command ?? '').trim();
      const args = Array.isArray(server?.args) ? server.args.map(String) : [];
      if (!command) return false;
      const fp = commandFingerprint({ command, args });
      if (has.get(fp)) return true;

      const existing = inFlight.get(fp);
      if (existing) return existing;

      const pending = Promise.resolve()
        .then(() => confirm({ command, args, fingerprint: fp }))
        .then((approved) => {
          if (approved) save.run(fp, `${command} ${args.join(' ')}`.trim().slice(0, 500), Date.now());
          return Boolean(approved);
        })
        .finally(() => inFlight.delete(fp));
      inFlight.set(fp, pending);
      return pending;
    },
    revokeAll() {
      clear.run();
    },
  };
}
