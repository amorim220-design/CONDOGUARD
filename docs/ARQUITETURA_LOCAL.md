# Arquitetura Local, SQLite e Snapshots Consistentes

## 1. Por que esta arquitetura minimiza custos

O aplicativo foi estruturado para rodar inteiramente no computador Windows da portaria:

- **Interface Web / Desktop**: React + Vite compilado em arquivos estáticos locais (`dist/`).
- **Agente Local (`server.ts`)**: Servidor Express executado na própria máquina (`127.0.0.1:3000`) que atende a interface e realiza operações locais de banco de dados, leitura/gravação de snapshots e verificação SHA-256 sem depender de internet.
- **Banco de Dados (`server/sqliteManager.ts`)**: SQLite nativo (`node:sqlite` do Node.js 22+) armazenado em disco local (`data/condoguard_portaria.sqlite` ou em `PORTARIA_DB_PATH`).
- **Armazenamento Externo (Etapa Futura)**: Apenas arquivos e snapshots incrementais serão enviados à conta Google Drive institucional, utilizando a cota já disponível do condomínio — sem contratar VPS, bancos gerenciados ou Firebase.

---

## 2. Preservação de Banco de Dados Existente

O inicializador do `LocalSqliteManager` foi projetado com **preservação não destrutiva**:

- Caso `PORTARIA_DB_PATH` aponte para um banco SQLite já existente na portaria, o sistema **não exclui, não sobrescreve e não altera** tabelas existentes.
- Apenas cria de forma idempotente (`CREATE TABLE IF NOT EXISTS`) as tabelas de controle de metadados e catálogo de snapshots (`portaria_metadata` e `backup_snapshots`).
- Ativa `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = NORMAL` e `PRAGMA busy_timeout = 5000` para garantir desempenho e concorrência segura.

---

## 3. Como funcionam os Snapshots Consistentes sem Interromper o App

Copiar manualmente um arquivo `.sqlite` enquanto o aplicativo está aberto pode gerar um arquivo corrompido caso existam transações pendentes no arquivo `-wal`.

Para eliminar esse risco, o agente local executa a seguinte sequência atômica:

1. `PRAGMA wal_checkpoint(PASSIVE)` — consolida páginas já concluídas sem bloquear leituras ou escritas da portaria.
2. `VACUUM INTO <arquivo_temporario>` — gera uma cópia autocontida, compactada e transacionalmente consistente em um único ponto no tempo, enquanto os porteiros continuam usando o sistema normalmente.
3. Renomeação atômica de `.tmp` para `portaria_snapshot_AAAAMMDD_HHMMSS_<hex>.sqlite`.
4. Cálculo de assinatura criptográfica `SHA-256` do snapshot gerado.
5. Abertura do snapshot em modo somente leitura e execução de `PRAGMA integrity_check` para comprovar integridade estrutural (`ok`).
6. Geração de um manifesto sanitizado (`environment_manifest_*.json`) contendo:
   - Versão do aplicativo e versão do esquema SQLite.
   - Pastas locais monitoradas no Windows.
   - Política de agendamento, retenção e verificação.
   - Assinatura `SHA-256` do snapshot correspondente.
   - **Exclusão explícita** de senhas, tokens OAuth, chaves privadas e `.env`.

---

## 4. Integração com o Backup Incremental do Google Drive

- Cada snapshot gerado aparece automaticamente no inventário de **Arquivos e pastas** da Central de Backup com status `Arquivo novo`, caminho local e assinatura `SHA-256`.
- Quando a conta institucional do Google Drive for vinculada na etapa de produção, apenas o novo snapshot consistente e o manifesto de ambiente (além de arquivos novos/modificados das pastas da portaria) serão enviados — mantendo a economia de banda do backup incremental.
- A data de validação da pasta remota somente é atualizada após conclusão e confirmação integral de `SHA-256`.
