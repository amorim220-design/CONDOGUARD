# Instalação no Windows, Compilação e Atualização

## 1. Pré-requisitos (Computador Windows 10 ou 11 — 64 bits)

- **Node.js 22 LTS ou superior** (`v22.14+`, necessário para o suporte nativo a `node:sqlite`).
- **Git** (apenas na máquina de desenvolvimento/compilação).
- Acesso de leitura ao repositório privado no GitHub (para baixar versões ou compilar).

---

## 2. Instalação a partir do Código-Fonte (Desenvolvimento ou Servidor Local)

```powershell
# 1. Clonar o repositório privado
git clone https://github.com/<ORGANIZACAO>/<REPOSITORIO-PRIVADO>.git
cd <REPOSITORIO-PRIVADO>

# 2. Instalar dependências
npm install

# 3. Criar arquivo de configuração local (sem versionar no Git)
Copy-Item .env.example .env

# 4. (Opcional) Se já houver um banco SQLite na portaria, aponte PORTARIA_DB_PATH no .env

# 5. Validar testes unitários e integridade do SQLite
npm test

# 6. Compilar e iniciar localmente (100% offline)
npm run build
npm run preview
```

Acesse `http://127.0.0.1:3000` no navegador ou utilize o empacotamento desktop abaixo.

---

## 3. Geração do Instalador para Windows (`.exe` NSIS)

O projeto já inclui a camada desktop (`desktop/main.cjs`), a configuração do instalador (`desktop/electron-builder.yml`) e o script automatizado (`scripts/build-windows.ps1`):

```powershell
# Instalar ferramentas de empacotamento Windows (somente na máquina de build)
npm install -D electron electron-builder

# Executar validação, compilação e geração do instalador .exe
.\scripts\build-windows.ps1
```

O instalador será gerado em `release\CondoGuard Portaria-Setup-<versao>-x64.exe`.

---

## 4. Distribuição de Versões via GitHub Releases (Repositório Privado)

O workflow `.github/workflows/release-windows.yml` automatiza a publicação sempre que uma tag semântica é criada:

```powershell
# 1. Atualizar a versão no package.json (ex.: 1.1.0)
npm version 1.1.0 -m "Release v%s"

# 2. Enviar commit e tag para o repositório privado
git push origin main --follow-tags
```

O GitHub Actions executará automaticamente:
1. `npm test` (incluindo testes de snapshots SQLite e segurança).
2. `npm run lint` e `npm run build`.
3. Geração do instalador `.exe` NSIS no ambiente `windows-latest`.
4. Geração de `SHA256SUMS.txt`.
5. Publicação automática na aba **Releases** do repositório privado.

---

## 5. Procedimento Seguro de Atualização no Computador da Portaria

1. Na Central de Backup, clique em **Gerar snapshot consistente agora** (em *Configurações*) ou execute `npm run snapshot`.
2. Confirme que o snapshot foi validado (`PRAGMA integrity_check: ok`) e salvo na nuvem (ou em mídia externa).
3. Baixe o novo instalador `CondoGuard Portaria-Setup-<versao>-x64.exe` a partir do **GitHub Releases** privado e valide o `SHA-256` em `SHA256SUMS.txt`.
4. Feche o aplicativo da portaria e execute o novo instalador (os dados em `%APPDATA%\CondoGuard Portaria\data` ou em `PORTARIA_DB_PATH` são preservados automaticamente).
5. Abra o aplicativo e confirme em **Configurações → Motor SQLite Local** que o banco existente foi preservado e está operando em modo `WAL`.

---

## 6. Agendamento de Snapshot via Agendador de Tarefas do Windows (Opcional)

Para garantir snapshots mesmo com a janela fechada, configure uma tarefa diária às `02:00` no **Agendador de Tarefas do Windows**:

- **Programa/script**: `cmd.exe`
- **Argumentos**: `/c "cd /d C:\CondoGuard && npm run snapshot"`
