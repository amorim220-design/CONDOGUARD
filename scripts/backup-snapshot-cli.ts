import path from 'node:path';
import { LocalSqliteManager } from '../server/sqliteManager';

/**
 * CLI de Snapshot Consistente SQLite (compatível com Agendador de Tarefas do Windows).
 * Uso: npm run snapshot
 */
const dataDir = process.env.PORTARIA_DATA_DIR || path.join(process.cwd(), 'data');
const dbPath = process.env.PORTARIA_DB_PATH || undefined;

const manager = new LocalSqliteManager({ dataDir, dbPath });

try {
  const { snapshot } = manager.createConsistentSnapshot({
    triggerSource: 'cli',
    notes: 'Snapshot agendado via linha de comando (Agendador de Tarefas do Windows)',
  });
  const verification = manager.verifySnapshotById(snapshot.id);

  console.log(
    JSON.stringify(
      {
        status: verification.readyForProductionSwitch ? 'OK' : 'ALERTA',
        snapshotId: snapshot.id,
        fileName: snapshot.fileName,
        manifestFileName: snapshot.manifestFileName,
        sizeBytes: snapshot.sizeBytes,
        sha256: snapshot.sha256,
        sqliteIntegrityCheck: verification.sqliteIntegrityCheck,
      },
      null,
      2
    )
  );

  if (!verification.readyForProductionSwitch) {
    process.exitCode = 1;
  }
} finally {
  manager.close();
}
