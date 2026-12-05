# CondoGuard Portaria — Central de Backup (Arquitetura Local de Baixo Custo)

Sistema de gerenciamento da portaria e Central de Backup em nuvem projetado para **custo recorrente mínimo de infraestrutura**, operação **100% local e offline no Windows** com banco de dados **SQLite (WAL)**, snapshots transacionais consistentes e preparação para backup incremental no **Google Drive institucional**.

> **Estado operacional:** Arquitetura 100% em produção local (SQLite WAL + agente Windows `127.0.0.1:3000` + diretórios automáticos `C:/CondoGuard/Dados`, `C:/CondoGuard/Snapshots`, `C:/CondoGuard/Restauracao`, preservando bancos existentes). Enquanto a conta Google Drive institucional não for vinculada no Assistente OAuth administrativo, o painel exibe *Aguardando vinculação*, sem dados fictícios ou serviços pagos adicionais.

---

## Pilares da Arquitetura

1. **Funcionamento Offline no Windows**: O aplicativo executa localmente em `127.0.0.1:3000` (via agente Node.js local ou janela desktop empacotada com Electron), mantendo todas as rotinas operacionais mesmo sem internet.
2. **SQLite Nativo (Zero Servidor Externo)**: Utiliza o módulo nativo `node:sqlite` do Node.js 22+ com modo `WAL` (`Write-Ahead Logging`), preservando automaticamente qualquer banco SQLite existente indicado em `PORTARIA_DB_PATH` sem migrações destrutivas.
3. **Snapshots Consistentes sem Parada**: Gera cópias pontuais íntegras com `PRAGMA wal_checkpoint(PASSIVE)` + `VACUUM INTO`, validadas automaticamente com `PRAGMA integrity_check` e assinatura `SHA-256`, acompanhadas de um manifesto sanitizado (`environment_manifest_*.json`) para reconstrução do ambiente.
4. **Integração Incremental Google Drive (Preparada)**: Todos os snapshots e pastas monitoradas seguem o contrato `CloudBackupProvider`, permitindo ativação futura da conta Google Drive institucional com envio apenas de arquivos novos ou modificados.
5. **Recuperação Independente em Novo Computador**: Assistente integrado na aba **Restauração** + guia operacional para reinstalar o software em outra máquina Windows sem depender do computador original.
6. **Distribuição Privada via GitHub Releases**: Repositório privado com `.gitignore` reforçado, versionamento semântico (`vX.Y.Z`) e geração automatizada de instalador `.exe` (NSIS) com checksums `SHA-256`.

---

## Comandos Principais

| Comando | Finalidade |
| --- | --- |
| `npm install` | Instala as dependências locais do projeto |
| `npm run dev` | Inicia o agente local SQLite + interface web em desenvolvimento (`http://localhost:3000`) |
| `npm run build` | Compila a interface estática para `dist/` |
| `npm run preview` | Executa o aplicativo compilado localmente em modo produção offline |
| `npm test` | Executa testes unitários de cálculos, SQLite WAL, snapshots consistentes e segurança |
| `npm run lint` | Verifica tipagem TypeScript (`tsc --noEmit`) |
| `npm run snapshot` | Gera e valida um snapshot consistente do SQLite via linha de comando (compatível com Agendador de Tarefas do Windows) |
| `npm run build:win` | Gera o instalador Windows `.exe` (NSIS) na pasta `release/` (requer `electron` e `electron-builder`) |

---

## Documentação Técnica

- [Arquitetura Local, SQLite e Snapshots](./docs/ARQUITETURA_LOCAL.md)
- [Instalação no Windows, Compilação e Atualização via GitHub Releases](./docs/INSTALACAO_E_ATUALIZACAO.md)
- [Procedimento de Recuperação Independente em Novo Computador](./docs/RECUPERACAO_NOVO_COMPUTADOR.md)
- [Segurança, Repositório Privado GitHub e Análise de Custos](./docs/SEGURANCA_E_GITHUB.md)
