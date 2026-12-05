# Procedimento de Recuperação Independente em Novo Computador

Este procedimento permite reconstruir completamente o aplicativo da portaria e todos os seus dados em um **computador Windows novo**, sem depender em nenhum momento do computador original (em caso de falha de disco, furto ou troca de hardware).

---

## Pré-requisito de Independência

- O código-fonte e os instaladores `.exe` ficam armazenados no **repositório privado do GitHub (Releases)**.
- Os dados operacionais (snapshots SQLite consistentes, manifesto de ambiente `environment_manifest_*.json` e arquivos das pastas da portaria) ficam armazenados exclusivamente na **conta Google Drive institucional do condomínio** (e opcionalmente em cópia local/HD externo).
- Nenhuma credencial ou dado real fica misturado ao código-fonte.

---

## Passo a Passo da Recuperação

### Etapa 1 — Instalar o Aplicativo no Novo Computador Windows
1. Acesse o repositório privado no GitHub com a conta administrativa autorizada.
2. Abra **Releases**, baixe a versão mais recente do instalador `CondoGuard Portaria-Setup-<versao>-x64.exe` e confira o hash em `SHA256SUMS.txt`.
3. Execute o instalador no novo computador Windows e abra o aplicativo.

### Etapa 2 — Abrir o Assistente de Recuperação
1. No menu lateral da **Central de Backup**, acesse **Restauração**.
2. Selecione a aba **Recuperação em novo computador**.
3. Confirme na **Etapa 1** do assistente que o motor SQLite local está ativo em modo `WAL` e operando offline.

### Etapa 3 — Vincular a Conta Google Institucional (Produção)
1. Na **Etapa 2** do assistente, clique em **Vincular Google Drive** e selecione a conta Google institucional do condomínio via OAuth 2.0 (`prompt=select_account`).
2. Caso esteja recuperando sem internet a partir de um HD externo ou pendrive criptografado, selecione o diretório local do backup.

### Etapa 4 — Localizar Backups e Manifesto de Ambiente
1. Na **Etapa 3**, o assistente lista os snapshots consistentes do SQLite (`portaria_snapshot_*.sqlite`) acompanhados do manifesto `environment_manifest_*.json`.
2. Selecione o ponto de restauração verificado mais recente (com selo de integridade `SHA-256` aprovado).

### Etapa 5 — Restaurar Banco, Pastas e Configurações
1. Na **Etapa 4**, confirme o destino de recuperação (estrutura padrão `C:\Portaria\...` reconstruída automaticamente a partir do `watchedWindowsFolders` do manifesto).
2. Execute a restauração:
   - O arquivo `.sqlite` do snapshot é restaurado de forma limpa (sem dependência de arquivos `-wal` antigos).
   - As pastas de documentos, visitantes, financeiro, atas e encomendas são reconstruídas.
   - As políticas de agendamento e retenção são reimportadas do manifesto sanitizado.

### Etapa 6 — Validação Final de Integridade
1. Na **Etapa 5**, verifique o relatório automático de integridade:
   - **Assinatura SHA-256**: correspondência exata com o registro do backup.
   - **`PRAGMA integrity_check`**: retorno `ok` no banco SQLite restaurado.
   - **Manifesto de ambiente**: válido e compatível com a versão do aplicativo.
   - **Contagem de tabelas e registros**: conferência visual antes de liberar o posto da portaria.
2. Após a confirmação, gere um novo relatório administrativo em PDF para registro junto ao síndico.
